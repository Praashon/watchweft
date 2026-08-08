// SPDX-License-Identifier: Apache-2.0
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const hostPolicies = pgTable(
  "host_policies",
  {
    host: text("host").primaryKey(),
    minSpacingMs: integer("min_spacing_ms").notNull().default(2000),
    maxConcurrent: integer("max_concurrent").notNull().default(2),
    paused: boolean("paused").notNull().default(false),
    pauseReason: text("pause_reason"),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    check("host_policies_spacing_min_chk", sql`${table.minSpacingMs} >= 250`),
    check("host_policies_concurrent_min_chk", sql`${table.maxConcurrent} >= 1`),
  ],
);

export const hostLeases = pgTable(
  "host_leases",
  {
    host: text("host").primaryKey(),
    inFlightCount: integer("in_flight_count").notNull().default(0),
    nextAllowedAt: timestamp("next_allowed_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: "date" }),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    index("host_leases_expires_idx").on(table.leaseExpiresAt),
    check("host_leases_inflight_nonneg_chk", sql`${table.inFlightCount} >= 0`),
  ],
);

export type HostPolicyRow = typeof hostPolicies.$inferSelect;
export type NewHostPolicyRow = typeof hostPolicies.$inferInsert;
export type HostLeaseRow = typeof hostLeases.$inferSelect;
export type NewHostLeaseRow = typeof hostLeases.$inferInsert;
