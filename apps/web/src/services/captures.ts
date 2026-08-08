// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { CaptureFailureError, createAdapterRegistry } from "@watchweft/adapters";
import type { TextDiffResult } from "@watchweft/core";
import {
  ensureActiveUserProjection,
  getDb,
  getLatestManualRunTimeForMonitor,
  getMonitorByIdForOwner,
  listMonitorHistoryForOwner,
  MonitorNotFoundError,
  prepareVisualCaptureArtifacts,
  recordCaptureFailureForOwner,
  recordCaptureSuccessForOwner,
  type DiffEventRow,
  type MonitorRunRow,
  type RuleEventRow,
  type SnapshotRow,
} from "@watchweft/db";
import { z } from "zod";
import type { AuthenticatedActor } from "@/lib/auth/types";
import { parseWebEnv } from "@/lib/env";
import { RateLimitExceededError } from "@/lib/http";
import { MonitorIdParamSchema } from "./monitors";

const MANUAL_CHECK_COOLDOWN_MS = 10_000;

export const MonitorHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export interface SerializedMonitorRun {
  id: string;
  monitorId: string;
  scheduledKey: string;
  status: MonitorRunRow["status"];
  adapter: MonitorRunRow["adapter"];
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  httpStatus: number | null;
  errorCode: string | null;
  warningCodes: string[];
}

export interface SerializedSnapshot {
  id: string;
  monitorId: string;
  runId: string;
  capturedAt: string;
  contentText: string;
  structuredData: Record<string, unknown>;
  numericValue: string | null;
  currencyCode: string | null;
  contentHash: string;
  sourceRevision: string | null;
  assetKey: string | null;
  visualDiffScore: string | null;
  isBaseline: boolean;
}

export interface SerializedDiffEvent {
  id: string;
  monitorId: string;
  previousSnapshotId: string;
  currentSnapshotId: string;
  summary: string;
  diffPayload: TextDiffResult;
  visualDiffPayload: {
    diffPercent: number;
    changedPixels: number;
    totalPixels: number;
    assetKey?: string;
  } | null;
  eventKey: string;
  observedAt: string;
  createdAt: string;
}

