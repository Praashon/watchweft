// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { deleteMonitorRule, updateMonitorRule } from "@/services/rules";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; ruleId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id, ruleId } = await context.params;
    const body = await readBoundedJsonBody(request, 16384);
    const rule = await updateMonitorRule(actor, id, ruleId, body);
    return NextResponse.json({ rule }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id, ruleId } = await context.params;
    const deleted = await deleteMonitorRule(actor, id, ruleId);
    return NextResponse.json({ deleted }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
