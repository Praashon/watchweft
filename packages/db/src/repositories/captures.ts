// SPDX-License-Identifier: Apache-2.0
import {
  computeTextDiff,
  evaluateRule,
  initializeBaselineRuleState,
  sha256Hex,
} from "@watchweft/core";
import { and, desc, eq, like, sql } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import { diffEvents, type DiffEventRow } from "../schema/diff-events.js";
import type { MonitorStatus, RunStatus, SourceType } from "../schema/enums.js";
import { monitorRules } from "../schema/monitor-rules.js";
import { monitorRuns, type MonitorRunRow } from "../schema/monitor-runs.js";
import { monitors } from "../schema/monitors.js";
import { notificationChannels } from "../schema/notification-channels.js";
import { notificationDeliveries, notificationOutbox } from "../schema/notifications.js";
import { ruleEvents, type RuleEventRow } from "../schema/rule-events.js";
import { snapshots, type SnapshotRow } from "../schema/snapshots.js";
import { computeRetryBackoffSeconds } from "./scheduler.js";

export interface CaptureSuccessInput {
  monitorId: string;
  ownerId: string;
  scheduledKey: string;
  adapter: SourceType;
  startedAt: Date;
  finishedAt: Date;
  httpStatus: number | null;
  nextCheckJitterMs?: number;
  capture: {
    capturedAt: Date;
    contentText: string;
    structuredData: Record<string, unknown>;
    numericValue?: string | null;
    currencyCode?: string | null;
    contentHash: string;
    sourceRevision?: string | null;
    notModified?: boolean;
    assetKey?: string | null;
    visualDiffScore?: string | null;
    visualDiffPayload?: {
      diffPercent: number;
      changedPixels: number;
      totalPixels: number;
      assetKey?: string;
    } | null;
    warnings: string[];
  };
}

export interface CaptureFailureInput {
  monitorId: string;
  ownerId: string;
  scheduledKey: string;
  adapter: SourceType;
  startedAt: Date;
  finishedAt: Date;
  httpStatus: number | null;
  errorCode: string;
  retryable: boolean;
  retryAfterSeconds?: number | null;
}

export interface RecordCaptureSuccessOutcome {
  duplicate: boolean;
  run: MonitorRunRow;
  snapshot: SnapshotRow | null;
  diffEvent: DiffEventRow | null;
  ruleEvents: RuleEventRow[];
  monitorStatus: MonitorStatus;
}

export interface RecordCaptureFailureOutcome {
  duplicate: boolean;
  run: MonitorRunRow;
  monitorStatus: MonitorStatus;
}

export interface MonitorHistoryResult {
  runs: MonitorRunRow[];
  snapshots: SnapshotRow[];
  diffEvents: DiffEventRow[];
  ruleEvents: RuleEventRow[];
}

function classifyFailureStatus(input: CaptureFailureInput): {
  runStatus: RunStatus;
  nextMonitorStatus: (currentStatus: MonitorStatus, nextFailures: number) => MonitorStatus;
  pauseNextCheck: boolean;
} {
  if (
    input.errorCode === "SELECTOR_NOT_FOUND" ||
    input.errorCode === "SELECTOR_AMBIGUOUS" ||
    input.errorCode === "INVALID_SELECTOR"
  ) {
    return {
      runStatus: "SELECTOR_REVIEW_REQUIRED",
      nextMonitorStatus: () => "SELECTOR_REVIEW_REQUIRED",
      pauseNextCheck: true,
    };
  }

  if (
    input.errorCode === "BLOCKED_BY_TARGET" ||
    input.errorCode === "ACCESS_DENIED" ||
    input.errorCode === "SSRF_BLOCKED"
  ) {
    return {
      runStatus: "BLOCKED",
      nextMonitorStatus: () => "ERROR",
      pauseNextCheck: true,
    };
  }

  if (!input.retryable) {
    return {
      runStatus: "FAILED_PERMANENT",
      nextMonitorStatus: () => "ERROR",
      pauseNextCheck: true,
    };
  }

  return {
    runStatus: "FAILED_RETRYABLE",
    nextMonitorStatus: (currentStatus, nextFailures) => {
      if (currentStatus === "PAUSED") {
        return "PAUSED";
      }
      return nextFailures >= 5 ? "ERROR" : "DEGRADED";
    },
    pauseNextCheck: false,
  };
}

