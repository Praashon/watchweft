// SPDX-License-Identifier: Apache-2.0
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { monitorStatusEnum, sourceTypeEnum } from "./enums.js";
import { appUsers } from "./users.js";

export const monitors = pgTable(
  "monitors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sourceType: sourceTypeEnum("source_type").notNull().default("WEB_STATIC"),
    targetUrl: text("target_url").notNull(),
    canonicalTarget: text("canonical_target").notNull(),
    adapterConfig: jsonb("adapter_config")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    selectorIdentity: jsonb("selector_identity").$type<Record<string, unknown> | null>(),
    visualMaskRegions: jsonb("visual_mask_regions")
      .$type<Array<{ x: number; y: number; width: number; height: number }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: monitorStatusEnum("status").notNull().default("ACTIVE"),
    intervalSeconds: integer("interval_seconds").notNull().default(1800),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true, mode: "date" }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true, mode: "date" }),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    lastErrorCode: text("last_error_code"),
    lastSourceRevision: text("last_source_revision"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    index("monitors_owner_status_idx").on(table.ownerId, table.status),
    index("monitors_owner_created_idx").on(table.ownerId, table.createdAt),
    index("monitors_due_active_idx")
      .on(table.nextCheckAt)
      .where(sql`${table.status} IN ('ACTIVE', 'DEGRADED')`),
    check("monitors_interval_min_chk", sql`${table.intervalSeconds} >= 60`),
    check("monitors_failures_nonneg_chk", sql`${table.consecutiveFailures} >= 0`),
  ],
);

export type MonitorRow = typeof monitors.$inferSelect;
export type NewMonitorRow = typeof monitors.$inferInsert;
