// SPDX-License-Identifier: Apache-2.0
import { getDb, hasMonitorArtifactForOwner, isValidAssetKey, readPngArtifact } from "@watchweft/db";
import { NextResponse } from "next/server";
import { requireSessionActor } from "@/lib/auth";
import { toApiErrorResponse } from "@/lib/http";
import { MonitorIdParamSchema } from "@/services/monitors";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; assetKey: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireSessionActor();
    const { id, assetKey } = await context.params;
    const monitorId = MonitorIdParamSchema.parse(id);

    if (!isValidAssetKey(assetKey)) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Artifact not found" } },
        { status: 404 },
      );
    }

    const db = getDb();
    const owned = await hasMonitorArtifactForOwner(db, {
      monitorId,
      ownerId: actor.userId,
      assetKey,
    });
    if (!owned) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Artifact not found" } },
        { status: 404 },
      );
    }

    const pngBuffer = await readPngArtifact(assetKey);
    if (!pngBuffer) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Artifact file is missing" } },
        { status: 404 },
      );
    }

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
