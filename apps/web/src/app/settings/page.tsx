// SPDX-License-Identifier: Apache-2.0
import { AccountDeletedError } from "@watchweft/db";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountSettingsClient } from "@/components/account-settings-client";
import { AppHeader } from "@/components/app-header";
import { getSessionActor } from "@/lib/auth";
import { getUserAccountProfile } from "@/services/monitors";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const actor = await getSessionActor();
  if (!actor) {
    redirect("/sign-in");
  }

  let profile: Awaited<ReturnType<typeof getUserAccountProfile>> | null = null;
  let accountDeleted = false;

  try {
    profile = await getUserAccountProfile(actor);
  } catch (error: unknown) {
    if (error instanceof AccountDeletedError) {
      accountDeleted = true;
    } else {
      throw error;
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/settings" />
      {accountDeleted || !profile ? (
        <main id="main-content" className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <section className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--status-error-border)] bg-[var(--bg-surface)] p-6">
            <h1 className="text-base font-semibold text-[var(--text-primary)]">Account deleted</h1>
            <p className="text-xs leading-5 text-[var(--text-secondary)]">
              This account has been deleted.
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
        <AccountSettingsClient profile={profile} />
      )}
    </div>
  );
}
