// SPDX-License-Identifier: Apache-2.0
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { runStatusEnum, sourceTypeEnum } from "./enums.js";
import { monitors } from "./monitors.js";
import { appUsers } from "./users.js";

export const monitorRuns = pgTable(
  "monitor_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    monitorId: uuid("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    scheduledKey: text("scheduled_key").notNull(),
    status: runStatusEnum("status").notNull(),
    adapter: sourceTypeEnum("adapter").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }).notNull(),
    durationMs: integer("duration_ms").notNull(),
    httpStatus: integer("http_status"),
    errorCode: text("error_code"),
    warningCodes: jsonb("warning_codes")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("monitor_runs_monitor_scheduled_uidx").on(table.monitorId, table.scheduledKey),
    index("monitor_runs_monitor_started_idx").on(table.monitorId, table.startedAt),
    index("monitor_runs_owner_started_idx").on(table.ownerId, table.startedAt),
    check("monitor_runs_duration_nonneg_chk", sql`${table.durationMs} >= 0`),
  ],
);

export type MonitorRunRow = typeof monitorRuns.$inferSelect;
export type NewMonitorRunRow = typeof monitorRuns.$inferInsert;