export async function recordCaptureSuccessForOwner(
  db: WatchWeftDb,
  input: CaptureSuccessInput,
): Promise<RecordCaptureSuccessOutcome | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.monitorId}))`);

    const monitorRows = await tx
      .select()
      .from(monitors)
      .where(and(eq(monitors.id, input.monitorId), eq(monitors.ownerId, input.ownerId)))
      .limit(1);

    const monitor = monitorRows[0];
    if (!monitor) {
      return null;
    }

    const existingRunRows = await tx
      .select()
      .from(monitorRuns)
      .where(
        and(
          eq(monitorRuns.monitorId, input.monitorId),
          eq(monitorRuns.scheduledKey, input.scheduledKey),
        ),
      )
      .limit(1);

    if (existingRunRows[0]) {
      return {
        duplicate: true,
        run: existingRunRows[0],
        snapshot: null,
        diffEvent: null,
        ruleEvents: [],
        monitorStatus: monitor.status,
      };
    }

    const latestSnapshotRows = await tx
      .select()
      .from(snapshots)
      .where(and(eq(snapshots.monitorId, input.monitorId), eq(snapshots.ownerId, input.ownerId)))
      .orderBy(desc(snapshots.capturedAt), desc(snapshots.id))
      .limit(1);

    const latestSnapshot = latestSnapshotRows[0] ?? null;
    const isBaseline = latestSnapshot === null;
    const isChanged =
      latestSnapshot !== null &&
      input.capture.notModified !== true &&
      latestSnapshot.contentHash !== input.capture.contentHash;
    const runStatus: RunStatus = isBaseline
      ? "SUCCEEDED_BASELINE"
      : isChanged
        ? "SUCCEEDED_CHANGED"
        : "SUCCEEDED_UNCHANGED";

    const durationMs = Math.max(0, input.finishedAt.getTime() - input.startedAt.getTime());

    const insertedRunRows = await tx
      .insert(monitorRuns)
      .values({
        monitorId: input.monitorId,
        ownerId: input.ownerId,
        scheduledKey: input.scheduledKey,
        status: runStatus,
        adapter: input.adapter,
        startedAt: input.startedAt,
        finishedAt: input.finishedAt,
        durationMs,
        httpStatus: input.httpStatus,
        errorCode: null,
        warningCodes: input.capture.warnings,
      })
      .returning();

    const run = insertedRunRows[0];
    if (!run) {
      throw new Error("Failed to insert monitor run");
    }

    let snapshot: SnapshotRow | null = null;
    let createdDiffEvent: DiffEventRow | null = null;
    const createdRuleEvents: RuleEventRow[] = [];

    if (isBaseline || isChanged) {
      const insertedSnapshotRows = await tx
        .insert(snapshots)
        .values({
          monitorId: input.monitorId,
          ownerId: input.ownerId,
          runId: run.id,
          capturedAt: input.capture.capturedAt,
          contentText: input.capture.contentText,
          structuredData: input.capture.structuredData,
          numericValue: input.capture.numericValue ?? null,
          currencyCode: input.capture.currencyCode ?? null,
          contentHash: input.capture.contentHash,
          sourceRevision: input.capture.sourceRevision ?? null,
          assetKey: input.capture.assetKey ?? null,
          visualDiffScore: input.capture.visualDiffScore ?? null,
          isBaseline,
        })
        .returning();
      snapshot = insertedSnapshotRows[0] ?? null;
    }

    const enabledRules = await tx
      .select()
      .from(monitorRules)
      .where(
        and(
          eq(monitorRules.monitorId, input.monitorId),
          eq(monitorRules.ownerId, input.ownerId),
          eq(monitorRules.enabled, true),
        ),
      );

    if (isBaseline && snapshot) {
      for (const rule of enabledRules) {
        const baselineState = initializeBaselineRuleState(rule.ruleType, rule.config, {
          id: snapshot.id,
          contentText: snapshot.contentText,
          contentHash: snapshot.contentHash,
          numericValue: snapshot.numericValue,
          currencyCode: snapshot.currencyCode,
          structuredData: snapshot.structuredData,
        });
        await tx
          .update(monitorRules)
          .set({
            state: baselineState,
            updatedAt: input.finishedAt,
          })
          .where(and(eq(monitorRules.id, rule.id), eq(monitorRules.ownerId, input.ownerId)));
      }
    } else if (isChanged && latestSnapshot && snapshot) {
      const diffPayload = computeTextDiff(latestSnapshot.contentText, snapshot.contentText);
      const eventKey = sha256Hex(`${input.monitorId}:${latestSnapshot.id}:${snapshot.id}`);

      const insertedDiffRows = await tx
        .insert(diffEvents)
        .values({
          monitorId: input.monitorId,
          ownerId: input.ownerId,
          previousSnapshotId: latestSnapshot.id,
          currentSnapshotId: snapshot.id,
          summary: diffPayload.summary,
          diffPayload,
          visualDiffPayload: input.capture.visualDiffPayload ?? null,
          eventKey,
          observedAt: snapshot.capturedAt,
          createdAt: input.finishedAt,
        })
        .onConflictDoNothing({ target: diffEvents.eventKey })
        .returning();

      createdDiffEvent = insertedDiffRows[0] ?? null;
      if (!createdDiffEvent) {
        const existingDiffRows = await tx
          .select()
          .from(diffEvents)
          .where(and(eq(diffEvents.eventKey, eventKey), eq(diffEvents.ownerId, input.ownerId)))
          .limit(1);
        createdDiffEvent = existingDiffRows[0] ?? null;
      }

      if (createdDiffEvent) {
        for (const rule of enabledRules) {
          const evalResult = evaluateRule({
            monitorId: input.monitorId,
            ruleId: rule.id,
            ruleType: rule.ruleType,
            config: rule.config,
            state: rule.state,
            cooldownSeconds: rule.cooldownSeconds,
            cooldownUntil: rule.cooldownUntil,
            lastTransitionKey: rule.lastTransitionKey,
            previousSnapshot: {
              id: latestSnapshot.id,
              contentText: latestSnapshot.contentText,
              contentHash: latestSnapshot.contentHash,
              numericValue: latestSnapshot.numericValue,
              currencyCode: latestSnapshot.currencyCode,
              structuredData: latestSnapshot.structuredData,
            },
            currentSnapshot: {
              id: snapshot.id,
              contentText: snapshot.contentText,
              contentHash: snapshot.contentHash,
              numericValue: snapshot.numericValue,
              currencyCode: snapshot.currencyCode,
              structuredData: snapshot.structuredData,
            },
            evaluatedAt: input.finishedAt,
          });

          await tx
            .update(monitorRules)
            .set({
              state: evalResult.nextState,
              cooldownUntil: evalResult.nextCooldownUntil,
              lastTransitionKey:
                evalResult.outcome === "FIRED" && evalResult.transitionKey
                  ? evalResult.transitionKey
                  : rule.lastTransitionKey,
              updatedAt: input.finishedAt,
            })
            .where(and(eq(monitorRules.id, rule.id), eq(monitorRules.ownerId, input.ownerId)));

          if (evalResult.outcome !== "NOT_MATCHED" && evalResult.transitionKey) {
            const insertedRuleEventRows = await tx
              .insert(ruleEvents)
              .values({
                ruleId: rule.id,
                monitorId: input.monitorId,
                ownerId: input.ownerId,
                diffEventId: createdDiffEvent.id,
                outcome: evalResult.outcome,
                transitionKey: evalResult.transitionKey,
                summary: evalResult.summary,
                details: evalResult.details,
                createdAt: input.finishedAt,
              })
              .onConflictDoNothing({
                target: [ruleEvents.ruleId, ruleEvents.transitionKey],
              })
              .returning();

            const firedRuleEvent = insertedRuleEventRows[0];
            if (firedRuleEvent) {
              createdRuleEvents.push(firedRuleEvent);

              if (firedRuleEvent.outcome === "FIRED") {
                let ownerChannels = await tx
                  .select()
                  .from(notificationChannels)
                  .where(
                    and(
                      eq(notificationChannels.ownerId, input.ownerId),
                      eq(notificationChannels.enabled, true),
                    ),
                  );

                const hasInApp = ownerChannels.some((ch) => ch.type === "IN_APP");
                if (!hasInApp) {
                  const anyInApp = await tx
                    .select()
                    .from(notificationChannels)
                    .where(
                      and(
                        eq(notificationChannels.ownerId, input.ownerId),
                        eq(notificationChannels.type, "IN_APP"),
                      ),
                    )
                    .limit(1);
                  if (!anyInApp[0]) {
                    const insertedInApp = await tx
                      .insert(notificationChannels)
                      .values({
                        ownerId: input.ownerId,
                        type: "IN_APP",
                        label: "WatchWeft Alert Inbox",
                        encryptedConfig: null,
                        maskedPreview: "In-app inbox",
                        keyVersion: "v1",
                        enabled: true,
                        verifiedAt: input.finishedAt,
                      })
                      .returning();
                    if (insertedInApp[0]) {
                      ownerChannels = [...ownerChannels, insertedInApp[0]];
                    }
                  }
                }

                const targetChannels =
                  rule.channelIds.length > 0
                    ? ownerChannels.filter((ch) => rule.channelIds.includes(ch.id))
                    : ownerChannels;

                const beforePreview =
                  latestSnapshot.numericValue !== null
                    ? `${latestSnapshot.currencyCode ? `${latestSnapshot.currencyCode} ` : ""}${latestSnapshot.numericValue}`
                    : latestSnapshot.contentText.slice(0, 120);
                const afterPreview =
                  snapshot.numericValue !== null
                    ? `${snapshot.currencyCode ? `${snapshot.currencyCode} ` : ""}${snapshot.numericValue}`
                    : snapshot.contentText.slice(0, 120);

                for (const channel of targetChannels) {
                  const isInApp = channel.type === "IN_APP";
                  const dedupeKey = sha256Hex(`${firedRuleEvent.id}:${channel.id}`);
                  const insertedOutbox = await tx
                    .insert(notificationOutbox)
                    .values({
                      ownerId: input.ownerId,
                      monitorId: input.monitorId,
                      diffEventId: createdDiffEvent.id,
                      ruleId: rule.id,
                      ruleEventId: firedRuleEvent.id,
                      channelId: channel.id,
                      channelType: channel.type,
                      dedupeKey,
                      state: isInApp ? "SENT" : "PENDING",
                      attemptCount: isInApp ? 1 : 0,
                      nextAttemptAt: input.finishedAt,
                      lastAttemptAt: isInApp ? input.finishedAt : null,
                      sentAt: isInApp ? input.finishedAt : null,
                      payload: {
                        eventId: firedRuleEvent.id,
                        monitorId: monitor.id,
                        monitorName: monitor.name,
                        sourceLabel: monitor.sourceType,
                        observedAt: snapshot.capturedAt.toISOString(),
                        summary: firedRuleEvent.summary,
                        beforeValue: beforePreview,
                        afterValue: afterPreview,
                        deepLinkPath: `/dashboard/monitors/${monitor.id}`,
                      },
                      createdAt: input.finishedAt,
                      updatedAt: input.finishedAt,
                    })
                    .onConflictDoNothing({ target: notificationOutbox.dedupeKey })
                    .returning();

                  if (isInApp && insertedOutbox[0]) {
                    await tx.insert(notificationDeliveries).values({
                      outboxId: insertedOutbox[0].id,
                      ownerId: input.ownerId,
                      attemptNumber: 1,
                      status: "SENT",
                      attemptedAt: input.finishedAt,
                      sentAt: input.finishedAt,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    const nextStatus: MonitorStatus = monitor.status === "PAUSED" ? "PAUSED" : "ACTIVE";
    const jitterMs = Math.max(0, Math.min(60000, input.nextCheckJitterMs ?? 0));
    const nextCheckAt =
      nextStatus === "PAUSED"
        ? null
        : new Date(input.finishedAt.getTime() + monitor.intervalSeconds * 1000 + jitterMs);

    await tx
      .update(monitors)
      .set({
        status: nextStatus,
        lastCheckedAt: input.finishedAt,
        nextCheckAt,
        consecutiveFailures: 0,
        lastErrorCode: null,
        lastSourceRevision: input.capture.sourceRevision ?? monitor.lastSourceRevision,
        updatedAt: input.finishedAt,
      })
      .where(and(eq(monitors.id, input.monitorId), eq(monitors.ownerId, input.ownerId)));

    return {
      duplicate: false,
      run,
      snapshot,
      diffEvent: createdDiffEvent,
      ruleEvents: createdRuleEvents,
      monitorStatus: nextStatus,
    };
  });
}

export async function recordCaptureFailureForOwner(
  db: WatchWeftDb,
  input: CaptureFailureInput,
): Promise<RecordCaptureFailureOutcome | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.monitorId}))`);

    const monitorRows = await tx
      .select()
      .from(monitors)
      .where(and(eq(monitors.id, input.monitorId), eq(monitors.ownerId, input.ownerId)))
      .limit(1);

    const monitor = monitorRows[0];
    if (!monitor) {
      return null;
    }

    const existingRunRows = await tx
      .select()
      .from(monitorRuns)
      .where(
        and(
          eq(monitorRuns.monitorId, input.monitorId),
          eq(monitorRuns.scheduledKey, input.scheduledKey),
        ),
      )
      .limit(1);

    if (existingRunRows[0]) {
      return {
        duplicate: true,
        run: existingRunRows[0],
        monitorStatus: monitor.status,
      };
    }

    const policy = classifyFailureStatus(input);
    const durationMs = Math.max(0, input.finishedAt.getTime() - input.startedAt.getTime());
    const nextFailures = monitor.consecutiveFailures + 1;
    const nextMonitorStatus = policy.nextMonitorStatus(monitor.status, nextFailures);
    const backoffSeconds = computeRetryBackoffSeconds({
      consecutiveFailures: nextFailures,
      retryAfterSeconds: input.retryAfterSeconds,
    });
    const nextCheckAt =
      policy.pauseNextCheck || nextMonitorStatus === "PAUSED" || nextMonitorStatus === "ERROR"
        ? null
        : new Date(input.finishedAt.getTime() + backoffSeconds * 1000);

    const insertedRunRows = await tx
      .insert(monitorRuns)
      .values({
        monitorId: input.monitorId,
        ownerId: input.ownerId,
        scheduledKey: input.scheduledKey,
        status: policy.runStatus,
        adapter: input.adapter,
        startedAt: input.startedAt,
        finishedAt: input.finishedAt,
        durationMs,
        httpStatus: input.httpStatus,
        errorCode: input.errorCode,
        warningCodes: [],
      })
      .returning();

    const run = insertedRunRows[0];
    if (!run) {
      throw new Error("Failed to insert failed monitor run");
    }

    await tx
      .update(monitors)
      .set({
        status: nextMonitorStatus,
        lastCheckedAt: input.finishedAt,
        nextCheckAt,
        consecutiveFailures: nextFailures,
        lastErrorCode: input.errorCode,
        updatedAt: input.finishedAt,
      })
      .where(and(eq(monitors.id, input.monitorId), eq(monitors.ownerId, input.ownerId)));

    return {
      duplicate: false,
      run,
      monitorStatus: nextMonitorStatus,
    };
  });
}

