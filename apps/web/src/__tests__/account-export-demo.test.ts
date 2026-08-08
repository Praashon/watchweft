// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthenticatedError } from "../lib/auth/types.js";
import { DEMO_FIXTURES } from "../lib/demo-fixtures.js";

const requireSessionActorMock = vi.fn();
const hasMonitorArtifactForOwnerMock = vi.fn();
const readPngArtifactMock = vi.fn();
const exportUserAccountDataMock = vi.fn();
const updateUserTimezoneMock = vi.fn();
const ensureActiveUserProjectionMock = vi.fn();
const getOperationalStatsMock = vi.fn();
const checkDatabaseReadinessMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireSessionActor: requireSessionActorMock,
}));

vi.mock("@watchweft/db", async () => {
  const actual = await vi.importActual<typeof import("@watchweft/db")>("@watchweft/db");
  return {
    ...actual,
    getDb: vi.fn(() => ({})),
    ensureActiveUserProjection: ensureActiveUserProjectionMock,
    exportUserAccountData: exportUserAccountDataMock,
    updateUserTimezone: updateUserTimezoneMock,
    hasMonitorArtifactForOwner: hasMonitorArtifactForOwnerMock,
    readPngArtifact: readPngArtifactMock,
    getOperationalStats: getOperationalStatsMock,
    checkDatabaseReadiness: checkDatabaseReadinessMock,
  };
});

describe("Account export, timezone, artifact access, ops status, and demo fixtures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates IANA timezones and rejects invalid timezones on PATCH /api/account", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_tz",
      email: "tz@example.invalid",
      displayName: "TZ User",
    });
    ensureActiveUserProjectionMock.mockResolvedValue({
      id: "user_tz",
      email: "tz@example.invalid",
      displayName: "TZ User",
      timezone: "UTC",
      createdAt: new Date("2026-10-01T00:00:00Z"),
    });
    updateUserTimezoneMock.mockResolvedValue({
      id: "user_tz",
      email: "tz@example.invalid",
      displayName: "TZ User",
      timezone: "America/New_York",
      createdAt: new Date("2026-10-01T00:00:00Z"),
    });

    const { PATCH } = await import("../app/api/account/route.js");

    const invalidRes = await PATCH(
      new Request("http://127.0.0.1:3000/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3000" },
        body: JSON.stringify({ timezone: "Mars/Olympus_Mons" }),
      }),
    );
    expect(invalidRes.status).toBe(400);

    const validRes = await PATCH(
      new Request("http://127.0.0.1:3000/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3000" },
        body: JSON.stringify({ timezone: "America/New_York" }),
      }),
    );
    expect(validRes.status).toBe(200);
    const body = (await validRes.json()) as { account: { timezone: string } };
    expect(body.account.timezone).toBe("America/New_York");
  });

  it("exports user data cleanly without encrypted credentials on GET /api/account/export", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_export",
      email: "export@example.invalid",
      displayName: "Export User",
    });
    ensureActiveUserProjectionMock.mockResolvedValue({
      id: "user_export",
      email: "export@example.invalid",
      displayName: "Export User",
      timezone: "UTC",
      createdAt: new Date("2026-10-01T00:00:00Z"),
    });
    exportUserAccountDataMock.mockResolvedValue({
      exportedAtUtc: "2026-10-18T12:00:00.000Z",
      account: {
        id: "user_export",
        email: "export@example.invalid",
        displayName: "Export User",
        timezone: "UTC",
        createdAt: "2026-10-01T00:00:00.000Z",
      },
      monitors: [],
      rules: [],
      runs: [],
      snapshots: [],
      diffEvents: [],
      ruleEvents: [],
      notificationChannels: [
        {
          id: "ch_1",
          type: "WEBHOOK",
          label: "Team Hook",
          maskedPreview: "https://hooks.example.invalid/****",
          enabled: true,
        },
      ],
      notifications: [],
      notificationDeliveries: [],
    });

    const { GET } = await import("../app/api/account/export/route.js");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("watchweft-export.json");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const text = await response.text();
    expect(text).not.toContain("encryptedConfig");
    expect(text).toContain("Team Hook");
  });

  it("blocks unauthenticated requests, traversal keys, and non-owners on artifact downloads", async () => {
    const { GET } = await import("../app/api/monitors/[id]/artifacts/[assetKey]/route.js");
    const validMonitorId = "00000000-0000-4000-8000-000000000021";
    const validKey = `${"a".repeat(64)}.png`;

    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const unauth = await GET(new Request("http://127.0.0.1:3000"), {
      params: Promise.resolve({ id: validMonitorId, assetKey: validKey }),
    });
    expect(unauth.status).toBe(401);

    requireSessionActorMock.mockResolvedValue({
      userId: "tenant_b",
      email: "b@example.invalid",
      displayName: "Tenant B",
    });

    const traversal = await GET(new Request("http://127.0.0.1:3000"), {
      params: Promise.resolve({ id: validMonitorId, assetKey: "../../secret.png" }),
    });
    expect(traversal.status).toBe(404);
    expect(readPngArtifactMock).not.toHaveBeenCalled();

    hasMonitorArtifactForOwnerMock.mockResolvedValueOnce(false);
    const idor = await GET(new Request("http://127.0.0.1:3000"), {
      params: Promise.resolve({ id: validMonitorId, assetKey: validKey }),
    });
    expect(idor.status).toBe(404);
    expect(readPngArtifactMock).not.toHaveBeenCalled();

    hasMonitorArtifactForOwnerMock.mockResolvedValueOnce(true);
    readPngArtifactMock.mockResolvedValueOnce(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const okRes = await GET(new Request("http://127.0.0.1:3000"), {
      params: Promise.resolve({ id: validMonitorId, assetKey: validKey }),
    });
    expect(okRes).toBeInstanceOf(NextResponse);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toBe("image/png");
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("requires auth on GET /api/ops/status and labels all demo fixtures clearly as Sample Data", async () => {
    const { GET } = await import("../app/api/ops/status/route.js");
    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const unauth = await GET();
    expect(unauth.status).toBe(401);

    expect(DEMO_FIXTURES.length).toBeGreaterThanOrEqual(3);
    for (const item of DEMO_FIXTURES) {
      expect(item.isSampleData).toBe(true);
      expect(item.diff.segments.some((seg) => seg.kind === "added" || seg.kind === "removed")).toBe(
        true,
      );
    }
  });
});
