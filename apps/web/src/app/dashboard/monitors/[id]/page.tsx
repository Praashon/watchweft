// SPDX-License-Identifier: Apache-2.0
import { AccountDeletedError, MonitorNotFoundError } from "@watchweft/db";
import { notFound, redirect } from "next/navigation";
import { ZodError } from "zod";
import { AppHeader } from "@/components/app-header";
import { MonitorDetailClient } from "@/components/monitor-detail-client";
import { getSessionActor } from "@/lib/auth";
import { getMonitorHistory } from "@/services/captures";
import { getUserAccountProfile, getUserMonitor } from "@/services/monitors";
import { listUserChannels } from "@/services/notifications";
import { listMonitorRules } from "@/services/rules";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

type AuthenticatedActor = NonNullable<Awaited<ReturnType<typeof getSessionActor>>>;

async function loadMonitorPageData(actor: AuthenticatedActor, id: string) {
  try {
    const [monitor, rules, history, channels, profile] = await Promise.all([
      getUserMonitor(actor, id),
      listMonitorRules(actor, id),
      getMonitorHistory(actor, id, { limit: 25 }),
      listUserChannels(actor),
      getUserAccountProfile(actor),
    ]);
    return { monitor, rules, history, channels, userTimezone: profile.timezone };
  } catch (error: unknown) {
    if (error instanceof MonitorNotFoundError || error instanceof ZodError) {
      notFound();
    }
    if (error instanceof AccountDeletedError) {
      redirect("/dashboard");
    }
    throw error;
  }
}

export default async function MonitorDetailPage({ params }: PageProps) {
  const actor = await getSessionActor();
  if (!actor) {
    redirect("/sign-in");
  }

  const { id } = await params;
  const { monitor, rules, history, channels, userTimezone } = await loadMonitorPageData(actor, id);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/dashboard" />
      <MonitorDetailClient
        initialMonitor={monitor}
        initialRules={rules}
        initialRuns={history.runs}
        initialSnapshots={history.snapshots}
        initialDiffEvents={history.diffEvents}
        initialRuleEvents={history.ruleEvents}
        initialChannels={channels}
        userTimezone={userTimezone}
      />
    </div>
  );
}
