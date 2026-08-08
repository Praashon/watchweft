// SPDX-License-Identifier: Apache-2.0
import {
  createAdapterRegistry,
  extractAppleAppTarget,
  extractFDroidPackageId,
  extractGithubRepoSlug,
  extractGithubUsername,
  extractGooglePlayTarget,
} from "@watchweft/adapters";
import {
  SelectorIdentitySchema,
  SourceTypeSchema,
  type SelectorIdentity,
  type SourceType,
} from "@watchweft/core";
import {
  createMonitorForOwner,
  deleteMonitorForOwner,
  deleteUserAccountData,
  ensureActiveUserProjection,
  exportUserAccountData,
  getDb,
  getMonitorByIdForOwner,
  listMonitorsByOwner,
  MonitorNotFoundError,
  updateMonitorForOwner,
  updateUserTimezone,
  type MonitorRow,
  type MonitorStatus,
} from "@watchweft/db";
import { z } from "zod";
import type { AuthenticatedActor } from "@/lib/auth/types";
import { parseWebEnv } from "@/lib/env";

const MONITOR_STATUS_VALUES = [
  "ACTIVE",
  "PAUSED",
  "DEGRADED",
  "SELECTOR_REVIEW_REQUIRED",
  "ERROR",
] as const;

export const MonitorIdParamSchema = z.string().uuid("Monitor id must be a valid UUID");

export const ListMonitorsQuerySchema = z.object({
  status: z.enum(MONITOR_STATUS_VALUES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function validateAndCanonicalizeHttpUrl(rawUrl: string): {
  targetUrl: string;
  canonicalTarget: string;
} {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) {
    throw new Error("Target URL must be between 1 and 2048 characters");
  }
  if (hasControlCharacters(trimmed)) {
    throw new Error("Target URL contains invalid control characters");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Target URL must be a valid HTTP or HTTPS URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are permitted");
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("URLs containing embedded credentials are not permitted");
  }

  if (!parsed.hostname) {
    throw new Error("Target URL must include a hostname");
  }

  const normalized = new URL(parsed.toString());
  normalized.hash = "";

  return {
    targetUrl: trimmed,
    canonicalTarget: normalized.toString(),
  };
}

const SimpleAdapterConfigSchema = z
  .object({
    cssSelector: z.string().trim().min(1).max(500).optional(),
    selectorIdentity: SelectorIdentitySchema.optional(),
    ignoreSelectors: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    caseInsensitive: z.boolean().optional(),
  })
  .passthrough();

function validateSourceTargetSync(sourceType: SourceType, rawInput: string): void {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlCharacters(trimmed)) {
    throw new Error("Target must be between 1 and 2048 valid characters");
  }
  switch (sourceType) {
    case "WEB_STATIC":
    case "WEB_PLAYWRIGHT":
      validateAndCanonicalizeHttpUrl(trimmed);
      return;
    case "GITHUB_PROFILE":
      if (!extractGithubUsername(trimmed)) {
        throw new Error("Enter a GitHub username or https://github.com/<username> URL");
      }
      return;
    case "GITHUB_REPOSITORY":
      if (!extractGithubRepoSlug(trimmed)) {
        throw new Error("Enter owner/repo or https://github.com/<owner>/<repo> URL");
      }
      return;
    case "APP_APPLE_STORE":
      if (!extractAppleAppTarget(trimmed)) {
        throw new Error("Enter an Apple App Store URL (apps.apple.com/.../id...) or numeric ID");
      }
      return;
    case "APP_FDROID":
      if (!extractFDroidPackageId(trimmed)) {
        throw new Error("Enter a reverse-domain package ID or f-droid.org/packages/... URL");
      }
      return;
    case "APP_GOOGLE_PLAY_EXPERIMENTAL":
      if (!extractGooglePlayTarget(trimmed)) {
        throw new Error("Enter a Google Play details URL or Android package ID");
      }
      return;
  }
}

export function buildCreateMonitorSchema(minIntervalSeconds: number) {
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, "Monitor name is required")
        .max(120, "Monitor name must be 120 characters or fewer"),
      sourceType: SourceTypeSchema.default("WEB_STATIC"),
      targetUrl: z
        .string()
        .trim()
        .min(1, "Target address is required")
        .max(2048, "Target address must be 2048 characters or fewer"),
      intervalSeconds: z.coerce
        .number()
        .int("Check interval must be a whole number of seconds")
        .min(minIntervalSeconds, `Check interval must be at least ${minIntervalSeconds} seconds`)
        .max(86400, "Check interval cannot exceed 86400 seconds (24 hours)")
        .default(minIntervalSeconds),
      status: z.enum(["ACTIVE", "PAUSED"]).default("ACTIVE"),
      selectorIdentity: SelectorIdentitySchema.nullable().optional(),
      adapterConfig: SimpleAdapterConfigSchema.optional(),
    })
    .superRefine((data, ctx) => {
      try {
        validateSourceTargetSync(data.sourceType, data.targetUrl);
      } catch (error: unknown) {
        ctx.addIssue({
          code: "custom",
          path: ["targetUrl"],
          message: error instanceof Error ? error.message : "Invalid monitor target",
        });
      }
    });
}

