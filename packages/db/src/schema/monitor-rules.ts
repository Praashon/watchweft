// SPDX-License-Identifier: Apache-2.0
import type { RuleState } from "@watchweft/core";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { ruleTypeEnum } from "./enums.js";
import { monitors } from "./monitors.js";
import { appUsers } from "./users.js";

export const monitorRules = pgTable(
  "monitor_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    monitorId: uuid("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    ruleType: ruleTypeEnum("rule_type").notNull(),
    config: jsonb("config")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    enabled: boolean("enabled").notNull().default(true),
    channelIds: jsonb("channel_ids")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    state: jsonb("state")
      .$type<RuleState>()
      .notNull()
      .default(sql`'{"armed":true,"lastMatched":false}'::jsonb`),
    cooldownSeconds: integer("cooldown_seconds").notNull().default(0),
    cooldownUntil: timestamp("cooldown_until", { withTimezone: true, mode: "date" }),
    lastTransitionKey: text("last_transition_key"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    index("monitor_rules_monitor_enabled_idx").on(table.monitorId, table.enabled),
    index("monitor_rules_owner_created_idx").on(table.ownerId, table.createdAt),
    check("monitor_rules_cooldown_nonneg_chk", sql`${table.cooldownSeconds} >= 0`),
  ],
);

export type MonitorRuleRow = typeof monitorRules.$inferSelect;
export type NewMonitorRuleRow = typeof monitorRules.$inferInsert;
