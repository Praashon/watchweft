// SPDX-License-Identifier: Apache-2.0
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyWebhookMock = vi.fn();
const getClerkWebhookSigningSecretMock = vi.fn();
const processWebhookIdempotentlyMock = vi.fn();
const syncUserFromWebhookMock = vi.fn();
const deleteUserAccountDataInTxMock = vi.fn();

vi.mock("@clerk/nextjs/webhooks", () => ({
  verifyWebhook: verifyWebhookMock,
}));

vi.mock("@/lib/auth", () => ({
  getClerkWebhookSigningSecret: getClerkWebhookSigningSecretMock,
}));

vi.mock("@watchweft/db", () => ({
  getDb: () => ({}),
  processWebhookIdempotently: processWebhookIdempotentlyMock,
  syncUserFromWebhook: syncUserFromWebhookMock,
  deleteUserAccountDataInTx: deleteUserAccountDataInTxMock,
}));

describe("Clerk webhook route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClerkWebhookSigningSecretMock.mockReturnValue("whsec_test_secret");
  });

  it("returns 503 when webhook secret is not configured", async () => {
    getClerkWebhookSigningSecretMock.mockReturnValueOnce(null);
    const { POST } = await import("../app/api/webhooks/clerk/route.js");
    const response = await POST(
      new NextRequest("http://127.0.0.1:3000/api/webhooks/clerk", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(response.status).toBe(503);
  });

  it("returns 400 when svix-id header is missing", async () => {
    const { POST } = await import("../app/api/webhooks/clerk/route.js");
    const response = await POST(
      new NextRequest("http://127.0.0.1:3000/api/webhooks/clerk", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(response.status).toBe(400);
    expect(verifyWebhookMock).not.toHaveBeenCalled();
  });

  it("returns 400 when Svix signature verification fails", async () => {
    verifyWebhookMock.mockRejectedValueOnce(new Error("Invalid signature"));
    const { POST } = await import("../app/api/webhooks/clerk/route.js");
    const response = await POST(
      new NextRequest("http://127.0.0.1:3000/api/webhooks/clerk", {
        method: "POST",
        headers: { "svix-id": "msg_bad" },
        body: JSON.stringify({ type: "user.created" }),
      }),
    );
    expect(response.status).toBe(400);
    expect(processWebhookIdempotentlyMock).not.toHaveBeenCalled();
  });

  it("processes verified user.created and handles duplicate svix-id idempotently", async () => {
    verifyWebhookMock.mockResolvedValue({
      type: "user.created",
      data: {
        id: "user_abc",
        primary_email_address_id: "email_1",
        email_addresses: [{ id: "email_1", email_address: "alice@example.com" }],
        first_name: "Alice",
        last_name: "Smith",
        username: null,
      },
    });

    processWebhookIdempotentlyMock.mockImplementationOnce(async (_db, opts) => {
      const result = await opts.handler({});
      return { duplicate: false, result };
    });

    const { POST } = await import("../app/api/webhooks/clerk/route.js");
    const first = await POST(
      new NextRequest("http://127.0.0.1:3000/api/webhooks/clerk", {
        method: "POST",
        headers: { "svix-id": "msg_123" },
        body: JSON.stringify({ type: "user.created" }),
      }),
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ status: "processed", eventType: "user.created" });
    expect(syncUserFromWebhookMock).toHaveBeenCalledWith(
      {},
      { id: "user_abc", email: "alice@example.com", displayName: "Alice Smith" },
    );

    processWebhookIdempotentlyMock.mockResolvedValueOnce({ duplicate: true });
    const replay = await POST(
      new NextRequest("http://127.0.0.1:3000/api/webhooks/clerk", {
        method: "POST",
        headers: { "svix-id": "msg_123" },
        body: JSON.stringify({ type: "user.created" }),
      }),
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({
      status: "duplicate_ignored",
      eventType: "user.created",
    });
  });
});
