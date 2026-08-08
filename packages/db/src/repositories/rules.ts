// SPDX-License-Identifier: Apache-2.0
import { initializeBaselineRuleState, type RuleState, type RuleType } from "@watchweft/core";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import { auditLog } from "../schema/audit-log.js";
import { monitorRules, type MonitorRuleRow } from "../schema/monitor-rules.js";
import { monitors } from "../schema/monitors.js";
import { notificationChannels } from "../schema/notification-channels.js";
import { snapshots } from "../schema/snapshots.js";
import { RuleQuotaExceededError } from "./errors.js";

export interface CreateRuleInput {
  monitorId: string;
  ownerId: string;
  name: string;
  ruleType: RuleType;
  config: Record<string, unknown>;
  enabled?: boolean;
  channelIds?: string[];
  cooldownSeconds?: number;
  maxRulesPerMonitor?: number;
}

export interface UpdateRulePatch {
  name?: string;
  enabled?: boolean;
  channelIds?: string[];
  cooldownSeconds?: number;
  config?: Record<string, unknown>;
}

const DEFAULT_MAX_RULES_PER_MONITOR = 20;

export async function listRulesForMonitorOwner(
  db: WatchWeftDb,
  params: { monitorId: string; ownerId: string },
): Promise<MonitorRuleRow[] | null> {
  const monitorRows = await db
    .select({ id: monitors.id })
    .from(monitors)
    .where(and(eq(monitors.id, params.monitorId), eq(monitors.ownerId, params.ownerId)))
    .limit(1);

  if (!monitorRows[0]) {
    return null;
  }

  return db
    .select()
    .from(monitorRules)
    .where(
      and(eq(monitorRules.monitorId, params.monitorId), eq(monitorRules.ownerId, params.ownerId)),
    )
    .orderBy(asc(monitorRules.createdAt), asc(monitorRules.id));
}

