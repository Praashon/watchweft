// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthenticatedError } from "../lib/auth/types.js";

const requireSessionActorMock = vi.fn();
const listUserChannelsMock = vi.fn();
const createUserChannelMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireSessionActor: requireSessionActorMock,
}));

vi.mock("@/services/notifications", () => ({
  listUserChannels: listUserChannelsMock,
  createUserChannel: createUserChannelMock,
  updateUserChannel: vi.fn(),
  deleteUserChannel: vi.fn(),
  sendChannelTestDelivery: vi.fn(),
  listUserNotifications: vi.fn(),
  markUserNotificationsRead: vi.fn(),
}));

describe("Notification channel API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated requests with 401 and cross-origin POST with 403", async () => {
    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const { GET, POST } = await import("../app/api/channels/route.js");

    const unauthGet = await GET();
    expect(unauthGet.status).toBe(401);

    const csrfPost = await POST(
      new Request("http://127.0.0.1:3000/api/channels", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({
          type: "DISCORD",
          label: "Alerts",
          config: { webhookUrl: "https://discord.com/api/webhooks/1/secret" },
        }),
      }),
    );
    expect(csrfPost.status).toBe(403);
  });

  it("returns masked channel views without exposing encrypted config or secrets", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_a",
      email: "a@example.com",
      displayName: "User A",
    });

    const maskedChannel = {
      id: "00000000-0000-4000-8000-000000000010",
      type: "WEBHOOK",
      label: "Ops Hook",
      maskedPreview: "https://example.com/api/**** (secret whse****cdef)",
      keyVersion: "v1",
      enabled: true,
      verifiedAt: null,
      lastTestStatus: null,
      lastTestAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    listUserChannelsMock.mockResolvedValueOnce([maskedChannel]);
    createUserChannelMock.mockResolvedValueOnce(maskedChannel);

    const { GET, POST } = await import("../app/api/channels/route.js");
    const getRes = await GET();
    expect(getRes.status).toBe(200);
    const getText = await getRes.text();
    expect(getText).not.toContain("encryptedConfig");
    expect(getText).not.toContain("ciphertext");

    const postRes = await POST(
      new Request("http://127.0.0.1:3000/api/channels", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({
          type: "WEBHOOK",
          label: "Ops Hook",
          config: {
            url: "https://example.com/api/hook",
            signingSecret: "whsec_secret_123456_abcdef",
          },
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const postText = await postRes.text();
    expect(postText).not.toContain("whsec_secret_123456_abcdef");
    expect(postText).not.toContain("encryptedConfig");
  });
});
