// SPDX-License-Identifier: Apache-2.0
import type { EncryptedEnvelope } from "@watchweft/security";
import { boolean, index, pgTable, text, timestamp, uuid, jsonb } from "drizzle-orm/pg-core";
import { notificationChannelTypeEnum } from "./enums.js";
import { appUsers } from "./users.js";

export const notificationChannels = pgTable(
  "notification_channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    type: notificationChannelTypeEnum("type").notNull(),
    label: text("label").notNull(),
    encryptedConfig: jsonb("encrypted_config").$type<EncryptedEnvelope | null>(),
    maskedPreview: text("masked_preview").notNull(),
    keyVersion: text("key_version").notNull().default("v1"),
    enabled: boolean("enabled").notNull().default(true),
    verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "date" }),
    lastTestStatus: text("last_test_status"),
    lastTestAt: timestamp("last_test_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [index("notification_channels_owner_type_idx").on(table.ownerId, table.type)],
);

export type NotificationChannelRow = typeof notificationChannels.$inferSelect;
export type NewNotificationChannelRow = typeof notificationChannels.$inferInsert;
