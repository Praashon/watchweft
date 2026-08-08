// SPDX-License-Identifier: Apache-2.0
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateRuleConfig } from "@watchweft/core";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type WatchWeftDb } from "../client.js";
import { loadRootEnv } from "../env-loader.js";
import {
  createMonitorForOwner,
  createRuleForMonitorOwner,
  deleteRuleForOwner,
  ensureActiveUserProjection,
  listMonitorHistoryForOwner,
  listRulesForMonitorOwner,
  recordCaptureSuccessForOwner,
  updateRuleForOwner,
} from "../repositories/index.js";

loadRootEnv();

const baseDatabaseUrl = process.env.DATABASE_URL;
const isCi = process.env.CI === "true";

if (!baseDatabaseUrl && isCi) {
  throw new Error("DATABASE_URL must be set in CI to run Milestone 3 integration tests");
}

const describeDb = baseDatabaseUrl ? describe : describe.skip;

describeDb("Milestone 3 PostgreSQL integration suite", () => {
  const testDbName = `watchweft_m3_test_${Date.now()}`;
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

  it("evaluates baseline non-alert, threshold crossing, re-arm, and diffs transactionally with full IDOR protection", async () => {
    await ensureActiveUserProjection(testDb, {
      id: "m3_user_a",
      email: "a@example.com",
      displayName: "User A",
    });
    await ensureActiveUserProjection(testDb, {
      id: "m3_user_b",
      email: "b@example.com",
      displayName: "User B",
    });

    const monitor = await createMonitorForOwner(testDb, {
      ownerId: "m3_user_a",
      name: "Headphones Price",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/headphones",
      canonicalTarget: "https://example.com/headphones",
      intervalSeconds: 1800,
      maxActiveMonitors: 15,
    });

    const ruleConfig = validateRuleConfig("NUMBER_BELOW", {
      threshold: "80.00",
      resetThreshold: "85.00",
      currencyCode: "USD",
      semanticType: "price",
    });

    const rule = await createRuleForMonitorOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      name: "Price below 80 USD",
      ruleType: "NUMBER_BELOW",
      config: ruleConfig,
      cooldownSeconds: 0,
    });
    expect(rule).not.toBeNull();

    // Tenant B IDOR checks on rules.
    expect(
      await listRulesForMonitorOwner(testDb, { monitorId: monitor.id, ownerId: "m3_user_b" }),
    ).toBeNull();
    expect(
      await createRuleForMonitorOwner(testDb, {
        monitorId: monitor.id,
        ownerId: "m3_user_b",
        name: "Hijack",
        ruleType: "ANY_TEXT_CHANGE",
        config: {},
      }),
    ).toBeNull();
    expect(
      await updateRuleForOwner(testDb, {
        ruleId: rule!.id,
        monitorId: monitor.id,
        ownerId: "m3_user_b",
        patch: { enabled: false },
      }),
    ).toBeNull();
    expect(
      await deleteRuleForOwner(testDb, {
        ruleId: rule!.id,
        monitorId: monitor.id,
        ownerId: "m3_user_b",
      }),
    ).toBeNull();

    // 1. Baseline capture USD 83.00 -> no diffEvent and no ruleEvents.
    const t1 = new Date("2026-11-26T08:00:00Z");
    const c1 = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      scheduledKey: "m3:1",
      adapter: "WEB_STATIC",
      startedAt: t1,
      finishedAt: new Date(t1.getTime() + 50),
      httpStatus: 200,
      capture: {
        capturedAt: t1,
        contentText: "USD 83.00",
        structuredData: {},
        contentHash: "a".repeat(64),
        warnings: [],
      },
    });
    expect(c1?.diffEvent).toBeNull();
    expect(c1?.ruleEvents).toHaveLength(0);

    // 2. Drop to USD 79.00 -> creates diffEvent and fires rule once.
    const t2 = new Date("2026-11-26T08:15:00Z");
    const c2 = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      scheduledKey: "m3:2",
      adapter: "WEB_STATIC",
      startedAt: t2,
      finishedAt: new Date(t2.getTime() + 50),
      httpStatus: 200,
      capture: {
        capturedAt: t2,
        contentText: "USD 79.00",
        structuredData: {},
        contentHash: "b".repeat(64),
        warnings: [],
      },
    });
    expect(c2?.diffEvent).not.toBeNull();
    expect(c2?.ruleEvents).toHaveLength(1);
    expect(c2?.ruleEvents[0]?.outcome).toBe("FIRED");

    // 3. Further drop to USD 77.00 while disarmed -> creates diffEvent + MUTED_DISARMED event.
    const t3 = new Date("2026-11-26T08:30:00Z");
    const c3 = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      scheduledKey: "m3:3",
      adapter: "WEB_STATIC",
      startedAt: t3,
      finishedAt: new Date(t3.getTime() + 50),
      httpStatus: 200,
      capture: {
        capturedAt: t3,
        contentText: "USD 77.00",
        structuredData: {},
        contentHash: "c".repeat(64),
        warnings: [],
      },
    });
    expect(c3?.ruleEvents).toHaveLength(1);
    expect(c3?.ruleEvents[0]?.outcome).toBe("MUTED_DISARMED");

    // 4. Rise above resetThreshold to USD 88.00 -> re-arms without firing.
    const t4 = new Date("2026-11-26T08:45:00Z");
    const c4 = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      scheduledKey: "m3:4",
      adapter: "WEB_STATIC",
      startedAt: t4,
      finishedAt: new Date(t4.getTime() + 50),
      httpStatus: 200,
      capture: {
        capturedAt: t4,
        contentText: "USD 88.00",
        structuredData: {},
        contentHash: "d".repeat(64),
        warnings: [],
      },
    });
    expect(c4?.ruleEvents).toHaveLength(0);

    // 5. Drop again to USD 76.00 -> fires again.
    const t5 = new Date("2026-11-26T09:00:00Z");
    const c5 = await recordCaptureSuccessForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      scheduledKey: "m3:5",
      adapter: "WEB_STATIC",
      startedAt: t5,
      finishedAt: new Date(t5.getTime() + 50),
      httpStatus: 200,
      capture: {
        capturedAt: t5,
        contentText: "USD 76.00",
        structuredData: {},
        contentHash: "e".repeat(64),
        warnings: [],
      },
    });
    expect(c5?.ruleEvents).toHaveLength(1);
    expect(c5?.ruleEvents[0]?.outcome).toBe("FIRED");

    const history = await listMonitorHistoryForOwner(testDb, {
      monitorId: monitor.id,
      ownerId: "m3_user_a",
      limit: 20,
    });
    expect(history?.diffEvents).toHaveLength(4);
    expect(history?.ruleEvents).toHaveLength(3);
  });
});
