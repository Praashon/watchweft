// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { assertSameOriginRequest, readBoundedJsonBody, toApiErrorResponse } from "@/lib/http";
import {
  deleteUserAccount,
  getUserAccountProfile,
  updateUserAccountTimezone,
} from "@/services/monitors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireSessionActor();
    const account = await getUserAccountProfile(actor);
    return NextResponse.json({ account }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const body = await readBoundedJsonBody(request, 4096);
    const account = await updateUserAccountTimezone(actor, body);
    return NextResponse.json({ account }, { status: 200 });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOriginRequest(request);
    const actor = await requireSessionActor();
    const result = await deleteUserAccount(actor);
    return NextResponse.json(
      {
        status: "deleted",
        deletedMonitorCount: result.deletedMonitorCount,
      },
      { status: 200 },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
