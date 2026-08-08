// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { deleteUserMonitor, getUserMonitor, updateUserMonitor } from "@/services/monitors";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const monitor = await getUserMonitor(actor, id);
    return NextResponse.json({ monitor }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const body = await readBoundedJsonBody(request, 16384);
    const monitor = await updateUserMonitor(actor, id, body);
    return NextResponse.json({ monitor }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const deleted = await deleteUserMonitor(actor, id);
    return NextResponse.json({ deleted }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
