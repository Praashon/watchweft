// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { CaptureFailureError, createAdapterRegistry } from "@watchweft/adapters";
import type { CaptureContext, NormalizedCapture } from "@watchweft/core";
import {
  acquireHostLease,
  getMonitorByIdForOwner,
  prepareVisualCaptureArtifacts,
  recordCaptureFailureForOwner,
  recordCaptureSuccessForOwner,
  releaseHostLease,
  type MonitorRow,
  type WatchWeftDb,
} from "@watchweft/db";
import type { WorkerEnv } from "./env.js";
import type { Logger } from "./logger.js";
import { MonitorCheckJobSchema, type MonitorCheckJobPayload } from "./queues.js";

export type ExecuteMonitorCheckResult =
  | { status: "completed"; runStatus: string; monitorStatus: string; duplicate: boolean }
  | { status: "failed_recorded"; errorCode: string; monitorStatus: string; duplicate: boolean }
  | { status: "throttled"; reason: "HOST_PAUSED" | "HOST_THROTTLED"; retryAfterMs: number }
  | { status: "skipped_missing" | "skipped_inactive" | "invalid_payload" };

export type AdapterRunner = (
  monitor: MonitorRow,
  context: CaptureContext,
) => Promise<NormalizedCapture>;

export interface MonitorExecutorDeps {
  db: WatchWeftDb;
  env: WorkerEnv;
  logger: Logger;
  rescheduleJob: (payload: MonitorCheckJobPayload, delaySeconds: number) => Promise<void>;
  runAdapter?: AdapterRunner;
}

