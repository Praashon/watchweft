// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { toApiErrorResponse } from "@/lib/http";
import { getMonitorHistory } from "@/services/captures";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const url = new URL(request.url);
    const history = await getMonitorHistory(actor, id, {
      limit: url.searchParams.get("limit") ?? undefined,
    });
    return NextResponse.json(history, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
