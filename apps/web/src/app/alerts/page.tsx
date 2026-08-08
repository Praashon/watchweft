// SPDX-License-Identifier: Apache-2.0
import { AccountDeletedError } from "@watchweft/db";
import { redirect } from "next/navigation";
import { AlertsClient } from "@/components/alerts-client";
import { AppHeader } from "@/components/app-header";
import { getSessionActor } from "@/lib/auth";
import { listUserChannels, listUserNotifications } from "@/services/notifications";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const actor = await getSessionActor();
  if (!actor) {
    redirect("/sign-in");
  }

  let data;
  try {
    const [feed, channels] = await Promise.all([
      listUserNotifications(actor, { limit: 30 }),
      listUserChannels(actor),
    ]);
    data = { feed, channels };
  } catch (error: unknown) {
    if (error instanceof AccountDeletedError) {
      return (
        <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
          <AppHeader activePath="/alerts" />
          <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
            <div className="rounded-[var(--radius-lg)] border border-[var(--status-error-border)] bg-[var(--bg-surface)] p-6 text-sm">
              Your WatchWeft account data was deleted. Please sign out and register again if you
              wish to create a new account.
            </div>
          </main>
        </div>
      );
    }
    throw error;
  }

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/alerts" />
      <AlertsClient
        initialItems={data.feed.items}
        initialUnreadCount={data.feed.unreadCount}
        initialDeliveries={data.feed.deliveries}
        initialChannels={data.channels}
      />
    </div>
  );
}
