// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { signWorkerRequest, verifyWorkerRequest } from "../crypto/worker-hmac.js";

describe("worker HMAC request signing and replay defense", () => {
  const secret = "test-worker-signing-secret-at-least-32-bytes";

  it("verifies freshly signed requests and rejects tampered bodies or expired timestamps", () => {
    const nowSec = 1_800_000_000;
    const body = JSON.stringify({ monitorId: "m1", status: "ok" });
    const headers = signWorkerRequest({
      secret,
      timestampSec: nowSec,
      method: "POST",
      path: "/api/internal/worker/results",
      body,
    });

    expect(
      verifyWorkerRequest({
        secret,
        signatureHeader: headers["x-watchweft-signature"],
        timestampHeader: headers["x-watchweft-timestamp"],
        method: "POST",
        path: "/api/internal/worker/results",
        body,
        nowSec: nowSec + 10,
      }),
    ).toBe(true);

    expect(
      verifyWorkerRequest({
        secret,
        signatureHeader: headers["x-watchweft-signature"],
        timestampHeader: headers["x-watchweft-timestamp"],
        method: "POST",
        path: "/api/internal/worker/results",
        body: '{"monitorId":"m2"}',
        nowSec: nowSec + 10,
      }),
    ).toBe(false);

    expect(
      verifyWorkerRequest({
        secret,
        signatureHeader: headers["x-watchweft-signature"],
        timestampHeader: headers["x-watchweft-timestamp"],
        method: "POST",
        path: "/api/internal/worker/results",
        body,
        nowSec: nowSec + 120,
      }),
    ).toBe(false);
  });
});
