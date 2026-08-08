// SPDX-License-Identifier: Apache-2.0
import { MonitorNotFoundError, MonitorQuotaExceededError } from "@watchweft/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthenticatedError } from "../lib/auth/types.js";

const requireSessionActorMock = vi.fn();
const listUserMonitorsMock = vi.fn();
const createUserMonitorMock = vi.fn();
const getUserMonitorMock = vi.fn();
const updateUserMonitorMock = vi.fn();
const deleteUserMonitorMock = vi.fn();
const deleteUserAccountMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireSessionActor: requireSessionActorMock,
  getClerkWebhookSigningSecret: vi.fn(),
}));

vi.mock("@/services/monitors", () => ({
  listUserMonitors: listUserMonitorsMock,
  createUserMonitor: createUserMonitorMock,
  getUserMonitor: getUserMonitorMock,
  updateUserMonitor: updateUserMonitorMock,
  deleteUserMonitor: deleteUserMonitorMock,
  deleteUserAccount: deleteUserAccountMock,
  getUserAccountProfile: vi.fn(),
}));

describe("Monitor and account API route boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const { GET } = await import("../app/api/monitors/route.js");
    const response = await GET(new Request("http://127.0.0.1:3000/api/monitors"));
    expect(response.status).toBe(401);
  });

  it("rejects cross-origin POST requests with 403", async () => {
    const { POST } = await import("../app/api/monitors/route.js");
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ name: "Test", targetUrl: "https://example.com" }),
      }),
    );
    expect(response.status).toBe(403);
    expect(createUserMonitorMock).not.toHaveBeenCalled();
  });

  it("rejects oversized request bodies with 413", async () => {
    requireSessionActorMock.mockResolvedValueOnce({
      userId: "user_1",
      email: "a@example.com",
      displayName: "User A",
    });

    const { POST } = await import("../app/api/monitors/route.js");
    const hugeBody = JSON.stringify({
      name: "A".repeat(20000),
      targetUrl: "https://example.com",
    });
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: hugeBody,
      }),
    );
    expect(response.status).toBe(413);
  });

  it("maps quota exceeded to 409 and non-owned monitor to 404", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_1",
      email: "a@example.com",
      displayName: "User A",
    });
    createUserMonitorMock.mockRejectedValueOnce(new MonitorQuotaExceededError(15));
    getUserMonitorMock.mockRejectedValueOnce(
      new MonitorNotFoundError("00000000-0000-4000-8000-000000000001"),
    );

    const { POST } = await import("../app/api/monitors/route.js");
    const postResponse = await POST(
      new Request("http://127.0.0.1:3000/api/monitors", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({ name: "M16", targetUrl: "https://example.com" }),
      }),
    );
    expect(postResponse.status).toBe(409);

    const { GET } = await import("../app/api/monitors/[id]/route.js");
    const getResponse = await GET(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001"),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(getResponse.status).toBe(404);
  });

  it("returns 200 on owner-scoped account DELETE", async () => {
    requireSessionActorMock.mockResolvedValueOnce({
      userId: "user_1",
      email: "a@example.com",
      displayName: "User A",
    });
    deleteUserAccountMock.mockResolvedValueOnce({ deletedMonitorCount: 2 });

    const { DELETE } = await import("../app/api/account/route.js");
    const response = await DELETE(
      new Request("http://127.0.0.1:3000/api/account", {
        method: "DELETE",
        headers: { Origin: "http://127.0.0.1:3000" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; deletedMonitorCount: number };
    expect(body.status).toBe("deleted");
    expect(body.deletedMonitorCount).toBe(2);
  });
});
