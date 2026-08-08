// SPDX-License-Identifier: Apache-2.0
import { checkDatabaseReadiness } from "@watchweft/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const readiness = await checkDatabaseReadiness();

  if (readiness.ok) {
    return NextResponse.json(
      {
        status: "ready",
        service: "web",
        checks: {
          database: "ok",
        },
        latencyMs: readiness.latencyMs,
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  return NextResponse.json(
    {
      status: "not_ready",
      service: "web",
      checks: {
        database: "unavailable",
      },
      timestamp: new Date().toISOString(),
    },
    {
      status: 503,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
