// SPDX-License-Identifier: Apache-2.0
"use client";

import type { RuleType, SelectorIdentity } from "@watchweft/core";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  MousePointerClick,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import { VisualSelectorPicker } from "@/components/visual-selector-picker";
import {
  explainCaptureError,
  formatIntervalPlain,
  formatObservedTime,
  formatRuleSentence,
  getMonitorStatusPresentation,
  getRunStatusPresentation,
  RULE_TYPE_OPTIONS,
  SOURCE_DESCRIPTORS,
} from "@/lib/ui-labels";
import type {
  SerializedDiffEvent,
  SerializedMonitorRun,
  SerializedRuleEvent,
  SerializedSnapshot,
} from "@/services/captures";
import type { SerializedMonitor } from "@/services/monitors";
import type { SerializedChannel } from "@/services/notifications";
import type { SerializedMonitorRule } from "@/services/rules";

interface MonitorDetailClientProps {
  initialMonitor: SerializedMonitor;
  initialRules: SerializedMonitorRule[];
  initialRuns: SerializedMonitorRun[];
  initialSnapshots: SerializedSnapshot[];
  initialDiffEvents: SerializedDiffEvent[];
  initialRuleEvents: SerializedRuleEvent[];
  initialChannels?: SerializedChannel[];
  userTimezone?: string;
}

type TimelineTab = "diffs" | "runs" | "snapshots";

const GITHUB_PROFILE_FIELD_OPTIONS = [
  { id: "name", label: "Display name" },
  { id: "bio", label: "Bio" },
  { id: "company", label: "Company" },
  { id: "location", label: "Location" },
  { id: "blog", label: "Website URL" },
  { id: "publicRepos", label: "Public repository count" },
  { id: "followers", label: "Follower count" },
] as const;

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

