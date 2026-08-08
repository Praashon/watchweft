// SPDX-License-Identifier: Apache-2.0
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type WatchWeftDb } from "../client.js";
import { loadRootEnv } from "../env-loader.js";
import {
  AccountDeletedError,
  MonitorQuotaExceededError,
  createMonitorForOwner,
  deleteMonitorForOwner,
  deleteUserAccountData,
  ensureActiveUserProjection,
  getMonitorByIdForOwner,
  getUserById,
  listMonitorsByOwner,
  processWebhookIdempotently,
  syncUserFromWebhook,
  updateMonitorForOwner,
} from "../repositories/index.js";
import { auditLog } from "../schema/audit-log.js";

loadRootEnv();

const baseDatabaseUrl = process.env.DATABASE_URL;
const isCi = process.env.CI === "true";

if (!baseDatabaseUrl && isCi) {
  throw new Error("DATABASE_URL must be set in CI to run PostgreSQL integration tests");
}

const describeDb = baseDatabaseUrl ? describe : describe.skip;

describeDb("Milestone 1 PostgreSQL integration suite", () => {
  const testDbName = `watchweft_m1_test_${Date.now()}`;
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

  it("enforces full tenant isolation (IDOR) across read, list, update, and delete", async () => {
    await ensureActiveUserProjection(testDb, {
      id: "user_tenant_a",
      email: "a@example.com",
      displayName: "Tenant A",
    });
    await ensureActiveUserProjection(testDb, {
      id: "user_tenant_b",
      email: "b@example.com",
      displayName: "Tenant B",
    });

    const monitorA = await createMonitorForOwner(testDb, {
      ownerId: "user_tenant_a",
      name: "Tenant A Product Page",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/a",
      canonicalTarget: "https://example.com/a",
      intervalSeconds: 1800,
      maxActiveMonitors: 15,
    });

    const listB = await listMonitorsByOwner(testDb, {
      ownerId: "user_tenant_b",
      limit: 50,
      offset: 0,
    });
    expect(listB.items).toHaveLength(0);
    expect(listB.total).toBe(0);

    const getAsB = await getMonitorByIdForOwner(testDb, {
      id: monitorA.id,
      ownerId: "user_tenant_b",
    });
    expect(getAsB).toBeNull();

    const updateAsB = await updateMonitorForOwner(testDb, {
      id: monitorA.id,
      ownerId: "user_tenant_b",
      patch: { name: "Hijacked" },
      maxActiveMonitors: 15,
    });
    expect(updateAsB).toBeNull();

    const deleteAsB = await deleteMonitorForOwner(testDb, {
      id: monitorA.id,
      ownerId: "user_tenant_b",
    });
    expect(deleteAsB).toBeNull();

    const stillOwnedByA = await getMonitorByIdForOwner(testDb, {
      id: monitorA.id,
      ownerId: "user_tenant_a",
    });
    expect(stillOwnedByA?.name).toBe("Tenant A Product Page");
  });

  it("enforces active monitor quota on creation and PAUSED -> ACTIVE resume", async () => {
    await ensureActiveUserProjection(testDb, {
      id: "user_quota",
      email: "quota@example.com",
      displayName: "Quota User",
    });

    await createMonitorForOwner(testDb, {
      ownerId: "user_quota",
      name: "Active 1",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/1",
      canonicalTarget: "https://example.com/1",
      intervalSeconds: 1800,
      status: "ACTIVE",
      maxActiveMonitors: 1,
    });

    await expect(
      createMonitorForOwner(testDb, {
        ownerId: "user_quota",
        name: "Active 2 Blocked",
        sourceType: "WEB_STATIC",
        targetUrl: "https://example.com/2",
        canonicalTarget: "https://example.com/2",
        intervalSeconds: 1800,
        status: "ACTIVE",
        maxActiveMonitors: 1,
      }),
    ).rejects.toBeInstanceOf(MonitorQuotaExceededError);

    const pausedMonitor = await createMonitorForOwner(testDb, {
      ownerId: "user_quota",
      name: "Paused 2 Allowed",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/2",
      canonicalTarget: "https://example.com/2",
      intervalSeconds: 1800,
      status: "PAUSED",
      maxActiveMonitors: 1,
    });

    await expect(
      updateMonitorForOwner(testDb, {
        id: pausedMonitor.id,
        ownerId: "user_quota",
        patch: { status: "ACTIVE" },
        maxActiveMonitors: 1,
      }),
    ).rejects.toBeInstanceOf(MonitorQuotaExceededError);
  });

  it("processes duplicate Clerk webhook events idempotently", async () => {
    let handlerExecutions = 0;

    const first = await processWebhookIdempotently(testDb, {
      provider: "CLERK",
      providerEventId: "msg_svix_1",
      eventType: "user.created",
      payloadHash: "abc123",
      signatureStatus: "verified",
      handler: async (tx) => {
        handlerExecutions += 1;
        await syncUserFromWebhook(tx, {
          id: "user_webhook_1",
          email: "hook@example.com",
          displayName: "Hook User",
        });
        return "created";
      },
    });

    const duplicate = await processWebhookIdempotently(testDb, {
      provider: "CLERK",
      providerEventId: "msg_svix_1",
      eventType: "user.created",
      payloadHash: "abc123",
      signatureStatus: "verified",
      handler: async () => {
        handlerExecutions += 1;
        return "should_not_run";
      },
    });

    expect(first).toEqual({ duplicate: false, result: "created" });
    expect(duplicate).toEqual({ duplicate: true });
    expect(handlerExecutions).toBe(1);

    const syncedUser = await getUserById(testDb, "user_webhook_1");
    expect(syncedUser?.email).toBe("hook@example.com");
  });

  it("deletes user account data transactionally while preserving audit logs and other tenants", async () => {
    const deletionResult = await deleteUserAccountData(testDb, "user_tenant_a", "user_requested");
    expect(deletionResult.deletedMonitorCount).toBe(1);

    const deletedUser = await getUserById(testDb, "user_tenant_a");
    expect(deletedUser?.deletedAt).not.toBeNull();
    expect(deletedUser?.email).toBeNull();
    expect(deletedUser?.displayName).toBeNull();

    const remainingMonitorsA = await listMonitorsByOwner(testDb, {
      ownerId: "user_tenant_a",
      limit: 10,
      offset: 0,
    });
    expect(remainingMonitorsA.total).toBe(0);

    await expect(
      ensureActiveUserProjection(testDb, {
        id: "user_tenant_a",
        email: "a@example.com",
        displayName: "Tenant A",
      }),
    ).rejects.toBeInstanceOf(AccountDeletedError);

    const auditRows = await testDb
      .select()
      .from(auditLog)
      .where(eq(auditLog.actorId, "user_tenant_a"));
    expect(auditRows.some((row) => row.action === "account.deleted")).toBe(true);

    const tenantBUser = await getUserById(testDb, "user_tenant_b");
    expect(tenantBUser?.deletedAt).toBeNull();
  });
});
