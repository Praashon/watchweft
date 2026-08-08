// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, toApiErrorResponse } from "@/lib/http";
import { runManualMonitorCheck } from "@/services/captures";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const outcome = await runManualMonitorCheck(actor, id);
    return NextResponse.json(outcome, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
