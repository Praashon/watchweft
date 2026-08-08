// SPDX-License-Identifier: Apache-2.0
import type { TextDiffResult } from "@watchweft/core";
import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { monitors } from "./monitors.js";
import { snapshots } from "./snapshots.js";
import { appUsers } from "./users.js";

export const diffEvents = pgTable(
  "diff_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    monitorId: uuid("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    previousSnapshotId: uuid("previous_snapshot_id")
      .notNull()
      .references(() => snapshots.id, { onDelete: "cascade" }),
    currentSnapshotId: uuid("current_snapshot_id")
      .notNull()
      .references(() => snapshots.id, { onDelete: "cascade" }),
    summary: text("summary").notNull(),
    diffPayload: jsonb("diff_payload").$type<TextDiffResult>().notNull(),
    visualDiffPayload: jsonb("visual_diff_payload").$type<{
      diffPercent: number;
      changedPixels: number;
      totalPixels: number;
      assetKey?: string;
    } | null>(),
    eventKey: text("event_key").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("diff_events_event_key_uidx").on(table.eventKey),
    index("diff_events_monitor_created_idx").on(table.monitorId, table.createdAt),
    index("diff_events_owner_created_idx").on(table.ownerId, table.createdAt),
  ],
);

export type DiffEventRow = typeof diffEvents.$inferSelect;
export type NewDiffEventRow = typeof diffEvents.$inferInsert;
