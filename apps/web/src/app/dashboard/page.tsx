// SPDX-License-Identifier: Apache-2.0
import { AccountDeletedError } from "@watchweft/db";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { DashboardClient } from "@/components/dashboard-client";
import { getSessionActor } from "@/lib/auth";
import { getUserAccountProfile, listUserMonitors } from "@/services/monitors";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const actor = await getSessionActor();
  if (!actor) {
    redirect("/sign-in");
  }

  let data: Awaited<ReturnType<typeof listUserMonitors>> | null = null;
  let userTimezone = "UTC";
  let accountDeleted = false;

  try {
    const [monitorsResult, profile] = await Promise.all([
      listUserMonitors(actor, { limit: 100, offset: 0 }),
      getUserAccountProfile(actor),
    ]);
    data = monitorsResult;
    userTimezone = profile.timezone;
  } catch (error: unknown) {
    if (error instanceof AccountDeletedError) {
      accountDeleted = true;
    } else {
      throw error;
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/dashboard" />
      {accountDeleted || !data ? (
        <main id="main-content" className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <section className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--status-error-border)] bg-[var(--bg-surface)] p-6">
            <h1 className="text-base font-semibold text-[var(--text-primary)]">Account deleted</h1>
            <p className="text-xs leading-5 text-[var(--text-secondary)]">
              This account has been deleted and all monitors were removed.
            </p>
            <Link
              href="/"
              className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Return to overview
            </Link>
          </section>
        </main>
      ) : (
        <DashboardClient
          initialItems={data.items}
          initialSummary={data.summary}
          limits={data.limits}
          userTimezone={userTimezone}
        />
      )}
    </div>
  );
}
