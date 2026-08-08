// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { verifyWebhook, type WebhookEvent } from "@clerk/nextjs/webhooks";
import {
  deleteUserAccountDataInTx,
  getDb,
  processWebhookIdempotently,
  syncUserFromWebhook,
} from "@watchweft/db";
import { NextRequest, NextResponse } from "next/server";
import { getClerkWebhookSigningSecret } from "@/lib/auth";

export const dynamic = "force-dynamic";

function extractPrimaryEmail(data: {
  primary_email_address_id?: string | null;
  email_addresses?: Array<{ id: string; email_address: string }>;
}): string | null {
  const addresses = data.email_addresses ?? [];
  if (data.primary_email_address_id) {
    const matched = addresses.find((entry) => entry.id === data.primary_email_address_id);
    if (matched) {
      return matched.email_address;
    }
  }
  return addresses[0]?.email_address ?? null;
}

function extractDisplayName(data: {
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
}): string | null {
  const fullName = [data.first_name, data.last_name].filter(Boolean).join(" ").trim();
  if (fullName.length > 0) {
    return fullName;
  }
  return data.username ?? null;
}

export async function POST(request: NextRequest) {
  const signingSecret = getClerkWebhookSigningSecret();
  if (!signingSecret) {
    return NextResponse.json(
      { error: { code: "WEBHOOK_NOT_CONFIGURED", message: "Webhook secret is not configured" } },
      { status: 503 },
    );
  }

  const svixId = request.headers.get("svix-id")?.trim();
  if (!svixId) {
    return NextResponse.json(
      { error: { code: "MISSING_SVIX_ID", message: "Missing svix-id header" } },
      { status: 400 },
    );
  }

  let rawBody = "";
  try {
    rawBody = await request.clone().text();
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_PAYLOAD", message: "Unable to read webhook payload" } },
      { status: 400 },
    );
  }

  let evt: WebhookEvent;
  try {
    evt = await verifyWebhook(request, { signingSecret });
  } catch {
    return NextResponse.json(
      { error: { code: "VERIFICATION_FAILED", message: "Webhook signature verification failed" } },
      { status: 400 },
    );
  }

  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");

  try {
    const outcome = await processWebhookIdempotently(getDb(), {
      provider: "CLERK",
      providerEventId: svixId,
      eventType: evt.type,
      payloadHash,
      signatureStatus: "verified",
      handler: async (tx) => {
        if (evt.type === "user.created" || evt.type === "user.updated") {
          await syncUserFromWebhook(tx, {
            id: evt.data.id,
            email: extractPrimaryEmail(evt.data),
            displayName: extractDisplayName(evt.data),
          });
          return "synced";
        }

        if (evt.type === "user.deleted" && evt.data.id) {
          await deleteUserAccountDataInTx(tx, evt.data.id, "clerk_webhook");
          return "deleted";
        }

        return "ignored";
      },
    });

    return NextResponse.json(
      {
        status: outcome.duplicate ? "duplicate_ignored" : "processed",
        eventType: evt.type,
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      { error: { code: "PROCESSING_FAILED", message: "Failed to process webhook event" } },
      { status: 500 },
    );
  }
}
