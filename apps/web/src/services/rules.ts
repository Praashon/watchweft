// SPDX-License-Identifier: Apache-2.0
import { RuleTypeSchema, validateRuleConfig, type RuleState, type RuleType } from "@watchweft/core";
import {
  createRuleForMonitorOwner,
  deleteRuleForOwner,
  ensureActiveUserProjection,
  getDb,
  listRulesForMonitorOwner,
  MonitorNotFoundError,
  RuleNotFoundError,
  updateRuleForOwner,
  type MonitorRuleRow,
} from "@watchweft/db";
import { z } from "zod";
import type { AuthenticatedActor } from "@/lib/auth/types";
import { MonitorIdParamSchema } from "./monitors";

export const RuleIdParamSchema = z.string().uuid("Rule id must be a valid UUID");

export const CreateRuleRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Rule name is required")
    .max(120, "Rule name must be 120 characters or fewer"),
  ruleType: RuleTypeSchema,
  config: z.unknown().default({}),
  enabled: z.boolean().default(true),
  channelIds: z.array(z.string().uuid("Channel id must be a valid UUID")).max(25).default([]),
  cooldownSeconds: z.coerce
    .number()
    .int("Cooldown must be a whole number of seconds")
    .min(0, "Cooldown cannot be negative")
    .max(604800, "Cooldown cannot exceed 7 days (604800 seconds)")
    .default(0),
});

export const UpdateRuleRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Rule name is required")
      .max(120, "Rule name must be 120 characters or fewer")
      .optional(),
    enabled: z.boolean().optional(),
    channelIds: z.array(z.string().uuid("Channel id must be a valid UUID")).max(25).optional(),
    cooldownSeconds: z.coerce
      .number()
      .int("Cooldown must be a whole number of seconds")
      .min(0, "Cooldown cannot be negative")
      .max(604800, "Cooldown cannot exceed 7 days (604800 seconds)")
      .optional(),
    ruleType: RuleTypeSchema.optional(),
    config: z.unknown().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.enabled !== undefined ||
      value.channelIds !== undefined ||
      value.cooldownSeconds !== undefined ||
      value.config !== undefined,
    {
      message: "At least one updatable field is required",
    },
  );

export interface SerializedMonitorRule {
  id: string;
  monitorId: string;
  name: string;
  ruleType: RuleType;
  config: Record<string, unknown>;
  enabled: boolean;
  channelIds: string[];
  state: RuleState;
  cooldownSeconds: number;
  cooldownUntil: string | null;
  lastTransitionKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export function serializeMonitorRule(row: MonitorRuleRow): SerializedMonitorRule {
  return {
    id: row.id,
    monitorId: row.monitorId,
    name: row.name,
    ruleType: row.ruleType,
    config: row.config,
    enabled: row.enabled,
    channelIds: row.channelIds,
    state: row.state,
    cooldownSeconds: row.cooldownSeconds,
    cooldownUntil: row.cooldownUntil ? row.cooldownUntil.toISOString() : null,
    lastTransitionKey: row.lastTransitionKey,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listMonitorRules(actor: AuthenticatedActor, rawMonitorId: string) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const rows = await listRulesForMonitorOwner(db, {
    monitorId,
    ownerId: actor.userId,
  });

  if (rows === null) {
    throw new MonitorNotFoundError(monitorId);
  }

  return rows.map(serializeMonitorRule);
}

export async function createMonitorRule(
  actor: AuthenticatedActor,
  rawMonitorId: string,
  rawBody: unknown,
) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const input = CreateRuleRequestSchema.parse(rawBody);
  const validatedConfig = validateRuleConfig(input.ruleType, input.config);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const created = await createRuleForMonitorOwner(db, {
    monitorId,
    ownerId: actor.userId,
    name: input.name,
    ruleType: input.ruleType,
    config: validatedConfig,
    enabled: input.enabled,
    channelIds: input.channelIds,
    cooldownSeconds: input.cooldownSeconds,
  });

  if (!created) {
    throw new MonitorNotFoundError(monitorId);
  }

  return serializeMonitorRule(created);
}

export async function updateMonitorRule(
  actor: AuthenticatedActor,
  rawMonitorId: string,
  rawRuleId: string,
  rawBody: unknown,
) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const ruleId = RuleIdParamSchema.parse(rawRuleId);
  const input = UpdateRuleRequestSchema.parse(rawBody);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  let validatedConfig: Record<string, unknown> | undefined;
  if (input.config !== undefined) {
    const existingList = await listRulesForMonitorOwner(db, {
      monitorId,
      ownerId: actor.userId,
    });
    if (existingList === null) {
      throw new MonitorNotFoundError(monitorId);
    }
    const targetRule = existingList.find((r) => r.id === ruleId);
    if (!targetRule) {
      throw new RuleNotFoundError(ruleId);
    }
    validatedConfig = validateRuleConfig(targetRule.ruleType, input.config);
  }

  const updated = await updateRuleForOwner(db, {
    ruleId,
    monitorId,
    ownerId: actor.userId,
    patch: {
      name: input.name,
      enabled: input.enabled,
      channelIds: input.channelIds,
      cooldownSeconds: input.cooldownSeconds,
      config: validatedConfig,
    },
  });

  if (!updated) {
    throw new RuleNotFoundError(ruleId);
  }

  return serializeMonitorRule(updated);
}

export async function deleteMonitorRule(
  actor: AuthenticatedActor,
  rawMonitorId: string,
  rawRuleId: string,
) {
  const monitorId = MonitorIdParamSchema.parse(rawMonitorId);
  const ruleId = RuleIdParamSchema.parse(rawRuleId);
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: actor.userId,
    email: actor.email,
    displayName: actor.displayName,
  });

  const deleted = await deleteRuleForOwner(db, {
    ruleId,
    monitorId,
    ownerId: actor.userId,
  });

  if (!deleted) {
    throw new RuleNotFoundError(ruleId);
  }

  return deleted;
}