export async function createRuleForMonitorOwner(
  db: WatchWeftDb,
  input: CreateRuleInput,
): Promise<MonitorRuleRow | null> {
  const maxRules = input.maxRulesPerMonitor ?? DEFAULT_MAX_RULES_PER_MONITOR;

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.monitorId}))`);

    const monitorRows = await tx
      .select({ id: monitors.id })
      .from(monitors)
      .where(and(eq(monitors.id, input.monitorId), eq(monitors.ownerId, input.ownerId)))
      .limit(1);

    if (!monitorRows[0]) {
      return null;
    }

    const existingCountRows = await tx
      .select({ total: count() })
      .from(monitorRules)
      .where(
        and(eq(monitorRules.monitorId, input.monitorId), eq(monitorRules.ownerId, input.ownerId)),
      );
    const existingCount = Number(existingCountRows[0]?.total ?? 0);
    if (existingCount >= maxRules) {
      throw new RuleQuotaExceededError(maxRules);
    }

    const latestSnapRows = await tx
      .select()
      .from(snapshots)
      .where(and(eq(snapshots.monitorId, input.monitorId), eq(snapshots.ownerId, input.ownerId)))
      .orderBy(desc(snapshots.capturedAt), desc(snapshots.id))
      .limit(1);

    const latestSnap = latestSnapRows[0];
    const initialState: RuleState = latestSnap
      ? initializeBaselineRuleState(input.ruleType, input.config, {
          id: latestSnap.id,
          contentText: latestSnap.contentText,
          contentHash: latestSnap.contentHash,
          numericValue: latestSnap.numericValue,
          currencyCode: latestSnap.currencyCode,
          structuredData: latestSnap.structuredData,
        })
      : {
          armed: true,
          lastMatched: false,
          rollingHighValue: null,
          lastObservedValue: null,
          lastFiredAt: null,
        };

    let ownedChannelIds: string[] = [];
    if (input.channelIds && input.channelIds.length > 0) {
      const channelRows = await tx
        .select({ id: notificationChannels.id })
        .from(notificationChannels)
        .where(
          and(
            eq(notificationChannels.ownerId, input.ownerId),
            inArray(notificationChannels.id, input.channelIds),
          ),
        );
      ownedChannelIds = channelRows.map((row) => row.id);
    }

    const now = new Date();
    const insertedRows = await tx
      .insert(monitorRules)
      .values({
        monitorId: input.monitorId,
        ownerId: input.ownerId,
        name: input.name,
        ruleType: input.ruleType,
        config: input.config,
        enabled: input.enabled ?? true,
        channelIds: ownedChannelIds,
        state: initialState,
        cooldownSeconds: input.cooldownSeconds ?? 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const created = insertedRows[0];
    if (!created) {
      throw new Error("Failed to insert monitor rule");
    }

    await tx.insert(auditLog).values({
      actorId: input.ownerId,
      action: "rule.created",
      resourceType: "monitor_rule",
      resourceId: created.id,
      metadata: {
        monitorId: input.monitorId,
        ruleType: created.ruleType,
      },
    });

    return created;
  });
}

export async function updateRuleForOwner(
  db: WatchWeftDb,
  params: {
    ruleId: string;
    monitorId: string;
    ownerId: string;
    patch: UpdateRulePatch;
  },
): Promise<MonitorRuleRow | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${params.monitorId}))`);

    const existingRows = await tx
      .select()
      .from(monitorRules)
      .where(
        and(
          eq(monitorRules.id, params.ruleId),
          eq(monitorRules.monitorId, params.monitorId),
          eq(monitorRules.ownerId, params.ownerId),
        ),
      )
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      return null;
    }

    let nextState = existing.state;
    const nextConfig = params.patch.config ?? existing.config;
    if (params.patch.config !== undefined) {
      const latestSnapRows = await tx
        .select()
        .from(snapshots)
        .where(
          and(eq(snapshots.monitorId, params.monitorId), eq(snapshots.ownerId, params.ownerId)),
        )
        .orderBy(desc(snapshots.capturedAt), desc(snapshots.id))
        .limit(1);

      const latestSnap = latestSnapRows[0];
      nextState = latestSnap
        ? initializeBaselineRuleState(existing.ruleType, nextConfig, {
            id: latestSnap.id,
            contentText: latestSnap.contentText,
            contentHash: latestSnap.contentHash,
            numericValue: latestSnap.numericValue,
            currencyCode: latestSnap.currencyCode,
            structuredData: latestSnap.structuredData,
          })
        : {
            armed: true,
            lastMatched: false,
            rollingHighValue: null,
            lastObservedValue: null,
            lastFiredAt: null,
          };
    }

    let nextChannelIds = existing.channelIds;
    if (params.patch.channelIds !== undefined) {
      if (params.patch.channelIds.length === 0) {
        nextChannelIds = [];
      } else {
        const channelRows = await tx
          .select({ id: notificationChannels.id })
          .from(notificationChannels)
          .where(
            and(
              eq(notificationChannels.ownerId, params.ownerId),
              inArray(notificationChannels.id, params.patch.channelIds),
            ),
          );
        nextChannelIds = channelRows.map((row) => row.id);
      }
    }

    const now = new Date();
    const updatedRows = await tx
      .update(monitorRules)
      .set({
        name: params.patch.name ?? existing.name,
        enabled: params.patch.enabled ?? existing.enabled,
        channelIds: nextChannelIds,
        cooldownSeconds: params.patch.cooldownSeconds ?? existing.cooldownSeconds,
        config: nextConfig,
        state: nextState,
        updatedAt: now,
      })
      .where(
        and(
          eq(monitorRules.id, params.ruleId),
          eq(monitorRules.monitorId, params.monitorId),
          eq(monitorRules.ownerId, params.ownerId),
        ),
      )
      .returning();

    const updated = updatedRows[0] ?? null;
    if (updated) {
      await tx.insert(auditLog).values({
        actorId: params.ownerId,
        action: "rule.updated",
        resourceType: "monitor_rule",
        resourceId: updated.id,
        metadata: {
          monitorId: params.monitorId,
          changedFields: Object.keys(params.patch),
        },
      });
    }

    return updated;
  });
}

export async function deleteRuleForOwner(
  db: WatchWeftDb,
  params: { ruleId: string; monitorId: string; ownerId: string },
): Promise<{ id: string; name: string } | null> {
  return db.transaction(async (tx) => {
    const deletedRows = await tx
      .delete(monitorRules)
      .where(
        and(
          eq(monitorRules.id, params.ruleId),
          eq(monitorRules.monitorId, params.monitorId),
          eq(monitorRules.ownerId, params.ownerId),
        ),
      )
      .returning({ id: monitorRules.id, name: monitorRules.name });

    const deleted = deletedRows[0];
    if (!deleted) {
      return null;
    }

    await tx.insert(auditLog).values({
      actorId: params.ownerId,
      action: "rule.deleted",
      resourceType: "monitor_rule",
      resourceId: deleted.id,
      metadata: {
        monitorId: params.monitorId,
        name: deleted.name,
      },
    });

    return deleted;
  });
}
