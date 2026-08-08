// SPDX-License-Identifier: Apache-2.0
"use client";

import {
  Activity,
  AlertCircle,
  ArrowRight,
  History,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import { CreateMonitorWizard } from "@/components/create-monitor-wizard";
import {
  explainCaptureError,
  formatIntervalPlain,
  formatObservedTime,
  FREQUENCY_PRESETS,
  getMonitorStatusPresentation,
  getRunStatusPresentation,
  SOURCE_DESCRIPTORS,
} from "@/lib/ui-labels";
import type { SerializedMonitorRun, SerializedSnapshot } from "@/services/captures";
import type { SerializedMonitor } from "@/services/monitors";

export interface DashboardSummary {
  totalAll: number;
  active: number;
  paused: number;
  attention: number;
}

export interface DashboardLimits {
  maxActiveMonitors: number;
  minIntervalSeconds: number;
}

interface DashboardClientProps {
  initialItems: SerializedMonitor[];
  initialSummary: DashboardSummary;
  limits: DashboardLimits;
  userTimezone?: string;
}

type StatusFilter = "ALL" | "WATCHING" | "ATTENTION" | "PAUSED";

function getToneClasses(tone: "success" | "warning" | "error" | "neutral"): string {
  switch (tone) {
    case "success":
      return "border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]";
    case "warning":
      return "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]";
    case "error":
      return "border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-[var(--status-error-text)]";
    case "neutral":
      return "border-[var(--status-neutral-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]";
  }
}

export function DashboardClient({
  initialItems,
  initialSummary,
  limits,
  userTimezone = "UTC",
}: DashboardClientProps) {
  const [items, setItems] = useState<SerializedMonitor[]>(initialItems);
  const [summary, setSummary] = useState<DashboardSummary>(initialSummary);
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyMonitorId, setBusyMonitorId] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingMonitor, setEditingMonitor] = useState<SerializedMonitor | null>(null);
  const [editNameInput, setEditNameInput] = useState("");
  const [editIntervalInput, setEditIntervalInput] = useState(1800);
  const [editStatusInput, setEditStatusInput] = useState<"ACTIVE" | "PAUSED">("ACTIVE");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteMonitor, setConfirmDeleteMonitor] = useState<SerializedMonitor | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyData, setHistoryData] = useState<{
    runs: SerializedMonitorRun[];
    snapshots: SerializedSnapshot[];
  } | null>(null);

  const refreshMonitors = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/monitors?limit=100", { cache: "no-store" });
      const payload = (await response.json()) as {
        items?: SerializedMonitor[];
        summary?: DashboardSummary;
        error?: { message?: string };
      };
      if (!response.ok || !payload.items || !payload.summary) {
        setBannerError(payload.error?.message ?? "Could not load your monitors.");
        return;
      }
      setItems(payload.items);
      setSummary(payload.summary);
    } catch {
      setBannerError("Network error while refreshing monitors.");
    } finally {
      setLoading(false);
    }
  }, []);

  function openEditModal(monitor: SerializedMonitor): void {
    setEditingMonitor(monitor);
    setEditNameInput(monitor.name);
    setEditIntervalInput(monitor.intervalSeconds);
    setEditStatusInput(monitor.status === "PAUSED" ? "PAUSED" : "ACTIVE");
    setEditError(null);
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!editingMonitor) {
      return;
    }
    setSavingEdit(true);
    setEditError(null);

    try {
      const response = await fetch(`/api/monitors/${editingMonitor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editNameInput.trim(),
          intervalSeconds: editIntervalInput,
          status: editStatusInput,
        }),
      });
      const payload = (await response.json()) as {
        error?: { message?: string; issues?: Array<{ message: string }> };
      };
      if (!response.ok) {
        const firstIssue = payload.error?.issues?.[0]?.message;
        setEditError(firstIssue ?? payload.error?.message ?? "Could not update monitor.");
        return;
      }
      setEditingMonitor(null);
      setBannerSuccess("Monitor settings updated.");
      await refreshMonitors();
    } catch {
      setEditError("Network error while saving monitor.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleTogglePause(monitor: SerializedMonitor): Promise<void> {
    setBusyMonitorId(monitor.id);
    setBannerError(null);
    setBannerSuccess(null);
    const nextStatus = monitor.status === "PAUSED" ? "ACTIVE" : "PAUSED";
    try {
      const response = await fetch(`/api/monitors/${monitor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setBannerError(payload.error?.message ?? "Could not update monitor status.");
        return;
      }
      setBannerSuccess(
        nextStatus === "PAUSED" ? `Paused "${monitor.name}".` : `Resumed "${monitor.name}".`,
      );
      await refreshMonitors();
    } catch {
      setBannerError("Network error while updating monitor.");
    } finally {
      setBusyMonitorId(null);
    }
  }

  async function handleRunCheck(monitor: SerializedMonitor): Promise<void> {
    setBusyMonitorId(monitor.id);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const response = await fetch(`/api/monitors/${monitor.id}/check`, { method: "POST" });
      const payload = (await response.json()) as {
        ok?: boolean;
        run?: SerializedMonitorRun;
        errorCode?: string;
        errorMessage?: string;
        error?: { message?: string };
      };
      if (!response.ok) {
        setBannerError(payload.error?.message ?? "Could not check this target right now.");
        return;
      }

      if (payload.ok && payload.run) {
        const label = getRunStatusPresentation(payload.run.status).label;
        setBannerSuccess(`"${monitor.name}": ${label}.`);
      } else {
        const explained = explainCaptureError(payload.errorCode ?? null);
        setBannerError(`${explained.title}. ${explained.suggestion}`);
      }

      await refreshMonitors();
      if (expandedHistoryId === monitor.id) {
        await loadMonitorHistory(monitor.id);
      }
    } catch {
      setBannerError("Network error while running check.");
    } finally {
      setBusyMonitorId(null);
    }
  }

  const loadMonitorHistory = useCallback(async (monitorId: string) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await fetch(`/api/monitors/${monitorId}/history?limit=8`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as {
        runs?: SerializedMonitorRun[];
        snapshots?: SerializedSnapshot[];
        error?: { message?: string };
      };
      if (!response.ok || !payload.runs || !payload.snapshots) {
        setHistoryError(payload.error?.message ?? "Could not load recent checks.");
        return;
      }
      setHistoryData({
        runs: payload.runs,
        snapshots: payload.snapshots,
      });
    } catch {
      setHistoryError("Network error while loading recent checks.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  async function handleToggleHistory(monitorId: string): Promise<void> {
    if (expandedHistoryId === monitorId) {
      setExpandedHistoryId(null);
      setHistoryData(null);
      setHistoryError(null);
      return;
    }
    setExpandedHistoryId(monitorId);
    setHistoryData(null);
    await loadMonitorHistory(monitorId);
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!confirmDeleteMonitor) {
      return;
    }
    setDeleting(true);
    setBannerError(null);
    try {
      const response = await fetch(`/api/monitors/${confirmDeleteMonitor.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setBannerError("Could not delete monitor.");
        return;
      }
      setBannerSuccess(`Deleted "${confirmDeleteMonitor.name}".`);
      setConfirmDeleteMonitor(null);
      await refreshMonitors();
    } catch {
      setBannerError("Network error while deleting monitor.");
    } finally {
      setDeleting(false);
    }
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleItems = items.filter((item) => {
    if (filter === "WATCHING" && item.status !== "ACTIVE") {
      return false;
    }
    if (filter === "PAUSED" && item.status !== "PAUSED") {
      return false;
    }
    if (
      filter === "ATTENTION" &&
      item.status !== "DEGRADED" &&
      item.status !== "SELECTOR_REVIEW_REQUIRED" &&
      item.status !== "ERROR"
    ) {
      return false;
    }
    if (normalizedSearch) {
      const targetMatch = item.canonicalTarget.toLowerCase().includes(normalizedSearch);
      const nameMatch = item.name.toLowerCase().includes(normalizedSearch);
      if (!targetMatch && !nameMatch) {
        return false;
      }
    }
    return true;
  });

  const frequencyChoices = FREQUENCY_PRESETS.filter((p) => p.seconds >= limits.minIntervalSeconds);

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Your Monitors
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)] sm:text-sm">
            Track public web pages, GitHub releases, and app store listings, and see every change in
            plain view.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshMonitors()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setWizardOpen(true)}
            className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Monitor</span>
          </button>
        </div>
      </div>

      <section aria-label="Monitor overview counts" className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Total monitors</p>
          <p className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
            {summary.totalAll}
          </p>
        </div>
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Actively watching</p>
          <p className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
            {summary.active}
            <span className="ml-1.5 text-xs font-normal text-[var(--text-secondary)]">
              of {limits.maxActiveMonitors} allowed
            </span>
          </p>
        </div>
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Needs attention</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent-primary)]">
            {summary.attention}
          </p>
        </div>
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">Paused</p>
          <p className="mt-1 text-xl font-semibold text-[var(--text-primary)]">{summary.paused}</p>
        </div>
      </section>

      {bannerError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-xs text-[var(--status-error-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerError}</span>
        </div>
      ) : null}

      {bannerSuccess ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-[var(--radius-md)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-xs text-[var(--status-ok-text)]"
        >
          {bannerSuccess}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter monitors"
        >
          {(
            [
              { id: "ALL", label: "All" },
              { id: "WATCHING", label: "Watching" },
              { id: "ATTENTION", label: `Needs attention (${summary.attention})` },
              { id: "PAUSED", label: "Paused" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={
                filter === tab.id
                  ? "rounded-[var(--radius-md)] bg-[var(--accent-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)]"
                  : "rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search monitors..."
            aria-label="Search monitors"
            className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-3 text-xs text-[var(--text-primary)]"
          />
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <section className="rounded-[var(--radius-lg)] border border-dashed border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {items.length === 0 ? "No monitors yet" : "No monitors match your search"}
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-5 text-[var(--text-secondary)]">
            {items.length === 0
              ? "Add your first public web page, GitHub project, or app listing to start watching changes automatically."
              : "Try clearing your search or switching status filters above."}
          </p>
          {items.length === 0 ? (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setWizardOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Create your first monitor</span>
              </button>
              <Link
                href="/demo"
                className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Explore Sample Demo
              </Link>
            </div>
          ) : null}
        </section>
      ) : (
        <section aria-label="Monitor list" className="space-y-3">
          {visibleItems.map((monitor) => {
            const statusUI = getMonitorStatusPresentation(monitor.status);
            const sourceDescriptor = SOURCE_DESCRIPTORS[monitor.sourceType];
            const isBusy = busyMonitorId === monitor.id;
            const isExpanded = expandedHistoryId === monitor.id;
            const errorSummary = monitor.lastErrorCode
              ? explainCaptureError(monitor.lastErrorCode)
              : null;

            return (
              <article
                key={monitor.id}
                className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-semibold ${getToneClasses(
                          statusUI.tone,
                        )}`}
                      >
                        {statusUI.label}
                      </span>
                      <span className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-recessed)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        {sourceDescriptor.label}
                        {sourceDescriptor.badgeText ? ` (${sourceDescriptor.badgeText})` : ""}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)]">
                        {formatIntervalPlain(monitor.intervalSeconds)}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-[var(--text-primary)]">
                      <Link
                        href={`/dashboard/monitors/${monitor.id}`}
                        className="hover:text-[var(--accent-primary)] hover:underline"
                      >
                        {monitor.name}
                      </Link>
                    </h2>

                    <p className="truncate font-mono text-xs text-[var(--text-secondary)]">
                      {monitor.canonicalTarget}
                    </p>

                    <p className="text-xs text-[var(--text-secondary)]">
                      {monitor.lastCheckedAt
                        ? `Observed ${formatObservedTime(monitor.lastCheckedAt, userTimezone)}`
                        : "First snapshot not captured yet"}
                    </p>

                    {errorSummary ? (
                      <div className="mt-2 rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]">
                        <span className="font-semibold">{errorSummary.title}: </span>
                        <span>{errorSummary.suggestion}</span>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {monitor.status === "SELECTOR_REVIEW_REQUIRED" ? (
                      <Link
                        href={`/dashboard/monitors/${monitor.id}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
                      >
                        <span>Fix selection</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleRunCheck(monitor)}
                        disabled={isBusy}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                      >
                        <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isBusy ? "Checking..." : "Check now"}</span>
                      </button>
                    )}

                    <Link
                      href={`/dashboard/monitors/${monitor.id}`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <span>Details</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => void handleTogglePause(monitor)}
                      disabled={isBusy}
                      aria-label={monitor.status === "PAUSED" ? "Resume monitor" : "Pause monitor"}
                      className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
                    >
                      {monitor.status === "PAUSED" ? (
                        <>
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Resume</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Pause</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleHistory(monitor.id)}
                      aria-label="Show recent checks"
                      className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>History</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(monitor)}
                      aria-label="Edit monitor settings"
                      className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMonitor(monitor)}
                      aria-label="Delete monitor"
                      className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--status-error-text)] hover:bg-[var(--status-error-bg)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
                    {historyLoading ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        Loading recent checks...
                      </p>
                    ) : historyError ? (
                      <p className="text-xs text-[var(--status-error-text)]">{historyError}</p>
                    ) : historyData && historyData.runs.length === 0 ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        No checks recorded yet. Click &ldquo;Check now&rdquo; above to capture the
                        first snapshot.
                      </p>
                    ) : historyData ? (
                      <div className="space-y-2">
                        {historyData.runs.map((run) => {
                          const runUi = getRunStatusPresentation(run.status);
                          return (
                            <div
                              key={run.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium ${getToneClasses(
                                    runUi.tone,
                                  )}`}
                                >
                                  {runUi.label}
                                </span>
                                <span className="text-[var(--text-secondary)]">
                                  Observed {formatObservedTime(run.finishedAt, userTimezone)}
                                </span>
                              </div>
                              <details className="text-[11px] text-[var(--text-secondary)]">
                                <summary className="cursor-pointer">Technical details</summary>
                                <span className="mt-1 block font-mono">
                                  UTC: {run.finishedAt} | Duration: {run.durationMs}ms
                                  {run.httpStatus !== null ? ` | HTTP ${run.httpStatus}` : ""}
                                  {run.errorCode ? ` | Code: ${run.errorCode}` : ""}
                                </span>
                              </details>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      )}

      <CreateMonitorWizard
        open={wizardOpen}
        minIntervalSeconds={limits.minIntervalSeconds}
        onClose={() => setWizardOpen(false)}
        onCreated={async () => {
          setBannerSuccess("Monitor created and ready.");
          await refreshMonitors();
        }}
      />

      {editingMonitor ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-monitor-title"
        >
          <div className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center justify-between">
              <h2
                id="edit-monitor-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                Edit Monitor Settings
              </h2>
              <button
                type="button"
                onClick={() => setEditingMonitor(null)}
                aria-label="Close edit dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEdit(e)} className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="edit-name" className="block text-xs font-medium">
                  Display name
                </label>
                <input
                  id="edit-name"
                  type="text"
                  value={editNameInput}
                  onChange={(e) => setEditNameInput(e.target.value)}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-interval" className="block text-xs font-medium">
                  Check schedule
                </label>
                <select
                  id="edit-interval"
                  value={editIntervalInput}
                  onChange={(e) => setEditIntervalInput(Number(e.target.value))}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                >
                  {(frequencyChoices.length > 0
                    ? frequencyChoices
                    : [
                        {
                          label: formatIntervalPlain(editIntervalInput),
                          seconds: editIntervalInput,
                        },
                      ]
                  ).map((preset) => (
                    <option key={preset.seconds} value={preset.seconds}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="edit-status" className="block text-xs font-medium">
                  Monitor state
                </label>
                <select
                  id="edit-status"
                  value={editStatusInput}
                  onChange={(e) => setEditStatusInput(e.target.value as "ACTIVE" | "PAUSED")}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                >
                  <option value="ACTIVE">Watching</option>
                  <option value="PAUSED">Paused</option>
                </select>
              </div>

              {editError ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
                >
                  {editError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMonitor(null)}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-3 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {confirmDeleteMonitor ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-monitor-title"
        >
          <div className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--status-error-border)] bg-[var(--bg-surface)] p-6">
            <h2
              id="delete-monitor-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              Delete Monitor
            </h2>
            <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
              Remove <strong>{confirmDeleteMonitor.name}</strong> and all of its saved snapshots,
              rules, and change history? This cannot be undone.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteMonitor(null)}
                className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-3 text-xs font-medium"
              >
                Keep Monitor
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete Monitor"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
