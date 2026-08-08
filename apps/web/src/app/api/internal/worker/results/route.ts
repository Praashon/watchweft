// SPDX-License-Identifier: Apache-2.0
import { verifyWorkerRequest } from "@watchweft/security";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

const WorkerResultPayloadSchema = z.object({
  jobId: z.string().min(1).max(128),
  monitorId: z.string().uuid(),
  status: z.enum(["ACCEPTED", "COMPLETED", "FAILED"]),
  observedAt: z.string().datetime(),
});

export async function POST(request: Request) {
  try {
    const signingSecret = process.env.WORKER_SIGNING_SECRET?.trim();
    if (!signingSecret || signingSecret.length < 16) {
      return NextResponse.json(
        {
          error: {
            code: "WORKER_AUTH_NOT_CONFIGURED",
            message: "Worker signing secret is not set",
          },
        },
        { status: 503 },
      );
    }

    const cloned = request.clone();
    const rawBody = await cloned.text();
    if (Buffer.byteLength(rawBody, "utf8") > 32768) {
      return NextResponse.json(
        { error: { code: "PAYLOAD_TOO_LARGE", message: "Request body exceeds byte limit" } },
        { status: 413 },
      );
    }

    const validSignature = verifyWorkerRequest({
      secret: signingSecret,
      signatureHeader: request.headers.get("x-watchweft-signature"),
      timestampHeader: request.headers.get("x-watchweft-timestamp"),
      method: "POST",
      path: "/api/internal/worker/results",
      body: rawBody,
    });

    if (!validSignature) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_WORKER_SIGNATURE",
            message: "Worker request signature is invalid or expired",
          },
        },
        { status: 401 },
      );
    }

    const parsedBody = await readBoundedJsonBody(request, 32768);
    const validated = WorkerResultPayloadSchema.parse(parsedBody);

    return NextResponse.json(
      {
        status: "received",
        jobId: validated.jobId,
        monitorId: validated.monitorId,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
