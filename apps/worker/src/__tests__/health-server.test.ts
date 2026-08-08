// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from "vitest";
import { startHealthServer, type RunningHealthServer } from "../health-server.js";

describe("worker health server", () => {
  let activeServer: RunningHealthServer | null = null;

  afterEach(async () => {
    if (activeServer) {
      await activeServer.close();
      activeServer = null;
    }
  });

  it("responds 200 on GET /health/live", async () => {
    activeServer = await startHealthServer({
      host: "127.0.0.1",
      port: 0,
      checkReadiness: async () => ({ ok: true, latencyMs: 1 }),
    });

    const response = await fetch(`http://127.0.0.1:${activeServer.port}/health/live`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; service: string };
    expect(body.status).toBe("ok");
    expect(body.service).toBe("worker");
  });

  it("responds 200 on GET /health/ready when database check succeeds", async () => {
    activeServer = await startHealthServer({
      host: "127.0.0.1",
      port: 0,
      checkReadiness: async () => ({ ok: true, latencyMs: 4 }),
    });

    const response = await fetch(`http://127.0.0.1:${activeServer.port}/health/ready`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      checks: { database: string };
      latencyMs: number;
    };
    expect(body.status).toBe("ready");
    expect(body.checks.database).toBe("ok");
    expect(body.latencyMs).toBe(4);
  });

  it("responds 503 on GET /health/ready when database check fails without leaking secrets", async () => {
    activeServer = await startHealthServer({
      host: "127.0.0.1",
      port: 0,
      checkReadiness: async () => ({ ok: false, errorCode: "DATABASE_UNAVAILABLE" }),
    });

    const response = await fetch(`http://127.0.0.1:${activeServer.port}/health/ready`);
    expect(response.status).toBe(503);
    const rawBody = await response.text();
    const body = JSON.parse(rawBody) as { status: string; checks: { database: string } };
    expect(body.status).toBe("not_ready");
    expect(body.checks.database).toBe("unavailable");
    expect(rawBody).not.toContain("postgres://");
  });

  it("responds 503 if readiness probe throws unexpectedly", async () => {
    activeServer = await startHealthServer({
      host: "127.0.0.1",
      port: 0,
      checkReadiness: async () => {
        throw new Error("secret_dsn=postgresql://u:p@host/db");
      },
    });

    const response = await fetch(`http://127.0.0.1:${activeServer.port}/health/ready`);
    expect(response.status).toBe(503);
    const rawBody = await response.text();
    expect(rawBody).not.toContain("secret_dsn");
    expect(rawBody).not.toContain("postgresql://");
  });

  it("returns 404 for unknown routes and 405 for non-GET requests", async () => {
    activeServer = await startHealthServer({
      host: "127.0.0.1",
      port: 0,
      checkReadiness: async () => ({ ok: true, latencyMs: 1 }),
    });

    const notFound = await fetch(`http://127.0.0.1:${activeServer.port}/unknown`);
    expect(notFound.status).toBe(404);

    const methodNotAllowed = await fetch(`http://127.0.0.1:${activeServer.port}/health/live`, {
      method: "POST",
    });
    expect(methodNotAllowed.status).toBe(405);
  });
});
