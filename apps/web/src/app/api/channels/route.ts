// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import { createUserChannel, listUserChannels } from "@/services/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireSessionActor();
    const channels = await listUserChannels(actor);
    return NextResponse.json({ channels }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const rawBody = await readBoundedJsonBody(request, 16384);
    const channel = await createUserChannel(actor, rawBody);
    return NextResponse.json({ channel }, { status: 201 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
