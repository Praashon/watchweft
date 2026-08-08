// SPDX-License-Identifier: Apache-2.0
import { eq } from "drizzle-orm";
import type { WatchWeftDb } from "../client.js";
import type { WebhookProvider } from "../schema/enums.js";
import { webhookInbox } from "../schema/webhook-inbox.js";
import type { DbTransaction } from "./users.js";

export interface IdempotentWebhookInput<T> {
  provider: WebhookProvider;
  providerEventId: string;
  eventType: string;
  payloadHash: string;
  signatureStatus: string;
  handler: (tx: DbTransaction) => Promise<T>;
}

export type IdempotentWebhookOutcome<T> = { duplicate: true } | { duplicate: false; result: T };

export async function processWebhookIdempotently<T>(
  db: WatchWeftDb,
  input: IdempotentWebhookInput<T>,
): Promise<IdempotentWebhookOutcome<T>> {
  return db.transaction(async (tx) => {
    const insertedRows = await tx
      .insert(webhookInbox)
      .values({
        provider: input.provider,
        providerEventId: input.providerEventId,
        eventType: input.eventType,
        payloadHash: input.payloadHash,
        signatureStatus: input.signatureStatus,
        processingStatus: "RECEIVED",
      })
      .onConflictDoNothing({
        target: [webhookInbox.provider, webhookInbox.providerEventId],
      })
      .returning({ id: webhookInbox.id });

    const inboxRow = insertedRows[0];
    if (!inboxRow) {
      return { duplicate: true };
    }

    const result = await input.handler(tx);

    await tx
      .update(webhookInbox)
      .set({
        processingStatus: "PROCESSED",
        processedAt: new Date(),
      })
      .where(eq(webhookInbox.id, inboxRow.id));

    return {
      duplicate: false,
      result,
    };
  });
}
