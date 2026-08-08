// SPDX-License-Identifier: Apache-2.0
import { and, count, desc, eq, sql } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import { auditLog } from "../schema/audit-log.js";
import type { MonitorStatus, SourceType } from "../schema/enums.js";
import { monitors, type MonitorRow } from "../schema/monitors.js";
import { AccountDeletedError, MonitorQuotaExceededError } from "./errors.js";
import { getUserById } from "./users.js";

export interface ListMonitorsParams {
  ownerId: string;
  status?: MonitorStatus;
  limit: number;
  offset: number;
}

export interface ListMonitorsResult {
  items: MonitorRow[];
  total: number;
  summary: {
    totalAll: number;
    active: number;
    paused: number;
    attention: number;
  };
}

export interface CreateMonitorInput {
  ownerId: string;
  name: string;
  sourceType: SourceType;
  targetUrl: string;
  canonicalTarget: string;
  adapterConfig?: Record<string, unknown>;
  selectorIdentity?: Record<string, unknown> | null;
  intervalSeconds: number;
  status?: "ACTIVE" | "PAUSED";
  maxActiveMonitors: number;
}

export interface UpdateMonitorPatch {
  name?: string;
  status?: "ACTIVE" | "PAUSED";
  intervalSeconds?: number;
  adapterConfig?: Record<string, unknown>;
  selectorIdentity?: Record<string, unknown> | null;
}

export async function listMonitorsByOwner(
  db: WatchWeftDb,
  params: ListMonitorsParams,
): Promise<ListMonitorsResult> {
  const filterCondition = params.status
    ? and(eq(monitors.ownerId, params.ownerId), eq(monitors.status, params.status))
    : eq(monitors.ownerId, params.ownerId);

  const [items, filteredCountRows, summaryRows] = await Promise.all([
    db
      .select()
      .from(monitors)
      .where(filterCondition)
      .orderBy(desc(monitors.createdAt), desc(monitors.id))
      .limit(params.limit)
      .offset(params.offset),
    db.select({ total: count() }).from(monitors).where(filterCondition),
    db
      .select({
        totalAll: count(),
        active: sql<number>`count(*) filter (where ${monitors.status} = 'ACTIVE')::int`,
        paused: sql<number>`count(*) filter (where ${monitors.status} = 'PAUSED')::int`,
        attention: sql<number>`count(*) filter (where ${monitors.status} in ('DEGRADED', 'SELECTOR_REVIEW_REQUIRED', 'ERROR'))::int`,
      })
      .from(monitors)
      .where(eq(monitors.ownerId, params.ownerId)),
  ]);

  const summaryRow = summaryRows[0];

  return {
    items,
    total: Number(filteredCountRows[0]?.total ?? 0),
    summary: {
      totalAll: Number(summaryRow?.totalAll ?? 0),
      active: Number(summaryRow?.active ?? 0),
      paused: Number(summaryRow?.paused ?? 0),
      attention: Number(summaryRow?.attention ?? 0),
    },
  };
}

export async function getMonitorByIdForOwner(
  db: WatchWeftDb,
  params: { id: string; ownerId: string },
): Promise<MonitorRow | null> {
  const rows = await db
    .select()
    .from(monitors)
    .where(and(eq(monitors.id, params.id), eq(monitors.ownerId, params.ownerId)))
    .limit(1);

  return rows[0] ?? null;
}

