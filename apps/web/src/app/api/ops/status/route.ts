// SPDX-License-Identifier: Apache-2.0
import { checkDatabaseReadiness, getDb, getOperationalStats } from "@watchweft/db";
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { toApiErrorResponse } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireSessionActor();
    const db = getDb();
    const [database, stats] = await Promise.all([
      checkDatabaseReadiness(),
      getOperationalStats(db),
    ]);

    return NextResponse.json(
      {
        database,
        stats,
        checkedAtUtc: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
        },
      },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
