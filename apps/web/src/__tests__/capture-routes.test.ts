// SPDX-License-Identifier: Apache-2.0
import { MonitorNotFoundError } from "@watchweft/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthenticatedError } from "../lib/auth/types.js";
import { RateLimitExceededError } from "../lib/http.js";

const requireSessionActorMock = vi.fn();
const runManualMonitorCheckMock = vi.fn();
const getMonitorHistoryMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireSessionActor: requireSessionActorMock,
}));

vi.mock("@/services/captures", () => ({
  runManualMonitorCheck: runManualMonitorCheckMock,
  getMonitorHistory: getMonitorHistoryMock,
}));

describe("Monitor check and history route handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const { POST } = await import("../app/api/monitors/[id]/check/route.js");
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/check", {
        method: "POST",
        headers: { Origin: "http://127.0.0.1:3000" },
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(response.status).toBe(401);
  });

  it("rejects cross-origin POST check requests with 403", async () => {
    const { POST } = await import("../app/api/monitors/[id]/check/route.js");
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/check", {
        method: "POST",
        headers: { Origin: "https://evil.example" },
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(response.status).toBe(403);
    expect(runManualMonitorCheckMock).not.toHaveBeenCalled();
  });

  it("returns 404 when non-owner requests check or history", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_b",
      email: "b@example.com",
      displayName: "User B",
    });
    runManualMonitorCheckMock.mockRejectedValueOnce(
      new MonitorNotFoundError("00000000-0000-4000-8000-000000000001"),
    );
    getMonitorHistoryMock.mockRejectedValueOnce(
      new MonitorNotFoundError("00000000-0000-4000-8000-000000000001"),
    );

    const { POST } = await import("../app/api/monitors/[id]/check/route.js");
    const checkRes = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/check", {
        method: "POST",
        headers: { Origin: "http://127.0.0.1:3000" },
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(checkRes.status).toBe(404);

    const { GET } = await import("../app/api/monitors/[id]/history/route.js");
    const histRes = await GET(
      new Request(
        "http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/history",
      ),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(histRes.status).toBe(404);
  });

  it("returns 200 with structured SSRF block outcome on manual check", async () => {
    requireSessionActorMock.mockResolvedValueOnce({
      userId: "user_a",
      email: "a@example.com",
      displayName: "User A",
    });
    runManualMonitorCheckMock.mockResolvedValueOnce({
      ok: false,
      monitorStatus: "ERROR",
      run: {
        id: "run_1",
        status: "BLOCKED",
        errorCode: "SSRF_BLOCKED",
      },
      snapshot: null,
      errorCode: "SSRF_BLOCKED",
      errorMessage: "BLOCKED_LOOPBACK: Target host resolved to a restricted or non-public IP range",
      retryable: false,
    });

    const { POST } = await import("../app/api/monitors/[id]/check/route.js");
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/check", {
        method: "POST",
        headers: { Origin: "http://127.0.0.1:3000" },
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; errorCode: string };
    expect(body.ok).toBe(false);
    expect(body.errorCode).toBe("SSRF_BLOCKED");
  });

  it("returns 429 with Retry-After when manual checks are rate limited", async () => {
    requireSessionActorMock.mockResolvedValueOnce({
      userId: "user_a",
      email: "a@example.com",
      displayName: "User A",
    });
    runManualMonitorCheckMock.mockRejectedValueOnce(
      new RateLimitExceededError("Please wait 8 seconds before checking this monitor again.", 8),
    );

    const { POST } = await import("../app/api/monitors/[id]/check/route.js");
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/check", {
        method: "POST",
        headers: { Origin: "http://127.0.0.1:3000" },
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("8");
  });
});