export async function createMonitorForOwner(
  db: WatchWeftDb,
  input: CreateMonitorInput,
): Promise<MonitorRow> {
  const desiredStatus = input.status ?? "ACTIVE";

  return db.transaction(async (tx) => {
    // Per-owner lock serializes quota enforcement under concurrent requests.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.ownerId}))`);

    const user = await getUserById(tx, input.ownerId);
    if (!user || user.deletedAt !== null) {
      throw new AccountDeletedError(input.ownerId);
    }

    if (desiredStatus === "ACTIVE") {
      const activeCountRows = await tx
        .select({ total: count() })
        .from(monitors)
        .where(and(eq(monitors.ownerId, input.ownerId), eq(monitors.status, "ACTIVE")));
      const activeCount = Number(activeCountRows[0]?.total ?? 0);

      if (activeCount >= input.maxActiveMonitors) {
        throw new MonitorQuotaExceededError(input.maxActiveMonitors);
      }
    }

    const now = new Date();
    const nextCheckAt =
      desiredStatus === "ACTIVE" ? new Date(now.getTime() + input.intervalSeconds * 1000) : null;

    const insertedRows = await tx
      .insert(monitors)
      .values({
        ownerId: input.ownerId,
        name: input.name,
        sourceType: input.sourceType,
        targetUrl: input.targetUrl,
        canonicalTarget: input.canonicalTarget,
        adapterConfig: input.adapterConfig ?? {},
        selectorIdentity: input.selectorIdentity ?? null,
        status: desiredStatus,
        intervalSeconds: input.intervalSeconds,
        nextCheckAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const created = insertedRows[0];
    if (!created) {
      throw new Error("Failed to insert monitor");
    }

    await tx.insert(auditLog).values({
      actorId: input.ownerId,
      action: "monitor.created",
      resourceType: "monitor",
      resourceId: created.id,
      metadata: {
        sourceType: created.sourceType,
        status: created.status,
        intervalSeconds: created.intervalSeconds,
      },
    });

    return created;
  });
}

export async function updateMonitorForOwner(
  db: WatchWeftDb,
  params: {
    id: string;
    ownerId: string;
    patch: UpdateMonitorPatch;
    maxActiveMonitors: number;
  },
): Promise<MonitorRow | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${params.ownerId}))`);

    const existingRows = await tx
      .select()
      .from(monitors)
      .where(and(eq(monitors.id, params.id), eq(monitors.ownerId, params.ownerId)))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      return null;
    }

    const selectorFixed =
      params.patch.selectorIdentity !== undefined || params.patch.adapterConfig !== undefined;
    const nextStatus =
      params.patch.status ??
      (selectorFixed && existing.status === "SELECTOR_REVIEW_REQUIRED"
        ? "ACTIVE"
        : existing.status);
    const nextIntervalSeconds = params.patch.intervalSeconds ?? existing.intervalSeconds;
    const nextName = params.patch.name ?? existing.name;
    const nextAdapterConfig = params.patch.adapterConfig ?? existing.adapterConfig;
    const nextSelectorIdentity =
      params.patch.selectorIdentity !== undefined
        ? params.patch.selectorIdentity
        : existing.selectorIdentity;

    if (nextStatus === "ACTIVE" && existing.status !== "ACTIVE") {
      const activeCountRows = await tx
        .select({ total: count() })
        .from(monitors)
        .where(and(eq(monitors.ownerId, params.ownerId), eq(monitors.status, "ACTIVE")));
      const activeCount = Number(activeCountRows[0]?.total ?? 0);

      if (activeCount >= params.maxActiveMonitors) {
        throw new MonitorQuotaExceededError(params.maxActiveMonitors);
      }
    }

    const now = new Date();
    let nextCheckAt = existing.nextCheckAt;
    if (nextStatus === "PAUSED") {
      nextCheckAt = null;
    } else if (
      nextStatus === "ACTIVE" &&
      (existing.status !== "ACTIVE" ||
        params.patch.intervalSeconds !== undefined ||
        existing.nextCheckAt === null)
    ) {
      nextCheckAt = new Date(now.getTime() + nextIntervalSeconds * 1000);
    }

    const updatedRows = await tx
      .update(monitors)
      .set({
        name: nextName,
        status: nextStatus,
        intervalSeconds: nextIntervalSeconds,
        adapterConfig: nextAdapterConfig,
        selectorIdentity: nextSelectorIdentity,
        ...(selectorFixed ? { consecutiveFailures: 0, lastErrorCode: null } : {}),
        nextCheckAt,
        updatedAt: now,
      })
      .where(and(eq(monitors.id, params.id), eq(monitors.ownerId, params.ownerId)))
      .returning();

    const updated = updatedRows[0] ?? null;
    if (updated) {
      await tx.insert(auditLog).values({
        actorId: params.ownerId,
        action: "monitor.updated",
        resourceType: "monitor",
        resourceId: updated.id,
        metadata: {
          changedFields: Object.keys(params.patch),
          status: updated.status,
          intervalSeconds: updated.intervalSeconds,
        },
      });
    }

    return updated;
  });
}

export async function deleteMonitorForOwner(
  db: WatchWeftDb,
  params: { id: string; ownerId: string },
): Promise<{ id: string; name: string } | null> {
  return db.transaction(async (tx) => {
    const deletedRows = await tx
      .delete(monitors)
      .where(and(eq(monitors.id, params.id), eq(monitors.ownerId, params.ownerId)))
      .returning({ id: monitors.id, name: monitors.name });

    const deleted = deletedRows[0];
    if (!deleted) {
      return null;
    }

    await tx.insert(auditLog).values({
      actorId: params.ownerId,
      action: "monitor.deleted",
      resourceType: "monitor",
      resourceId: deleted.id,
      metadata: {
        name: deleted.name,
      },
    });

    return deleted;
  });
}
