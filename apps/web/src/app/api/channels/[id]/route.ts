// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { deleteUserChannel, updateUserChannel } from "@/services/notifications";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const rawBody = await readBoundedJsonBody(request, 16384);
    const channel = await updateUserChannel(actor, id, rawBody);
    return NextResponse.json({ channel }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const { id } = await context.params;
    const deleted = await deleteUserChannel(actor, id);
    return NextResponse.json({ status: "deleted", deleted }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
