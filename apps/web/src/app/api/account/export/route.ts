// SPDX-License-Identifier: Apache-2.0
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { toApiErrorResponse } from "@/lib/http";
import { exportUserAccount } from "@/services/monitors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const actor = await requireSessionActor();
    const payload = await exportUserAccount(actor);

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="watchweft-export.json"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