export function MonitorDetailClient({
  initialMonitor,
  initialRules,
  initialRuns,
  initialSnapshots,
  initialDiffEvents,
  initialRuleEvents,
  initialChannels = [],
  userTimezone = "UTC",
}: MonitorDetailClientProps) {
  const [monitor, setMonitor] = useState<SerializedMonitor>(initialMonitor);
  const [rules, setRules] = useState<SerializedMonitorRule[]>(initialRules);
  const [runs, setRuns] = useState<SerializedMonitorRun[]>(initialRuns);
  const [snapshots, setSnapshots] = useState<SerializedSnapshot[]>(initialSnapshots);
  const [diffEvents, setDiffEvents] = useState<SerializedDiffEvent[]>(initialDiffEvents);
  const [ruleEvents, setRuleEvents] = useState<SerializedRuleEvent[]>(initialRuleEvents);

  const [activeTab, setActiveTab] = useState<TimelineTab>("diffs");
  const [runningCheck, setRunningCheck] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingMonitor, setTogglingMonitor] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [selectorModalOpen, setSelectorModalOpen] = useState(false);
  const [pendingSelectorIdentity, setPendingSelectorIdentity] = useState<SelectorIdentity | null>(
    initialMonitor.selectorIdentity,
  );
  const [savingSelector, setSavingSelector] = useState(false);

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleName, setRuleName] = useState("");
  const [ruleType, setRuleType] = useState<RuleType>("ANY_TEXT_CHANGE");
  const [cooldownMinutes, setCooldownMinutes] = useState("0");
  const [keyword, setKeyword] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [threshold, setThreshold] = useState("80.00");
  const [resetThreshold, setResetThreshold] = useState("");
  const [currencyCode, setCurrencyCode] = useState("USD");
  const [semanticType, setSemanticType] = useState<"price" | "count" | "other">("price");
  const [minDropAmount, setMinDropAmount] = useState("5.00");
  const [minDropPercent, setMinDropPercent] = useState("10");
  const [referenceMode, setReferenceMode] = useState<"previous" | "rolling_high">("previous");
  const [versionScheme, setVersionScheme] = useState<"semver" | "integer">("semver");
  const [includePrereleases, setIncludePrereleases] = useState(false);
  const [profileFields, setProfileFields] = useState<string[]>([
    "bio",
    "company",
    "location",
    "blog",
  ]);
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(() => {
    const inbox = initialChannels.find((c) => c.type === "IN_APP");
    return inbox ? [inbox.id] : [];
  });
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    setBannerError(null);
    try {
      const [monRes, rulesRes, histRes] = await Promise.all([
        fetch(`/api/monitors/${monitor.id}`, { cache: "no-store" }),
        fetch(`/api/monitors/${monitor.id}/rules`, { cache: "no-store" }),
        fetch(`/api/monitors/${monitor.id}/history?limit=25`, { cache: "no-store" }),
      ]);

      if (monRes.ok) {
        const monData = (await monRes.json()) as { monitor?: SerializedMonitor };
        if (monData.monitor) {
          setMonitor(monData.monitor);
        }
      }
      if (rulesRes.ok) {
        const rulesData = (await rulesRes.json()) as { rules?: SerializedMonitorRule[] };
        if (rulesData.rules) {
          setRules(rulesData.rules);
        }
      }
      if (histRes.ok) {
        const histData = (await histRes.json()) as {
          runs?: SerializedMonitorRun[];
          snapshots?: SerializedSnapshot[];
          diffEvents?: SerializedDiffEvent[];
          ruleEvents?: SerializedRuleEvent[];
        };
        if (histData.runs) setRuns(histData.runs);
        if (histData.snapshots) setSnapshots(histData.snapshots);
        if (histData.diffEvents) setDiffEvents(histData.diffEvents);
        if (histData.ruleEvents) setRuleEvents(histData.ruleEvents);
      }
    } catch {
      setBannerError("Network error while refreshing monitor details.");
    } finally {
      setRefreshing(false);
    }
  }, [monitor.id]);

  async function handleRunCheck(): Promise<void> {
    setRunningCheck(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const response = await fetch(`/api/monitors/${monitor.id}/check`, { method: "POST" });
      const payload = (await response.json()) as {
        ok?: boolean;
        run?: SerializedMonitorRun;
        ruleEvents?: SerializedRuleEvent[];
        errorCode?: string;
        errorMessage?: string;
        error?: { message?: string };
      };
      if (!response.ok) {
        setBannerError(payload.error?.message ?? "Could not run check right now.");
        return;
      }

      if (payload.ok && payload.run) {
        const label = getRunStatusPresentation(payload.run.status).label;
        const firedCount = (payload.ruleEvents ?? []).filter((e) => e.outcome === "FIRED").length;
        const alertNote = firedCount > 0 ? ` Triggered ${firedCount} alert rule(s).` : "";
        setBannerSuccess(`Check finished: ${label}.${alertNote}`);
      } else {
        const explained = explainCaptureError(payload.errorCode ?? null);
        setBannerError(`${explained.title}. ${explained.suggestion}`);
      }

      await refreshAll();
    } catch {
      setBannerError("Network error while running check.");
    } finally {
      setRunningCheck(false);
    }
  }

  async function handleTogglePause(): Promise<void> {
    setTogglingMonitor(true);
    setBannerError(null);
    const nextStatus = monitor.status === "PAUSED" ? "ACTIVE" : "PAUSED";
    try {
      const response = await fetch(`/api/monitors/${monitor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!response.ok) {
        setBannerError("Could not update monitor status.");
        return;
      }
      setBannerSuccess(
        nextStatus === "PAUSED" ? "Monitor paused." : "Monitor resumed and watching.",
      );
      await refreshAll();
    } catch {
      setBannerError("Network error while updating monitor.");
    } finally {
      setTogglingMonitor(false);
    }
  }

  async function handleSaveSelectorFix(nextIdentity: SelectorIdentity | null): Promise<void> {
    setSavingSelector(true);
    setBannerError(null);
    try {
      const response = await fetch(`/api/monitors/${monitor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectorIdentity: nextIdentity,
          status: "ACTIVE",
        }),
      });
      if (!response.ok) {
        setBannerError("Could not update tracked section.");
        return;
      }
      setSelectorModalOpen(false);
      setBannerSuccess(
        nextIdentity
          ? "Tracked page section updated and monitoring resumed."
          : "Switched to watching the whole page and resumed monitoring.",
      );
      await refreshAll();
    } catch {
      setBannerError("Network error while saving selection.");
    } finally {
      setSavingSelector(false);
    }
  }

  function buildRuleConfigPayload(): Record<string, unknown> {
    switch (ruleType) {
      case "ANY_TEXT_CHANGE":
        return { caseInsensitive: false };
      case "KEYWORD_APPEARS":
      case "KEYWORD_DISAPPEARS":
        return { keyword: keyword.trim(), caseSensitive };
      case "NUMBER_BELOW":
      case "NUMBER_ABOVE":
        return {
          threshold: threshold.trim(),
          ...(resetThreshold.trim() ? { resetThreshold: resetThreshold.trim() } : {}),
          ...(currencyCode.trim() ? { currencyCode: currencyCode.trim().toUpperCase() } : {}),
          semanticType,
        };
      case "PRICE_DROP_AMOUNT":
        return {
          minDropAmount: minDropAmount.trim(),
          currencyCode: currencyCode.trim().toUpperCase(),
          referenceMode,
        };
      case "PRICE_DROP_PERCENT":
        return {
          minDropPercent: minDropPercent.trim(),
          currencyCode: currencyCode.trim().toUpperCase(),
          referenceMode,
        };
      case "VERSION_INCREASE":
        return { scheme: versionScheme };
      case "STOCK_AVAILABLE":
      case "GITHUB_REPOSITORY_CREATED":
        return {};
      case "GITHUB_NEW_RELEASE":
        return { includePrereleases };
      case "GITHUB_PROFILE_FIELD_CHANGED":
        return { fields: profileFields.length > 0 ? profileFields : ["bio", "company"] };
    }
  }

  async function handleCreateRule(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setRuleFormError(null);
    setSavingRule(true);

    const parsedCooldownSec = Math.max(0, Math.round((Number(cooldownMinutes) || 0) * 60));

    try {
      const response = await fetch(`/api/monitors/${monitor.id}/rules`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: ruleName.trim(),
          ruleType,
          cooldownSeconds: parsedCooldownSec,
          channelIds: selectedChannelIds,
          config: buildRuleConfigPayload(),
        }),
      });
      const payload = (await response.json()) as {
        error?: { message?: string; issues?: Array<{ message: string }> };
      };
      if (!response.ok) {
        const firstIssue = payload.error?.issues?.[0]?.message;
        setRuleFormError(firstIssue ?? payload.error?.message ?? "Could not add alert rule.");
        return;
      }
      setRuleModalOpen(false);
      setRuleName("");
      setKeyword("");
      setBannerSuccess("Alert rule added.");
      await refreshAll();
    } catch {
      setRuleFormError("Network error while adding alert rule.");
    } finally {
      setSavingRule(false);
    }
  }

  async function handleToggleRuleEnabled(rule: SerializedMonitorRule): Promise<void> {
    setBusyRuleId(rule.id);
    setBannerError(null);
    try {
      const response = await fetch(`/api/monitors/${monitor.id}/rules/${rule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      if (!response.ok) {
        setBannerError("Could not update rule.");
        return;
      }
      await refreshAll();
    } catch {
      setBannerError("Network error while updating rule.");
    } finally {
      setBusyRuleId(null);
    }
  }

  async function handleDeleteRule(rule: SerializedMonitorRule): Promise<void> {
    setBusyRuleId(rule.id);
    setBannerError(null);
    try {
      const response = await fetch(`/api/monitors/${monitor.id}/rules/${rule.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setBannerError("Could not delete rule.");
        return;
      }
      setBannerSuccess(`Deleted rule "${rule.name}".`);
      await refreshAll();
    } catch {
      setBannerError("Network error while deleting rule.");
    } finally {
      setBusyRuleId(null);
    }
  }

  const statusUI = getMonitorStatusPresentation(monitor.status);
  const sourceDescriptor = SOURCE_DESCRIPTORS[monitor.sourceType];
  const errorSummary = monitor.lastErrorCode ? explainCaptureError(monitor.lastErrorCode) : null;
  const channelLabelMap = new Map(initialChannels.map((c) => [c.id, c.label]));

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to monitors</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              {monitor.name}
            </h1>
            <span
              className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-xs font-semibold ${getToneClasses(
                statusUI.tone,
              )}`}
            >
              {statusUI.label}
            </span>
            <span className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-recessed)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
              {sourceDescriptor.label}
            </span>
          </div>

          <p className="font-mono text-xs text-[var(--text-secondary)]">
            {monitor.canonicalTarget}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            {formatIntervalPlain(monitor.intervalSeconds)}
            {monitor.lastCheckedAt
              ? ` | Last observed ${formatObservedTime(monitor.lastCheckedAt, userTimezone)}`
              : " | First snapshot not captured yet"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sourceDescriptor.supportsVisualPicker ? (
            <button
              type="button"
              onClick={() => {
                setPendingSelectorIdentity(monitor.selectorIdentity);
                setSelectorModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <MousePointerClick
                className="h-3.5 w-3.5 text-[var(--accent-primary)]"
                aria-hidden="true"
              />
              <span>{monitor.selectorIdentity ? "Change watched area" : "Pick page section"}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleTogglePause()}
            disabled={togglingMonitor}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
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
            onClick={() => void refreshAll()}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRunCheck()}
            disabled={runningCheck}
            className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{runningCheck ? "Checking..." : "Check now"}</span>
          </button>
        </div>
      </div>

      {monitor.status === "SELECTOR_REVIEW_REQUIRED" ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--accent-border)] bg-[var(--accent-subtle)]/40 p-5"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Action needed: Fix selection
            </h2>
            <p className="max-w-2xl text-xs leading-5 text-[var(--text-secondary)]">
              The page layout changed and WatchWeft could not verify the exact area you were
              watching. To prevent false alerts, monitoring is paused until you pick the section
              again or switch to whole-page watching.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingSelectorIdentity(monitor.selectorIdentity);
                setSelectorModalOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
            >
              <MousePointerClick className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fix selection</span>
            </button>
            <button
              type="button"
              disabled={savingSelector}
              onClick={() => void handleSaveSelectorFix(null)}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Watch whole page instead
            </button>
          </div>
        </div>
      ) : null}

      {errorSummary && monitor.status !== "SELECTOR_REVIEW_REQUIRED" ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-xs text-[var(--status-error-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">{errorSummary.title}</p>
            <p className="mt-0.5">{errorSummary.suggestion}</p>
          </div>
        </div>
      ) : null}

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
          className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-xs text-[var(--status-ok-text)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bannerSuccess}</span>
        </div>
      ) : null}

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Alert Rules</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Alerts fire only when a rule changes from false to true, never repeatedly on every
              unchanged check.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setRuleModalOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add alert rule</span>
          </button>
        </div>

        {rules.length === 0 ? (
          <div className="mt-4 rounded-[var(--radius-md)] border border-dashed border-[var(--border-default)] bg-[var(--bg-canvas)] p-5 text-center text-xs text-[var(--text-secondary)]">
            No alert rules configured yet. WatchWeft is saving change snapshots without sending
            notifications.
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {rules.map((rule) => {
              const isArmed = rule.state.armed;
              const channelsForRule = rule.channelIds
                .map((id) => channelLabelMap.get(id))
                .filter((label): label is string => Boolean(label));

              return (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {rule.name}
                      </span>
                      <span
                        className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium ${
                          rule.enabled
                            ? isArmed
                              ? "border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] text-[var(--status-ok-text)]"
                              : "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]"
                            : "border-[var(--status-neutral-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]"
                        }`}
                      >
                        {!rule.enabled ? "Paused" : isArmed ? "Ready to alert" : "Waiting to reset"}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)]">
                      {formatRuleSentence(rule.ruleType, rule.config)}
                    </p>

                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {channelsForRule.length > 0
                        ? `Sends to: ${channelsForRule.join(", ")}`
                        : "Sends to: WatchWeft Inbox (default)"}
                      {rule.cooldownSeconds > 0
                        ? ` | Cooldown: ${formatIntervalPlain(rule.cooldownSeconds)}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyRuleId === rule.id}
                      onClick={() => void handleToggleRuleEnabled(rule)}
                      className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                    >
                      {rule.enabled ? "Pause" : "Enable"}
                    </button>
                    <button
                      type="button"
                      disabled={busyRuleId === rule.id}
                      onClick={() => void handleDeleteRule(rule)}
                      aria-label={`Delete rule ${rule.name}`}
                      className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--status-error-text)] hover:bg-[var(--status-error-bg)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
          {(
            [
              { id: "diffs", label: `Changes (${diffEvents.length})` },
              { id: "runs", label: `Check History (${runs.length})` },
              { id: "snapshots", label: `Saved Snapshots (${snapshots.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={
                activeTab === tab.id
                  ? "rounded-[var(--radius-md)] bg-[var(--accent-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)]"
                  : "rounded-[var(--radius-md)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-4">
          {activeTab === "diffs" ? (
            diffEvents.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No changes observed yet. After the first baseline snapshot, any change found on a
                later check appears here line by line.
              </p>
            ) : (
              diffEvents.map((diff) => {
                const matchingEvents = ruleEvents.filter((re) => re.diffEventId === diff.id);
                return (
                  <article
                    key={diff.id}
                    className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {diff.summary}
                      </p>
                      <span className="text-xs text-[var(--text-secondary)]">
                        Observed {formatObservedTime(diff.observedAt, userTimezone)}
                      </span>
                    </div>

                    {matchingEvents.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {matchingEvents.map((evt) => (
                          <span
                            key={evt.id}
                            className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-medium ${
                              evt.outcome === "FIRED"
                                ? "border-[var(--accent-border)] bg-[var(--accent-subtle)] text-[var(--accent-primary)]"
                                : "border-[var(--status-neutral-border)] bg-[var(--status-neutral-bg)] text-[var(--status-neutral-text)]"
                            }`}
                          >
                            {evt.outcome === "FIRED" ? "Alert triggered: " : ""}
                            {evt.summary}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {diff.visualDiffPayload ? (
                      <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                        <p className="text-xs font-medium text-[var(--text-primary)]">
                          Visual screenshot change: {diff.visualDiffPayload.diffPercent}% (
                          {diff.visualDiffPayload.changedPixels} pixels changed)
                        </p>
                        {diff.visualDiffPayload.assetKey ? (
                          <>
                            {/* Authenticated owner-scoped PNG endpoint requires browser cookies; next/image optimizer cannot forward private route auth safely. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/monitors/${monitor.id}/artifacts/${diff.visualDiffPayload.assetKey}`}
                              alt="Visual difference highlight"
                              className="max-h-64 rounded border border-[var(--border-subtle)] object-contain"
                            />
                          </>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="space-y-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-xs leading-5">
                      {diff.diffPayload.segments.map((seg, idx) => (
                        <div
                          key={`${seg.kind}-${idx}`}
                          className={
                            seg.kind === "removed"
                              ? "rounded bg-[var(--diff-removed-bg)] px-2 py-0.5 text-[var(--diff-removed-text)]"
                              : seg.kind === "added"
                                ? "rounded bg-[var(--diff-added-bg)] px-2 py-0.5 text-[var(--diff-added-text)]"
                                : "px-2 py-0.5 text-[var(--text-secondary)]"
                          }
                        >
                          <span className="mr-2 select-none font-semibold">
                            {seg.kind === "removed" ? "-" : seg.kind === "added" ? "+" : " "}
                          </span>
                          <span>{seg.value}</span>
                        </div>
                      ))}
                    </div>

                    <details className="text-xs text-[var(--text-secondary)]">
                      <summary className="cursor-pointer font-medium hover:text-[var(--text-primary)]">
                        Technical details
                      </summary>
                      <p className="mt-1.5 font-mono text-[11px]">
                        Observed UTC: {diff.observedAt} | Event key: {diff.eventKey}
                      </p>
                    </details>
                  </article>
                );
              })
            )
          ) : null}

          {activeTab === "runs" ? (
            runs.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No checks have run yet. Click &ldquo;Check now&rdquo; above to capture your first
                snapshot.
              </p>
            ) : (
              <div className="space-y-2.5">
                {runs.map((run) => {
                  const runUi = getRunStatusPresentation(run.status);
                  const explained = run.errorCode ? explainCaptureError(run.errorCode) : null;
                  return (
                    <div
                      key={run.id}
                      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-[var(--radius-sm)] border px-2 py-0.5 text-[11px] font-semibold ${getToneClasses(
                              runUi.tone,
                            )}`}
                          >
                            {runUi.label}
                          </span>
                          <span className="text-[var(--text-secondary)]">{runUi.helpText}</span>
                        </div>
                        <span className="text-[var(--text-secondary)]">
                          Observed {formatObservedTime(run.finishedAt, userTimezone)}
                        </span>
                      </div>

                      {explained ? (
                        <p className="mt-2 text-xs text-[var(--status-error-text)]">
                          <strong>{explained.title}:</strong> {explained.suggestion}
                        </p>
                      ) : null}

                      <details className="mt-2 text-[11px] text-[var(--text-secondary)]">
                        <summary className="cursor-pointer">Technical details</summary>
                        <p className="mt-1 font-mono">
                          UTC: {run.finishedAt} | Duration: {run.durationMs}ms | Adapter:{" "}
                          {run.adapter}
                          {run.httpStatus !== null ? ` | HTTP ${run.httpStatus}` : ""}
                          {run.errorCode ? ` | Error: ${run.errorCode}` : ""}
                          {run.warningCodes.length > 0
                            ? ` | Warnings: ${run.warningCodes.join("; ")}`
                            : ""}
                        </p>
                      </details>
                    </div>
                  );
                })}
              </div>
            )
          ) : null}

          {activeTab === "snapshots" ? (
            snapshots.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No saved snapshots yet. Your first check records a baseline snapshot here.
              </p>
            ) : (
              <div className="space-y-3">
                {snapshots.map((snap) => (
                  <article
                    key={snap.id}
                    className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                        {snap.isBaseline ? "First Snapshot (Baseline)" : "Saved Snapshot"}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        Observed {formatObservedTime(snap.capturedAt, userTimezone)}
                      </span>
                    </div>

                    {snap.assetKey ? (
                      <div className="space-y-1">
                        {/* Authenticated owner-scoped PNG endpoint requires browser cookies; next/image optimizer cannot forward private route auth safely. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/monitors/${monitor.id}/artifacts/${snap.assetKey}`}
                          alt="Captured page screenshot"
                          className="max-h-64 rounded border border-[var(--border-subtle)] object-contain"
                        />
                        {snap.visualDiffScore ? (
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Visual difference vs previous snapshot: {snap.visualDiffScore}%
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-[11px] leading-5 text-[var(--text-primary)]">
                      {snap.contentText || "(empty captured text)"}
                    </pre>

                    <details className="text-[11px] text-[var(--text-secondary)]">
                      <summary className="cursor-pointer font-medium">Technical details</summary>
                      <div className="mt-1.5 space-y-1 font-mono">
                        <p>UTC: {snap.capturedAt}</p>
                        <p>Content SHA-256: {snap.contentHash}</p>
                        {snap.sourceRevision ? <p>Revision / ETag: {snap.sourceRevision}</p> : null}
                        {snap.numericValue ? (
                          <p>
                            Numeric value: {snap.numericValue} {snap.currencyCode ?? ""}
                          </p>
                        ) : null}
                      </div>
                    </details>
                  </article>
                ))}
              </div>
            )
          ) : null}
        </div>
      </section>

      {selectorModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fix-selector-title"
        >
          <div className="w-full max-w-3xl rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2
                id="fix-selector-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                Choose Which Section to Watch
              </h2>
              <button
                type="button"
                onClick={() => setSelectorModalOpen(false)}
                aria-label="Close section picker"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <VisualSelectorPicker
                targetUrl={monitor.canonicalTarget}
                initialSelectorIdentity={pendingSelectorIdentity}
                onSelect={({ selectorIdentity }) => setPendingSelectorIdentity(selectorIdentity)}
              />

              <div className="flex flex-wrap justify-between gap-2 border-t border-[var(--border-subtle)] pt-4">
                <button
                  type="button"
                  disabled={savingSelector}
                  onClick={() => void handleSaveSelectorFix(null)}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-3 text-xs font-medium hover:bg-[var(--bg-hover)]"
                >
                  Watch Whole Page Instead
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectorModalOpen(false)}
                    className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-3 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingSelector || !pendingSelectorIdentity}
                    onClick={() => void handleSaveSelectorFix(pendingSelectorIdentity)}
                    className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                  >
                    {savingSelector ? "Saving..." : "Save Selection and Resume"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {ruleModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-rule-title"
        >
          <div className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-lg">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2
                id="add-rule-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                Add Alert Rule
              </h2>
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                aria-label="Close rule dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateRule(e)} className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="rule-name" className="block text-xs font-medium">
                  Rule name
                </label>
                <input
                  id="rule-name"
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g. Price Drop Alert"
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="rule-type" className="block text-xs font-medium">
                  When should this alert trigger?
                </label>
                <select
                  id="rule-type"
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value as RuleType)}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                >
                  {RULE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.ruleType} value={opt.ruleType}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {RULE_TYPE_OPTIONS.find((opt) => opt.ruleType === ruleType)?.description}
                </p>
              </div>

              {ruleType === "KEYWORD_APPEARS" || ruleType === "KEYWORD_DISAPPEARS" ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="Word or phrase to match"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                    required
                  />
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={caseSensitive}
                      onChange={(e) => setCaseSensitive(e.target.checked)}
                    />
                    <span>Match uppercase and lowercase letters strictly</span>
                  </label>
                </div>
              ) : null}

              {ruleType === "NUMBER_BELOW" || ruleType === "NUMBER_ABOVE" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    placeholder="Threshold, e.g. 80.00"
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                    required
                  />
                  <input
                    type="text"
                    value={resetThreshold}
                    onChange={(e) => setResetThreshold(e.target.value)}
                    placeholder="Optional reset target"
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                  />
                  <select
                    value={semanticType}
                    onChange={(e) => setSemanticType(e.target.value as "price" | "count" | "other")}
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                  >
                    <option value="price">Price</option>
                    <option value="count">Count</option>
                    <option value="other">Number</option>
                  </select>
                  <input
                    type="text"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    placeholder="Currency (USD)"
                    maxLength={3}
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs uppercase"
                  />
                </div>
              ) : null}

              {ruleType === "PRICE_DROP_AMOUNT" || ruleType === "PRICE_DROP_PERCENT" ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    value={ruleType === "PRICE_DROP_AMOUNT" ? minDropAmount : minDropPercent}
                    onChange={(e) =>
                      ruleType === "PRICE_DROP_AMOUNT"
                        ? setMinDropAmount(e.target.value)
                        : setMinDropPercent(e.target.value)
                    }
                    placeholder={ruleType === "PRICE_DROP_AMOUNT" ? "Amount" : "Percent"}
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                    required
                  />
                  <input
                    type="text"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    placeholder="Currency (USD)"
                    maxLength={3}
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs uppercase"
                    required
                  />
                  <select
                    value={referenceMode}
                    onChange={(e) =>
                      setReferenceMode(e.target.value as "previous" | "rolling_high")
                    }
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                  >
                    <option value="previous">Compare vs previous snapshot</option>
                    <option value="rolling_high">Compare vs recent highest price</option>
                  </select>
                </div>
              ) : null}

              {ruleType === "VERSION_INCREASE" ? (
                <select
                  value={versionScheme}
                  onChange={(e) => setVersionScheme(e.target.value as "semver" | "integer")}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                >
                  <option value="semver">Standard version numbers (e.g. 1.2.3)</option>
                  <option value="integer">Whole build numbers (e.g. 20400)</option>
                </select>
              ) : null}

              {ruleType === "GITHUB_NEW_RELEASE" ? (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={includePrereleases}
                    onChange={(e) => setIncludePrereleases(e.target.checked)}
                  />
                  <span>Include pre-release versions</span>
                </label>
              ) : null}

              {ruleType === "GITHUB_PROFILE_FIELD_CHANGED" ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium">Profile fields to watch</p>
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    {GITHUB_PROFILE_FIELD_OPTIONS.map((opt) => (
                      <label key={opt.id} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={profileFields.includes(opt.id)}
                          onChange={(e) =>
                            setProfileFields((prev) =>
                              e.target.checked
                                ? [...prev, opt.id]
                                : prev.filter((item) => item !== opt.id),
                            )
                          }
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label htmlFor="rule-cooldown" className="block text-xs font-medium">
                  Minimum pause between alerts (minutes, optional)
                </label>
                <input
                  id="rule-cooldown"
                  type="number"
                  min={0}
                  max={10080}
                  value={cooldownMinutes}
                  onChange={(e) => setCooldownMinutes(e.target.value)}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs"
                />
              </div>

              {initialChannels.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium">Send alert to</p>
                  <div className="space-y-1.5">
                    {initialChannels.map((ch) => (
                      <label key={ch.id} className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selectedChannelIds.includes(ch.id)}
                          onChange={(e) =>
                            setSelectedChannelIds((prev) =>
                              e.target.checked
                                ? [...prev, ch.id]
                                : prev.filter((id) => id !== ch.id),
                            )
                          }
                        />
                        <span>{ch.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              {ruleFormError ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
                >
                  {ruleFormError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-3 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {savingRule ? "Saving..." : "Save Alert Rule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </main>
  );
}
