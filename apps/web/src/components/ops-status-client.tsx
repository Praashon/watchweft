// SPDX-License-Identifier: Apache-2.0
"use client";

import type { OperationalStats } from "@watchweft/db";
import { Activity, Database, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { useState } from "react";

interface DatabaseStatusSnapshot {
  ok: boolean;
  latencyMs?: number;
  error?: string;
}

interface OpsStatusClientProps {
  initialDatabase: DatabaseStatusSnapshot;
  initialStats: OperationalStats;
  initialCheckedAtUtc: string;
}

export function OpsStatusClient({
  initialDatabase,
  initialStats,
  initialCheckedAtUtc,
}: OpsStatusClientProps) {
  const [database, setDatabase] = useState<DatabaseStatusSnapshot>(initialDatabase);
  const [stats, setStats] = useState<OperationalStats>(initialStats);
  const [checkedAtUtc, setCheckedAtUtc] = useState<string>(initialCheckedAtUtc);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleRefresh(): Promise<void> {
    setRefreshing(true);
    setErrorMessage(null);
    try {
      const response = await fetch("/api/ops/status");
      if (!response.ok) {
        setErrorMessage("Could not load operational status right now.");
        return;
      }
      const data = (await response.json()) as {
        database: DatabaseStatusSnapshot;
        stats: OperationalStats;
        checkedAtUtc: string;
      };
      setDatabase(data.database);
      setStats(data.stats);
      setCheckedAtUtc(data.checkedAtUtc);
    } catch {
      setErrorMessage("Network error while refreshing status.");
    } finally {
      setRefreshing(false);
    }
  }

  const monitorEntries: Array<{ label: string; count: number }> = [
    { label: "Watching", count: stats.monitorsByStatus.ACTIVE },
    { label: "Retrying", count: stats.monitorsByStatus.DEGRADED },
    { label: "Needs selection fix", count: stats.monitorsByStatus.SELECTOR_REVIEW_REQUIRED },
    { label: "Needs attention", count: stats.monitorsByStatus.ERROR },
    { label: "Paused", count: stats.monitorsByStatus.PAUSED },
  ];

  const runEntries: Array<{ label: string; count: number }> = [
    { label: "First snapshots saved", count: stats.runsLast24hByStatus.SUCCEEDED_BASELINE },
    { label: "Changes detected", count: stats.runsLast24hByStatus.SUCCEEDED_CHANGED },
    { label: "Checked with no change", count: stats.runsLast24hByStatus.SUCCEEDED_UNCHANGED },
    { label: "Temporary errors (retrying)", count: stats.runsLast24hByStatus.FAILED_RETRYABLE },
    { label: "Selection fixes needed", count: stats.runsLast24hByStatus.SELECTOR_REVIEW_REQUIRED },
    { label: "Blocked by target site", count: stats.runsLast24hByStatus.BLOCKED },
    { label: "Permanent check failures", count: stats.runsLast24hByStatus.FAILED_PERMANENT },
  ];

  const queueEntries = Object.entries(stats.queueJobsByState);

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            System Status
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Live database readiness, aggregate check activity over the past 24 hours, and background
            queue health.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{refreshing ? "Refreshing..." : "Refresh status"}</span>
        </button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-xs text-[var(--status-error-text)]"
        >
          {errorMessage}
        </div>
      ) : null}

      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              PostgreSQL Database
            </span>
            <Database className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-lg font-semibold text-[var(--text-primary)]">
            {database.ok ? "Connected" : "Unavailable"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {typeof database.latencyMs === "number"
              ? `Response latency: ${database.latencyMs} ms`
              : (database.error ?? "Health probe complete")}
          </p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Active Host Rate Leases
            </span>
            <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-lg font-semibold text-[var(--text-primary)]">
            {stats.activeHostLeases}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Domains currently checked in parallel under spacing limits
          </p>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Paused Domains</span>
            <Server className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-lg font-semibold text-[var(--text-primary)]">
            {stats.pausedHosts}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Target domains temporarily held by host policy rules
          </p>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Monitors by Current State
          </h2>
          <dl className="mt-4 space-y-2.5">
            {monitorEntries.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2 text-xs last:border-b-0 last:pb-0"
              >
                <dt className="text-[var(--text-secondary)]">{item.label}</dt>
                <dd className="font-mono font-semibold text-[var(--text-primary)]">{item.count}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Check Outcomes (Past 24 Hours)
          </h2>
          <dl className="mt-4 space-y-2.5">
            {runEntries.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2 text-xs last:border-b-0 last:pb-0"
              >
                <dt className="text-[var(--text-secondary)]">{item.label}</dt>
                <dd className="font-mono font-semibold text-[var(--text-primary)]">{item.count}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Background Queue States
          </h2>
        </div>
        {queueEntries.length === 0 ? (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            No background worker queue jobs are currently recorded.
          </p>
        ) : (
          <dl className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {queueEntries.map(([state, count]) => (
              <div
                key={state}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
              >
                <dt className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">
                  {state}
                </dt>
                <dd className="mt-1 font-mono text-base font-semibold text-[var(--text-primary)]">
                  {count}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <details className="mt-4 text-xs text-[var(--text-secondary)]">
          <summary className="cursor-pointer font-medium hover:text-[var(--text-primary)]">
            Technical details
          </summary>
          <p className="mt-2 font-mono text-[11px]">Checked at (UTC): {checkedAtUtc}</p>
        </details>
      </section>
    </main>
  );
}