export interface SerializedRuleEvent {
  id: string;
  ruleId: string;
  monitorId: string;
  diffEventId: string;
  outcome: RuleEventRow["outcome"];
  transitionKey: string;
  summary: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export function serializeMonitorRun(row: MonitorRunRow): SerializedMonitorRun {
  return {
    id: row.id,
    monitorId: row.monitorId,
    scheduledKey: row.scheduledKey,
    status: row.status,
    adapter: row.adapter,
    startedAt: row.startedAt.toISOString(),
    finishedAt: row.finishedAt.toISOString(),
    durationMs: row.durationMs,
    httpStatus: row.httpStatus,
    errorCode: row.errorCode,
    warningCodes: row.warningCodes,
  };
}

export function serializeSnapshot(row: SnapshotRow): SerializedSnapshot {
  return {
    id: row.id,
    monitorId: row.monitorId,
    runId: row.runId,
    capturedAt: row.capturedAt.toISOString(),
    contentText: row.contentText,
    structuredData: row.structuredData,
    numericValue: row.numericValue,
    currencyCode: row.currencyCode,
    contentHash: row.contentHash,
    sourceRevision: row.sourceRevision,
    assetKey: row.assetKey,
    visualDiffScore: row.visualDiffScore,
    isBaseline: row.isBaseline,
  };
}

export function serializeDiffEvent(row: DiffEventRow): SerializedDiffEvent {
  return {
    id: row.id,
    monitorId: row.monitorId,
    previousSnapshotId: row.previousSnapshotId,
    currentSnapshotId: row.currentSnapshotId,
    summary: row.summary,
    diffPayload: row.diffPayload,
    visualDiffPayload: row.visualDiffPayload,
    eventKey: row.eventKey,
    observedAt: row.observedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export function serializeRuleEvent(row: RuleEventRow): SerializedRuleEvent {
  return {
    id: row.id,
    ruleId: row.ruleId,
    monitorId: row.monitorId,
    diffEventId: row.diffEventId,
    outcome: row.outcome,
    transitionKey: row.transitionKey,
    summary: row.summary,
    details: row.details,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function runManualMonitorCheck(actor: AuthenticatedActor, rawMonitorId: string) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const env = parseWebEnv();
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  // Read monitor before network I/O so no DB transaction stays open during capture.
  const monitor = await getMonitorByIdForOwner(db, {
    id: monitorId,
    ownerId: actor.userId,
  });

  if (!monitor) {
    throw new MonitorNotFoundError(monitorId);
  }

  const lastManualRunAt = await getLatestManualRunTimeForMonitor(db, {
    monitorId: monitor.id,
    ownerId: actor.userId,
  });
  if (lastManualRunAt) {
    const elapsedMs = Date.now() - lastManualRunAt.getTime();
    if (elapsedMs < MANUAL_CHECK_COOLDOWN_MS) {
      const waitSeconds = Math.max(1, Math.ceil((MANUAL_CHECK_COOLDOWN_MS - elapsedMs) / 1000));
      throw new RateLimitExceededError(
        `Please wait ${waitSeconds} seconds before checking this monitor again.`,
        waitSeconds,
      );
    }
  }

  const registry = createAdapterRegistry({
    webStatic: {
      maxResponseBytes: env.MAX_RESPONSE_BYTES,
      maxDurationMs: env.MAX_CAPTURE_DURATION_MS,
    },
    webPlaywright: {
      browserWorkerUrl: process.env.BROWSER_WORKER_URL,
      captureEgressProxyUrl: process.env.CAPTURE_EGRESS_PROXY_URL,
      workerSigningSecret: process.env.WORKER_SIGNING_SECRET,
      maxDurationMs: env.MAX_CAPTURE_DURATION_MS,
    },
    github: {
      maxResponseBytes: env.MAX_RESPONSE_BYTES,
      maxDurationMs: env.MAX_CAPTURE_DURATION_MS,
    },
    appStores: {
      maxResponseBytes: env.MAX_RESPONSE_BYTES,
      maxDurationMs: env.MAX_CAPTURE_DURATION_MS,
    },
  });

  const adapter = registry[monitor.sourceType];
  const scheduledKey = `manual:${crypto.randomUUID()}`;
  const startedAt = new Date();

  try {
    const capture = await adapter.capture({
      monitorId: monitor.id,
      target: new URL(monitor.canonicalTarget),
      config: monitor.adapterConfig,
      previousEtag: monitor.lastSourceRevision,
      signal: AbortSignal.timeout(env.MAX_CAPTURE_DURATION_MS),
    });

    const finishedAt = new Date();
    const httpStatusValue =
      typeof capture.structuredData.httpStatus === "number"
        ? capture.structuredData.httpStatus
        : null;

    const visualArtifacts = await prepareVisualCaptureArtifacts(db, {
      monitorId: monitor.id,
      ownerId: actor.userId,
      visualMaskRegions: monitor.visualMaskRegions,
      structuredData: capture.structuredData,
    });

    const recorded = await recordCaptureSuccessForOwner(db, {
      monitorId: monitor.id,
      ownerId: actor.userId,
      scheduledKey,
      adapter: monitor.sourceType,
      startedAt,
      finishedAt,
      httpStatus: httpStatusValue,
      capture: {
        capturedAt: new Date(capture.capturedAt),
        contentText: capture.contentText,
        structuredData: visualArtifacts.sanitizedStructuredData,
        numericValue: capture.numericObservation?.value ?? null,
        currencyCode: capture.numericObservation?.currencyCode ?? null,
        contentHash: capture.contentHash,
        sourceRevision: capture.sourceRevision ?? null,
        notModified: capture.notModified,
        assetKey: visualArtifacts.assetKey,
        visualDiffScore: visualArtifacts.visualDiffScore,
        visualDiffPayload: visualArtifacts.visualDiffPayload,
        warnings: capture.warnings,
      },
    });

    if (!recorded) {
      throw new MonitorNotFoundError(monitorId);
    }

    return {
      ok: true as const,
      monitorStatus: recorded.monitorStatus,
      run: serializeMonitorRun(recorded.run),
      snapshot: recorded.snapshot ? serializeSnapshot(recorded.snapshot) : null,
      diffEvent: recorded.diffEvent ? serializeDiffEvent(recorded.diffEvent) : null,
      ruleEvents: recorded.ruleEvents.map(serializeRuleEvent),
    };
  } catch (error: unknown) {
    if (error instanceof MonitorNotFoundError) {
      throw error;
    }

    const finishedAt = new Date();
    const captureError =
      error instanceof CaptureFailureError
        ? error
        : new CaptureFailureError({
            code: "TRANSPORT_ERROR",
            message: "Capture failed unexpectedly",
            retryable: true,
          });

    const recordedFailure = await recordCaptureFailureForOwner(db, {
      monitorId: monitor.id,
      ownerId: actor.userId,
      scheduledKey,
      adapter: monitor.sourceType,
      startedAt,
      finishedAt,
      httpStatus: captureError.httpStatus,
      errorCode: captureError.code,
      retryable: captureError.retryable,
    });

    if (!recordedFailure) {
      throw new MonitorNotFoundError(monitorId);
    }

    return {
      ok: false as const,
      monitorStatus: recordedFailure.monitorStatus,
      run: serializeMonitorRun(recordedFailure.run),
      snapshot: null,
      diffEvent: null,
      ruleEvents: [],
      errorCode: captureError.code,
      errorMessage: captureError.message,
      retryable: captureError.retryable,
    };
  }
}

export async function getMonitorHistory(
  actor: AuthenticatedActor,
  rawMonitorId: string,
  rawQuery: unknown,
) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const query = MonitorHistoryQuerySchema.parse(rawQuery);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const history = await listMonitorHistoryForOwner(db, {
    monitorId,
    ownerId: actor.userId,
    limit: query.limit,
  });

  if (!history) {
    throw new MonitorNotFoundError(monitorId);
  }

  return {
    runs: history.runs.map(serializeMonitorRun),
    snapshots: history.snapshots.map(serializeSnapshot),
    diffEvents: history.diffEvents.map(serializeDiffEvent),
    ruleEvents: history.ruleEvents.map(serializeRuleEvent),
  };
}
