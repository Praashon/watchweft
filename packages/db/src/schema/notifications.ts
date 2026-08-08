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
import { diffEvents } from "./diff-events.js";
import { notificationChannelTypeEnum, notificationDeliveryStateEnum } from "./enums.js";
import { monitorRules } from "./monitor-rules.js";
import { monitors } from "./monitors.js";
import { notificationChannels } from "./notification-channels.js";
import { ruleEvents } from "./rule-events.js";
import { appUsers } from "./users.js";

export interface NotificationOutboxPayload {
  eventId: string;
  monitorId: string;
  monitorName: string;
  sourceLabel: string;
  observedAt: string;
  summary: string;
  beforeValue?: string | null;
  afterValue?: string | null;
  deepLinkPath: string;
}

export const notificationOutbox = pgTable(
  "notification_outbox",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    monitorId: uuid("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    diffEventId: uuid("diff_event_id")
      .notNull()
      .references(() => diffEvents.id, { onDelete: "cascade" }),
    ruleId: uuid("rule_id")
      .notNull()
      .references(() => monitorRules.id, { onDelete: "cascade" }),
    ruleEventId: uuid("rule_event_id")
      .notNull()
      .references(() => ruleEvents.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => notificationChannels.id, { onDelete: "cascade" }),
    channelType: notificationChannelTypeEnum("channel_type").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    state: notificationDeliveryStateEnum("state").notNull().default("PENDING"),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true, mode: "date" }),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
    readAt: timestamp("read_at", { withTimezone: true, mode: "date" }),
    providerMessageId: text("provider_message_id"),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    payload: jsonb("payload").$type<NotificationOutboxPayload>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("notification_outbox_dedupe_uidx").on(table.dedupeKey),
    index("notification_outbox_state_next_idx").on(table.state, table.nextAttemptAt),
    index("notification_outbox_owner_created_idx").on(table.ownerId, table.createdAt),
    check("notification_outbox_attempts_nonneg_chk", sql`${table.attemptCount} >= 0`),
  ],
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    outboxId: uuid("outbox_id")
      .notNull()
      .references(() => notificationOutbox.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    status: notificationDeliveryStateEnum("status").notNull(),
    providerMessageId: text("provider_message_id"),
    httpStatus: integer("http_status"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    index("notification_deliveries_outbox_attempt_idx").on(table.outboxId, table.attemptNumber),
    index("notification_deliveries_owner_attempted_idx").on(table.ownerId, table.attemptedAt),
    check("notification_deliveries_attempt_pos_chk", sql`${table.attemptNumber} >= 1`),
  ],
);

export type NotificationOutboxRow = typeof notificationOutbox.$inferSelect;
export type NewNotificationOutboxRow = typeof notificationOutbox.$inferInsert;
export type NotificationDeliveryRow = typeof notificationDeliveries.$inferSelect;
export type NewNotificationDeliveryRow = typeof notificationDeliveries.$inferInsert;
