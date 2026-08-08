// SPDX-License-Identifier: Apache-2.0
import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { webhookProcessingStatusEnum, webhookProviderEnum } from "./enums.js";

export const webhookInbox = pgTable(
  "webhook_inbox",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: webhookProviderEnum("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadHash: text("payload_hash").notNull(),
    signatureStatus: text("signature_status").notNull(),
    processingStatus: webhookProcessingStatusEnum("processing_status")
      .notNull()
      .default("RECEIVED"),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    uniqueIndex("webhook_inbox_provider_event_uidx").on(table.provider, table.providerEventId),
  ],
);

export type WebhookInboxRow = typeof webhookInbox.$inferSelect;
export type NewWebhookInboxRow = typeof webhookInbox.$inferInsert;
