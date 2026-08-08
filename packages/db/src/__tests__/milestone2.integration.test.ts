// SPDX-License-Identifier: Apache-2.0
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type WatchWeftDb } from "../client.js";
import { loadRootEnv } from "../env-loader.js";
import {
  createMonitorForOwner,
  ensureActiveUserProjection,
  getMonitorByIdForOwner,
  listMonitorHistoryForOwner,
  recordCaptureFailureForOwner,
  recordCaptureSuccessForOwner,
} from "../repositories/index.js";

loadRootEnv();

const baseDatabaseUrl = process.env.DATABASE_URL;
const isCi = process.env.CI === "true";

if (!baseDatabaseUrl && isCi) {
  throw new Error("DATABASE_URL must be set in CI to run Milestone 2 integration tests");
}

const describeDb = baseDatabaseUrl ? describe : describe.skip;

describeDb("Milestone 2 PostgreSQL integration suite", () => {
  const testDbName = `watchweft_m2_test_${Date.now()}`;
  let adminPool: Pool;
  let testPool: Pool;
  let testDb: WatchWeftDb;

  beforeAll(async () => {
    const adminUrl = new URL(baseDatabaseUrl!);
    const testUrl = new URL(baseDatabaseUrl!);
    testUrl.pathname = `/${testDbName}`;

    adminPool = new Pool({ connectionString: adminUrl.toString() });
    await adminPool.query(`CREATE DATABASE "${testDbName}"`);

    testPool = new Pool({ connectionString: testUrl.toString() });
    testDb = createDb(testPool);

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const migrationsFolder = path.resolve(currentDir, "../../drizzle");
    await migrate(testDb, { migrationsFolder });
  });

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (adminPool) {
      await adminPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [testDbName],
      );
      await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
      await adminPool.end();
    }
  });

  it("records baseline, unchanged, changed snapshots idempotently and enforces owner IDOR isolation", async () => {
    await ensureActiveUserProjection(testDb, {
      id: "m2_user_a",
      email: "a@example.com",
      displayName: "User A",
    });
    await ensureActiveUserProjection(testDb, {
      id: "m2_user_b",
      email: "b@example.com",
      displayName: "User B",
    });

    const monitor = await createMonitorForOwner(testDb, {
      ownerId: "m2_user_a",
      name: "Fixture Product",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/product",
      canonicalTarget: "https://example.com/product",
      intervalSeconds: 1800,
      maxActiveMonitors: 15,
    });

    const t1 = new Date("2026-11-26T08:00:00.000Z");
    const baseline = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_a",
      scheduledKey: "manual:1",
      adapter: "WEB_STATIC",
      startedAt: t1,
      finishedAt: new Date(t1.getTime() + 120),
      httpStatus: 200,
      capture: {
        capturedAt: new Date(t1.getTime() + 100),
        contentText: "$100.00",
        structuredData: { httpStatus: 200 },
        contentHash: "1".repeat(64),
        sourceRevision: '"e1"',
        warnings: [],
      },
    });
    expect(baseline?.duplicate).toBe(false);
    expect(baseline?.run.status).toBe("SUCCEEDED_BASELINE");
    expect(baseline?.snapshot?.isBaseline).toBe(true);

    // Duplicate scheduledKey must not insert another run or snapshot.
    const replay = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_a",
      scheduledKey: "manual:1",
      adapter: "WEB_STATIC",
      startedAt: t1,
      finishedAt: new Date(t1.getTime() + 120),
      httpStatus: 200,
      capture: {
        capturedAt: new Date(t1.getTime() + 100),
        contentText: "$100.00",
        structuredData: { httpStatus: 200 },
        contentHash: "1".repeat(64),
        sourceRevision: '"e1"',
        warnings: [],
      },
    });
    expect(replay?.duplicate).toBe(true);

    // Unchanged content hash logs run without creating a duplicate snapshot.
    const t2 = new Date("2026-11-26T08:30:00.000Z");
    const unchanged = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_a",
      scheduledKey: "manual:2",
      adapter: "WEB_STATIC",
      startedAt: t2,
      finishedAt: new Date(t2.getTime() + 90),
      httpStatus: 200,
      capture: {
        capturedAt: new Date(t2.getTime() + 80),
        contentText: "$100.00",
        structuredData: { httpStatus: 200 },
        contentHash: "1".repeat(64),
        sourceRevision: '"e1"',
        warnings: [],
      },
    });
    expect(unchanged?.run.status).toBe("SUCCEEDED_UNCHANGED");
    expect(unchanged?.snapshot).toBeNull();

    // Changed hash stores a new immutable snapshot.
    const t3 = new Date("2026-11-26T09:00:00.000Z");
    const changed = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_a",
      scheduledKey: "manual:3",
      adapter: "WEB_STATIC",
      startedAt: t3,
      finishedAt: new Date(t3.getTime() + 110),
      httpStatus: 200,
      capture: {
        capturedAt: new Date(t3.getTime() + 100),
        contentText: "$79.00",
        structuredData: { httpStatus: 200 },
        contentHash: "2".repeat(64),
        sourceRevision: '"e2"',
        warnings: [],
      },
    });
    expect(changed?.run.status).toBe("SUCCEEDED_CHANGED");
    expect(changed?.snapshot?.isBaseline).toBe(false);
    expect(changed?.snapshot?.contentText).toBe("$79.00");

    // Tenant B cannot record captures or read monitor history for Tenant A.
    const crossTenantWrite = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_b",
      scheduledKey: "manual:idor",
      adapter: "WEB_STATIC",
      startedAt: t3,
      finishedAt: t3,
      httpStatus: 200,
      capture: {
        capturedAt: t3,
        contentText: "hijack",
        structuredData: {},
        contentHash: "3".repeat(64),
        warnings: [],
      },
    });
    expect(crossTenantWrite).toBeNull();

    const crossTenantHistory = await listMonitorHistoryForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_b",
      limit: 20,
    });
    expect(crossTenantHistory).toBeNull();

    const historyA = await listMonitorHistoryForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_a",
      limit: 20,
    });
    expect(historyA?.runs).toHaveLength(3);
    expect(historyA?.snapshots).toHaveLength(2);
  });

  it("transitions monitor to SELECTOR_REVIEW_REQUIRED on missing/ambiguous selector failure", async () => {
    const monitor = await createMonitorForOwner(testDb, {
      ownerId: "m2_user_a",
      name: "Selector Watch",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/selector",
      canonicalTarget: "https://example.com/selector",
      intervalSeconds: 1800,
      maxActiveMonitors: 15,
    });

    const t = new Date("2026-11-26T10:00:00.000Z");
    const failure = await recordCaptureFailureForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m2_user_a",
      scheduledKey: "manual:sel-fail",
      adapter: "WEB_STATIC",
      startedAt: t,
      finishedAt: new Date(t.getTime() + 50),
      httpStatus: 200,
      errorCode: "SELECTOR_AMBIGUOUS",
      retryable: false,
    });

    expect(failure?.run.status).toBe("SELECTOR_REVIEW_REQUIRED");
    expect(failure?.monitorStatus).toBe("SELECTOR_REVIEW_REQUIRED");

    const updatedMonitor = await getMonitorByIdForOwner(testDb, {
      id: monitor.id,
      ownerId: "m2_user_a",
    });
    expect(updatedMonitor?.status).toBe("SELECTOR_REVIEW_REQUIRED");
    expect(updatedMonitor?.lastErrorCode).toBe("SELECTOR_AMBIGUOUS");
    expect(updatedMonitor?.nextCheckAt).toBeNull();
  });
});
