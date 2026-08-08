// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const processWebhookIdempotentlyMock = vi.fn();

vi.mock("@watchweft/db", async () => {
  const actual = await vi.importActual<typeof import("@watchweft/db")>("@watchweft/db");
  return {
    ...actual,
    getDb: () => ({}),
    processWebhookIdempotently: processWebhookIdempotentlyMock,
  };
});

function signGithubPayload(secret: string, body: string): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

describe("POST /api/webhooks/github", () => {
  const prevSecret = process.env.GITHUB_WEBHOOK_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (prevSecret === undefined) {
      delete process.env.GITHUB_WEBHOOK_SECRET;
    } else {
      process.env.GITHUB_WEBHOOK_SECRET = prevSecret;
    }
  });

  it("rejects invalid X-Hub-Signature-256 with 401 and deduplicates repeated deliveries", async () => {
    const secret = "github-webhook-test-secret";
    process.env.GITHUB_WEBHOOK_SECRET = secret;
    const { POST } = await import("../app/api/webhooks/github/route.js");

    const payload = JSON.stringify({ action: "published", release: { tag_name: "v1.2.0" } });

    const invalidSig = await POST(
      new Request("http://127.0.0.1:3000/api/webhooks/github", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-delivery": "deliv-1",
          "x-github-event": "release",
          "x-hub-signature-256": "sha256=deadbeef",
        },
        body: payload,
      }),
    );
    expect(invalidSig.status).toBe(401);

    processWebhookIdempotentlyMock
      .mockResolvedValueOnce({ duplicate: false })
      .mockResolvedValueOnce({ duplicate: true });

    const sig = signGithubPayload(secret, payload);
    const first = await POST(
      new Request("http://127.0.0.1:3000/api/webhooks/github", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-delivery": "deliv-1",
          "x-github-event": "release",
          "x-hub-signature-256": sig,
        },
        body: payload,
      }),
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ status: "processed" });

    const dup = await POST(
      new Request("http://127.0.0.1:3000/api/webhooks/github", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-delivery": "deliv-1",
          "x-github-event": "release",
          "x-hub-signature-256": sig,
        },
        body: payload,
      }),
    );
    expect(dup.status).toBe(200);
    expect(await dup.json()).toMatchObject({ status: "duplicate_ignored" });
  });
});