export function buildUpdateMonitorSchema(minIntervalSeconds: number) {
  return z
    .object({
      name: z
        .string()
        .trim()
        .min(1, "Monitor name is required")
        .max(120, "Monitor name must be 120 characters or fewer")
        .optional(),
      status: z.enum(["ACTIVE", "PAUSED"]).optional(),
      intervalSeconds: z.coerce
        .number()
        .int("Check interval must be a whole number of seconds")
        .min(minIntervalSeconds, `Check interval must be at least ${minIntervalSeconds} seconds`)
        .max(86400, "Check interval cannot exceed 86400 seconds (24 hours)")
        .optional(),
      selectorIdentity: SelectorIdentitySchema.nullable().optional(),
      adapterConfig: SimpleAdapterConfigSchema.optional(),
    })
    .refine(
      (value) =>
        value.name !== undefined ||
        value.status !== undefined ||
        value.intervalSeconds !== undefined ||
        value.selectorIdentity !== undefined ||
        value.adapterConfig !== undefined,
      {
        message: "At least one updatable field is required",
      },
    );
}

export interface SerializedMonitor {
  id: string;
  name: string;
  sourceType: MonitorRow["sourceType"];
  targetUrl: string;
  canonicalTarget: string;
  adapterConfig: Record<string, unknown>;
  selectorIdentity: SelectorIdentity | null;
  status: MonitorStatus;
  intervalSeconds: number;
  nextCheckAt: string | null;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export function serializeMonitor(row: MonitorRow): SerializedMonitor {
  const parsedSelector = row.selectorIdentity
    ? SelectorIdentitySchema.safeParse(row.selectorIdentity)
    : null;
  return {
    id: row.id,
    name: row.name,
    sourceType: row.sourceType,
    targetUrl: row.targetUrl,
    canonicalTarget: row.canonicalTarget,
    adapterConfig: row.adapterConfig,
    selectorIdentity: parsedSelector?.success ? parsedSelector.data : null,
    status: row.status,
    intervalSeconds: row.intervalSeconds,
    nextCheckAt: row.nextCheckAt ? row.nextCheckAt.toISOString() : null,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    consecutiveFailures: row.consecutiveFailures,
    lastErrorCode: row.lastErrorCode,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listUserMonitors(actor: AuthenticatedActor, rawQuery: unknown) {
  const query = ListMonitorsQuerySchema.parse(rawQuery);
  const env = parseWebEnv();
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const result = await listMonitorsByOwner(db, {
    ownerId: actor.userId,
    status: query.status,
    limit: query.limit,
    offset: query.offset,
  });

  return {
    items: result.items.map(serializeMonitor),
    total: result.total,
    limit: query.limit,
    offset: query.offset,
    summary: result.summary,
    limits: {
      maxActiveMonitors: env.MAX_ACTIVE_MONITORS_PER_USER,
      minIntervalSeconds: env.MIN_MONITOR_INTERVAL_SECONDS,
    },
  };
}

export async function getUserMonitor(actor: AuthenticatedActor, rawMonitorId: string) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const monitor = await getMonitorByIdForOwner(db, {
    id: monitorId,
    ownerId: actor.userId,
  });

  if (!monitor) {
    throw new MonitorNotFoundError(monitorId);
  }

  return serializeMonitor(monitor);
}

export async function createUserMonitor(actor: AuthenticatedActor, rawBody: unknown) {
  const env = parseWebEnv();
  const schema = buildCreateMonitorSchema(env.MIN_MONITOR_INTERVAL_SECONDS);
  const input = schema.parse(rawBody);
  const registry = createAdapterRegistry();
  const adapter = registry[input.sourceType];
  const validatedConfig = adapter.validateConfig(input.adapterConfig ?? {});
  const canonicalUrl = await adapter.validateTarget(input.targetUrl);
  const targetUrl = input.targetUrl.trim();
  const canonicalTarget = canonicalUrl.toString();
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const mergedAdapterConfig: Record<string, unknown> = {
    ...(typeof validatedConfig === "object" && validatedConfig !== null ? validatedConfig : {}),
  };
  if (input.selectorIdentity) {
    mergedAdapterConfig.selectorIdentity = input.selectorIdentity;
  } else if (input.selectorIdentity === null) {
    delete mergedAdapterConfig.selectorIdentity;
    delete mergedAdapterConfig.cssSelector;
  }

  const created = await createMonitorForOwner(db, {
    ownerId: actor.userId,
    name: input.name,
    sourceType: input.sourceType,
    targetUrl,
    canonicalTarget,
    adapterConfig: mergedAdapterConfig,
    selectorIdentity: input.selectorIdentity ?? null,
    intervalSeconds: input.intervalSeconds,
    status: input.status,
    maxActiveMonitors: env.MAX_ACTIVE_MONITORS_PER_USER,
  });

  return serializeMonitor(created);
}

export async function updateUserMonitor(
  actor: AuthenticatedActor,
  rawMonitorId: string,
  rawBody: unknown,
) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const env = parseWebEnv();
  const schema = buildUpdateMonitorSchema(env.MIN_MONITOR_INTERVAL_SECONDS);
  const patch = schema.parse(rawBody);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  let nextAdapterConfig = patch.adapterConfig ? { ...patch.adapterConfig } : undefined;
  if (patch.selectorIdentity !== undefined) {
    const existing = await getMonitorByIdForOwner(db, {
      id: monitorId,
      ownerId: actor.userId,
    });
    if (!existing) {
      throw new MonitorNotFoundError(monitorId);
    }
    const baseConfig = { ...(nextAdapterConfig ?? existing.adapterConfig) };
    if (patch.selectorIdentity === null) {
      delete baseConfig.selectorIdentity;
      delete baseConfig.cssSelector;
    } else {
      baseConfig.selectorIdentity = patch.selectorIdentity;
    }
    nextAdapterConfig = baseConfig;
  }

  const updated = await updateMonitorForOwner(db, {
    id: monitorId,
    ownerId: actor.userId,
    patch: {
      name: patch.name,
      status: patch.status,
      intervalSeconds: patch.intervalSeconds,
      selectorIdentity: patch.selectorIdentity,
      adapterConfig: nextAdapterConfig,
    },
    maxActiveMonitors: env.MAX_ACTIVE_MONITORS_PER_USER,
  });

  if (!updated) {
    throw new MonitorNotFoundError(monitorId);
  }

  return serializeMonitor(updated);
}

export async function deleteUserMonitor(actor: AuthenticatedActor, rawMonitorId: string) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const deleted = await deleteMonitorForOwner(db, {
    id: monitorId,
    ownerId: actor.userId,
  });