export async function listMonitorHistoryForOwner(
  db: WatchWeftDb,
  params: { monitorId: string; ownerId: string; limit: number },
): Promise<MonitorHistoryResult | null> {
  const monitorRows = await db
    .select({ id: monitors.id })
    .from(monitors)
    .where(and(eq(monitors.id, params.monitorId), eq(monitors.ownerId, params.ownerId)))
    .limit(1);

  if (!monitorRows[0]) {
    return null;
  }

  const [runs, monitorSnapshots, monitorDiffs, monitorRuleEvents] = await Promise.all([
    db
      .select()
      .from(monitorRuns)
      .where(
        and(eq(monitorRuns.monitorId, params.monitorId), eq(monitorRuns.ownerId, params.ownerId)),
      )
      .orderBy(desc(monitorRuns.startedAt), desc(monitorRuns.id))
      .limit(params.limit),
    db
      .select()
      .from(snapshots)
      .where(and(eq(snapshots.monitorId, params.monitorId), eq(snapshots.ownerId, params.ownerId)))
      .orderBy(desc(snapshots.capturedAt), desc(snapshots.id))
      .limit(params.limit),
    db
      .select()
      .from(diffEvents)
      .where(
        and(eq(diffEvents.monitorId, params.monitorId), eq(diffEvents.ownerId, params.ownerId)),
      )
      .orderBy(desc(diffEvents.createdAt), desc(diffEvents.id))
      .limit(params.limit),
    db
      .select()
      .from(ruleEvents)
      .where(
        and(eq(ruleEvents.monitorId, params.monitorId), eq(ruleEvents.ownerId, params.ownerId)),
      )
      .orderBy(desc(ruleEvents.createdAt), desc(ruleEvents.id))
      .limit(params.limit * 5),
  ]);

  return {
    runs,
    snapshots: monitorSnapshots,
    diffEvents: monitorDiffs,
    ruleEvents: monitorRuleEvents,
  };
}

