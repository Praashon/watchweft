// SPDX-License-Identifier: Apache-2.0
import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { diffEvents } from "./diff-events.js";
import { ruleEventOutcomeEnum } from "./enums.js";
import { monitorRules } from "./monitor-rules.js";
import { monitors } from "./monitors.js";
import { appUsers } from "./users.js";

export const ruleEvents = pgTable(
  "rule_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ruleId: uuid("rule_id")
      .notNull()
      .references(() => monitorRules.id, { onDelete: "cascade" }),
    monitorId: uuid("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    diffEventId: uuid("diff_event_id")
      .notNull()
      .references(() => diffEvents.id, { onDelete: "cascade" }),
    outcome: ruleEventOutcomeEnum("outcome").notNull(),
    transitionKey: text("transition_key").notNull(),
    summary: text("summary").notNull(),
    details: jsonb("details")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("rule_events_rule_transition_uidx").on(table.ruleId, table.transitionKey),
    index("rule_events_monitor_created_idx").on(table.monitorId, table.createdAt),
    index("rule_events_owner_created_idx").on(table.ownerId, table.createdAt),
  ],
);

export type RuleEventRow = typeof ruleEvents.$inferSelect;
export type NewRuleEventRow = typeof ruleEvents.$inferInsert;