  if (!deleted) {
    throw new MonitorNotFoundError(monitorId);
  }

  return deleted;
}

export async function getUserAccountProfile(actor: AuthenticatedActor) {
  const db = getDb();
  const user = await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    timezone: user.timezone,
    createdAt: user.createdAt.toISOString(),
  };
}

const UpdateTimezoneSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1, "Timezone is required")
    .max(100)
    .refine(
      (tz) => {
        try {
          new Intl.DateTimeFormat("en-US", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      },
      { message: "Enter a valid IANA timezone identifier such as UTC or America/New_York" },
    ),
});

export async function updateUserAccountTimezone(actor: AuthenticatedActor, rawBody: unknown) {
  const parsed = UpdateTimezoneSchema.parse(rawBody);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const updated = await updateUserTimezone(db, {
    userId: actor.userId,
    timezone: parsed.timezone,
  });

  return {
    id: updated.id,
    email: updated.email,
    displayName: updated.displayName,
    timezone: updated.timezone,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function exportUserAccount(actor: AuthenticatedActor) {
  const db = getDb();
  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });
  return exportUserAccountData(db, actor.userId);
}

export async function deleteUserAccount(actor: AuthenticatedActor) {
  const db = getDb();
  return deleteUserAccountData(db, actor.userId, "user_requested");
}
