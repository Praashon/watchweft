// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { generateSanitizedPagePreview } from "@/services/previews";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const rawBody = await readBoundedJsonBody(request, 32768);
    const preview = await generateSanitizedPagePreview(actor, rawBody);

    return NextResponse.json(preview, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
