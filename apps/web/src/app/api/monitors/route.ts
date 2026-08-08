// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { createUserMonitor, listUserMonitors } from "@/services/monitors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireSessionActor();
    const url = new URL(request.url);
    const result = await listUserMonitors(actor, {
      status: url.searchParams.get("status") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const body = await readBoundedJsonBody(request, 16384);
    const monitor = await createUserMonitor(actor, body);
    return NextResponse.json({ monitor }, { status: 201 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
