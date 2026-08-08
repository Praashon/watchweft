// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { listUserNotifications, markUserNotificationsRead } from "@/services/notifications";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireSessionActor();
    const url = new URL(request.url);
    const result = await listUserNotifications(actor, {
      limit: url.searchParams.get("limit") ?? undefined,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const rawBody = await readBoundedJsonBody(request, 4096);
    const result = await markUserNotificationsRead(actor, rawBody);
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
