// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, toApiErrorResponse } from "@/lib/http";
import { sendChannelTestDelivery } from "@/services/notifications";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const outcome = await sendChannelTestDelivery(actor, id);
    return NextResponse.json({ outcome }, { status: outcome.ok ? 200 : 502 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
