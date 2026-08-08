// SPDX-License-Identifier: Apache-2.0
import { signWorkerRequest } from "@watchweft/security";
import { afterEach, describe, expect, it } from "vitest";

describe("POST /api/internal/worker/results", () => {
  const previousSecret = process.env.WORKER_SIGNING_SECRET;

  afterEach(() => {
    if (previousSecret === undefined) {
      delete process.env.WORKER_SIGNING_SECRET;
    } else {
      process.env.WORKER_SIGNING_SECRET = previousSecret;
    }
  });

  it("returns 503 when WORKER_SIGNING_SECRET is unconfigured", async () => {
    delete process.env.WORKER_SIGNING_SECRET;
    const { POST } = await import("../app/api/internal/worker/results/route.js");

    const res = await POST(
      new Request("http://127.0.0.1:3000/api/internal/worker/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    );
    expect(res.status).toBe(503);
  });

  it("rejects unsigned/replayed requests with 401 and accepts valid signed worker payloads", async () => {
    const secret = "test-worker-signing-secret-at-least-32-bytes";
    process.env.WORKER_SIGNING_SECRET = secret;
    const { POST } = await import("../app/api/internal/worker/results/route.js");

    const payload = JSON.stringify({
      jobId: "job-123",
      monitorId: "00000000-0000-4000-8000-000000000001",
      status: "COMPLETED",
      observedAt: new Date().toISOString(),
    });

    const invalidRes = await POST(
      new Request("http://127.0.0.1:3000/api/internal/worker/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      }),
    );
    expect(invalidRes.status).toBe(401);

    const expiredHeaders = signWorkerRequest({
      secret,
      timestampSec: Math.floor(Date.now() / 1000) - 300,
      method: "POST",
      path: "/api/internal/worker/results",
      body: payload,
    });

    const replayRes = await POST(
      new Request("http://127.0.0.1:3000/api/internal/worker/results", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...expiredHeaders },
        body: payload,
      }),
    );
    expect(replayRes.status).toBe(401);

    const validHeaders = signWorkerRequest({
      secret,
      timestampSec: Math.floor(Date.now() / 1000),
      method: "POST",
      path: "/api/internal/worker/results",
      body: payload,
    });

    const okRes = await POST(
      new Request("http://127.0.0.1:3000/api/internal/worker/results", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...validHeaders },
        body: payload,
      }),
    );
    expect(okRes.status).toBe(200);
  });
});
