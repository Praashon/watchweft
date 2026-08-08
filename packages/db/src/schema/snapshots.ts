// SPDX-License-Identifier: Apache-2.0
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { monitorRuns } from "./monitor-runs.js";
import { monitors } from "./monitors.js";
import { appUsers } from "./users.js";

/**
 * Immutable point-in-time capture snapshots. Application repositories never
 * mutate snapshots after creation; cascade deletion applies only when a parent
 * monitor or user account is deleted.
 */
export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    monitorId: uuid("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => monitorRuns.id, { onDelete: "cascade" }),
    capturedAt: timestamp("captured_at", { withTimezone: true, mode: "date" }).notNull(),
    contentText: text("content_text").notNull(),
    structuredData: jsonb("structured_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    numericValue: numeric("numeric_value", { precision: 20, scale: 6 }),
    currencyCode: text("currency_code"),
    contentHash: text("content_hash").notNull(),
    sourceRevision: text("source_revision"),
    assetKey: text("asset_key"),
    visualDiffScore: text("visual_diff_score"),
    isBaseline: boolean("is_baseline").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("snapshots_run_uidx").on(table.runId),
    index("snapshots_monitor_captured_idx").on(table.monitorId, table.capturedAt),
    index("snapshots_owner_captured_idx").on(table.ownerId, table.capturedAt),
  ],
);

export type SnapshotRow = typeof snapshots.$inferSelect;
export type NewSnapshotRow = typeof snapshots.$inferInsert;
