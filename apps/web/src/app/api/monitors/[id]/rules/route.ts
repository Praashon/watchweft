// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { createMonitorRule, listMonitorRules } from "@/services/rules";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const rules = await listMonitorRules(actor, id);
    return NextResponse.json({ rules }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const body = await readBoundedJsonBody(request, 16384);
    const rule = await createMonitorRule(actor, id, body);
    return NextResponse.json({ rule }, { status: 201 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