export async function getLatestManualRunTimeForMonitor(
  db: WatchWeftDb,
  params: { monitorId: string; ownerId: string },
): Promise<Date | null> {
  const rows = await db
    .select({ startedAt: monitorRuns.startedAt })
    .from(monitorRuns)
    .where(
      and(
        eq(monitorRuns.monitorId, params.monitorId),
        eq(monitorRuns.ownerId, params.ownerId),
        like(monitorRuns.scheduledKey, "manual:%"),
      ),
    )
    .orderBy(desc(monitorRuns.startedAt))
    .limit(1);

  return rows[0]?.startedAt ?? null;
}

export async function hasMonitorArtifactForOwner(
  db: WatchWeftDb,
  params: { monitorId: string; ownerId: string; assetKey: string },
): Promise<boolean> {
  const snapshotMatch = await db
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(
      and(
        eq(snapshots.monitorId, params.monitorId),
        eq(snapshots.ownerId, params.ownerId),
        eq(snapshots.assetKey, params.assetKey),
      ),
    )
    .limit(1);

  if (snapshotMatch[0]) {
    return true;
  }

  const diffMatch = await db
    .select({ id: diffEvents.id })
    .from(diffEvents)
    .where(
      and(
        eq(diffEvents.monitorId, params.monitorId),
        eq(diffEvents.ownerId, params.ownerId),
        sql`${diffEvents.visualDiffPayload}->>'assetKey' = ${params.assetKey}`,
      ),
    )
    .limit(1);

  return Boolean(diffMatch[0]);
}
