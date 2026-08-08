// SPDX-License-Identifier: Apache-2.0
import { checkDatabaseReadiness, getDb, getOperationalStats } from "@watchweft/db";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { OpsStatusClient } from "@/components/ops-status-client";
import { getSessionActor } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function StatusPage() {
  const actor = await getSessionActor();
  if (!actor) {
    redirect("/sign-in");
  }

  const db = getDb();
  const [database, stats] = await Promise.all([checkDatabaseReadiness(), getOperationalStats(db)]);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/status" />
      <OpsStatusClient
        initialDatabase={database}
        initialStats={stats}
        initialCheckedAtUtc={new Date().toISOString()}
      />
    </div>
  );
}
