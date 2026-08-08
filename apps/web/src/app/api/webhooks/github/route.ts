// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { getDb, processWebhookIdempotently } from "@watchweft/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function verifyGithubSignature(
  secret: string,
  rawBody: string,
  headerValue: string | null,
): boolean {
  const signature = headerValue?.trim();
  if (!signature || !signature.startsWith("sha256=")) {
    return false;
  }
  const providedHex = signature.slice("sha256=".length).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedHex)) {
    return false;
  }

  const expectedHex = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return crypto.timingSafeEqual(Buffer.from(providedHex, "hex"), Buffer.from(expectedHex, "hex"));
}

export async function POST(request: Request) {
  const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return NextResponse.json(
      {
        error: {
          code: "WEBHOOK_NOT_CONFIGURED",
          message: "GitHub webhook secret is not configured",
        },
      },
      { status: 503 },
    );
  }

  const deliveryId = request.headers.get("x-github-delivery")?.trim();
  const eventType = request.headers.get("x-github-event")?.trim();
  if (!deliveryId || !eventType) {
    return NextResponse.json(
      {
        error: {
          code: "MISSING_GITHUB_HEADERS",
          message: "Missing X-GitHub-Delivery or X-GitHub-Event header",
        },
      },
      { status: 400 },
    );
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > 262_144) {
    return NextResponse.json(
      { error: { code: "PAYLOAD_TOO_LARGE", message: "Webhook payload exceeds 256 KiB cap" } },
      { status: 413 },
    );
  }

  if (!verifyGithubSignature(webhookSecret, rawBody, request.headers.get("x-hub-signature-256"))) {
    return NextResponse.json(
      { error: { code: "INVALID_SIGNATURE", message: "Invalid X-Hub-Signature-256 header" } },
      { status: 401 },
    );
  }

  try {
    JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: { code: "INVALID_JSON", message: "Webhook body must be valid JSON" } },
      { status: 400 },
    );
  }

  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");
  const outcome = await processWebhookIdempotently(getDb(), {
    provider: "GITHUB",
    providerEventId: deliveryId,
    eventType,
    payloadHash,
    signatureStatus: "verified",
    handler: async () => {
      if (eventType === "release" || eventType === "repository" || eventType === "ping") {
        return "processed";
      }
      return "ignored";
    },
  });

  return NextResponse.json(
    {
      status: outcome.duplicate ? "duplicate_ignored" : "processed",
      eventType,
      deliveryId,
    },
    { status: 200 },
  );
}