export function createDefaultAdapterRunner(env: WorkerEnv): AdapterRunner {
  const registry = createAdapterRegistry({
    webStatic: {
      maxResponseBytes: env.MAX_RESPONSE_BYTES,
      maxDurationMs: env.MAX_CAPTURE_DURATION_MS,
    },
    webPlaywright: {
      browserWorkerUrl: env.BROWSER_WORKER_URL,
      captureEgressProxyUrl: env.CAPTURE_EGRESS_PROXY_URL,
      workerSigningSecret: env.WORKER_SIGNING_SECRET,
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

  return async (monitor, context) => {
    const adapter = registry[monitor.sourceType];
    return adapter.capture(context);
  };
}

export async function executeMonitorCheck(
  deps: MonitorExecutorDeps,
  rawPayload: unknown,
): Promise<ExecuteMonitorCheckResult> {
  const parsed = MonitorCheckJobSchema.safeParse(rawPayload);
  if (!parsed.success) {
    deps.logger.warn("Dropped invalid monitor check job payload", {
      issueCount: parsed.error.issues.length,
    });
    return { status: "invalid_payload" };
  }

  const payload = parsed.data;
  const correlationId = payload.correlationId ?? crypto.randomUUID();

  // Read monitor outside any DB transaction so network I/O never holds locks.
  const monitor = await getMonitorByIdForOwner(deps.db, {
    id: payload.monitorId,
    ownerId: payload.ownerId,
  });

  if (!monitor) {
    return { status: "skipped_missing" };
  }

  if (
    payload.trigger === "scheduled" &&
    monitor.status !== "ACTIVE" &&
    monitor.status !== "DEGRADED"
  ) {
    return { status: "skipped_inactive" };
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(monitor.canonicalTarget);
  } catch {
    const now = new Date();
    const recorded = await recordCaptureFailureForOwner(deps.db, {
      monitorId: monitor.id,
      ownerId: monitor.ownerId,
      scheduledKey: payload.scheduledKey,
      adapter: monitor.sourceType,
      startedAt: now,
      finishedAt: now,
      httpStatus: null,
      errorCode: "SSRF_BLOCKED",
      retryable: false,
    });
    return {
      status: "failed_recorded",
      errorCode: "SSRF_BLOCKED",
      monitorStatus: recorded?.monitorStatus ?? monitor.status,
      duplicate: recorded?.duplicate ?? false,
    };
  }

  const host = parsedTarget.hostname.toLowerCase();
  const lease = await acquireHostLease(deps.db, {
    host,
    leaseTtlMs: deps.env.MAX_CAPTURE_DURATION_MS + 15000,
    defaultMinSpacingMs: deps.env.HOST_MIN_SPACING_MS,
    defaultMaxConcurrent: deps.env.HOST_MAX_CONCURRENT,
  });

  if (!lease.acquired) {
    const attemptCount = payload.attemptOffset ?? 0;
    if (attemptCount < 5) {
      const delaySeconds = Math.max(1, Math.ceil(lease.retryAfterMs / 1000));
      await deps.rescheduleJob(
        {
          ...payload,
          attemptOffset: attemptCount + 1,
          correlationId,
        },
        delaySeconds,
      );
    }

    deps.logger.info(
      "Monitor check deferred due to host policy or lease limit",
      {
        monitorId: monitor.id,
        host,
        reason: lease.reason,
        retryAfterMs: lease.retryAfterMs,
      },
      correlationId,
    );

    return {
      status: "throttled",
      reason: lease.reason,
      retryAfterMs: lease.retryAfterMs,
    };
  }

  const runAdapter = deps.runAdapter ?? createDefaultAdapterRunner(deps.env);
  const startedAt = new Date();
  let retryAfterSeconds: number | null = null;

  try {
    const capture = await runAdapter(monitor, {
      monitorId: monitor.id,
      target: parsedTarget,
      config: monitor.adapterConfig,
      previousEtag: monitor.lastSourceRevision,
      signal: AbortSignal.timeout(deps.env.MAX_CAPTURE_DURATION_MS),
    });

    const finishedAt = new Date();
    const httpStatusValue =
      typeof capture.structuredData.httpStatus === "number"
        ? capture.structuredData.httpStatus
        : null;

    const visualArtifacts = await prepareVisualCaptureArtifacts(deps.db, {
      monitorId: monitor.id,
      ownerId: monitor.ownerId,
      visualMaskRegions: monitor.visualMaskRegions,
      structuredData: capture.structuredData,
    });

    const jitterMs = Math.floor(Math.random() * 5000);
    const recorded = await recordCaptureSuccessForOwner(deps.db, {
      monitorId: monitor.id,
      ownerId: monitor.ownerId,
      scheduledKey: payload.scheduledKey,
      adapter: monitor.sourceType,
      startedAt,
      finishedAt,
      httpStatus: httpStatusValue,
      nextCheckJitterMs: jitterMs,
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

    deps.logger.info(
      "Monitor check completed",
      {
        monitorId: monitor.id,
        runStatus: recorded?.run.status ?? "unknown",
        duplicate: recorded?.duplicate ?? false,
      },
      correlationId,
    );

    return {
      status: "completed",
      runStatus: recorded?.run.status ?? "SUCCEEDED_UNCHANGED",
      monitorStatus: recorded?.monitorStatus ?? monitor.status,
      duplicate: recorded?.duplicate ?? false,
    };
  } catch (error: unknown) {
    const finishedAt = new Date();
    const captureError =
      error instanceof CaptureFailureError
        ? error
        : new CaptureFailureError({
            code: "TRANSPORT_ERROR",
            message: "Capture failed unexpectedly",
            retryable: true,
          });

    retryAfterSeconds = captureError.retryAfterSeconds;

    const recordedFailure = await recordCaptureFailureForOwner(deps.db, {
      monitorId: monitor.id,
      ownerId: monitor.ownerId,
      scheduledKey: payload.scheduledKey,
      adapter: monitor.sourceType,
      startedAt,
      finishedAt,
      httpStatus: captureError.httpStatus,
      errorCode: captureError.code,
      retryable: captureError.retryable,
      retryAfterSeconds: captureError.retryAfterSeconds,
    });

    deps.logger.warn(
      "Monitor check failed",
      {
        monitorId: monitor.id,
        errorCode: captureError.code,
        retryable: captureError.retryable,
        httpStatus: captureError.httpStatus,
        monitorStatus: recordedFailure?.monitorStatus ?? monitor.status,
      },
      correlationId,
    );

    return {
      status: "failed_recorded",
      errorCode: captureError.code,
      monitorStatus: recordedFailure?.monitorStatus ?? monitor.status,
      duplicate: recordedFailure?.duplicate ?? false,
    };
  } finally {
    await releaseHostLease(deps.db, {
      host,
      retryAfterSeconds,
    }).catch((releaseError: unknown) => {
      deps.logger.error(
        "Failed to release host lease",
        {
          host,
          errorMessage:
            releaseError instanceof Error ? releaseError.message : "Unknown release error",
        },
        correlationId,
      );
    });
  }
}
