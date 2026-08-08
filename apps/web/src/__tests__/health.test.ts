// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from "vitest";

const checkDatabaseReadinessMock = vi.fn();

vi.mock("@watchweft/db", () => ({
  checkDatabaseReadiness: checkDatabaseReadinessMock,
}));

describe("web health endpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/health/live returns 200 ok", async () => {
    const { GET } = await import("../app/api/health/live/route.js");
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = (await response.json()) as { status: string; service: string };
    expect(body.status).toBe("ok");
    expect(body.service).toBe("web");
  });

  it("GET /api/health/ready returns 200 when database check passes", async () => {
    checkDatabaseReadinessMock.mockResolvedValueOnce({ ok: true, latencyMs: 3 });

    const { GET } = await import("../app/api/health/ready/route.js");
    const response = await GET();
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      status: string;
      checks: { database: string };
      latencyMs: number;
    };
    expect(body.status).toBe("ready");
    expect(body.checks.database).toBe("ok");
    expect(body.latencyMs).toBe(3);
  });

  it("GET /api/health/ready returns 503 when database check fails without leaking secrets", async () => {
    checkDatabaseReadinessMock.mockResolvedValueOnce({
      ok: false,
      errorCode: "DATABASE_UNAVAILABLE",
    });

    const { GET } = await import("../app/api/health/ready/route.js");
    const response = await GET();
    expect(response.status).toBe(503);

    const rawBody = await response.text();
    const body = JSON.parse(rawBody) as { status: string; checks: { database: string } };
    expect(body.status).toBe("not_ready");
    expect(body.checks.database).toBe("unavailable");
    expect(rawBody).not.toContain("postgresql://");
  });
});
