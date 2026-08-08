// SPDX-License-Identifier: Apache-2.0
"use client";

import { AlertTriangle, CheckCircle2, Download, Globe } from "lucide-react";
import { useState, type FormEvent } from "react";
import { COMMON_TIMEZONES } from "@/lib/ui-labels";

interface AccountProfileProps {
  profile: {
    id: string;
    email: string | null;
    displayName: string | null;
    timezone: string;
    createdAt: string;
  };
}

export function AccountSettingsClient({ profile }: AccountProfileProps) {
  const [timezoneInput, setTimezoneInput] = useState(profile.timezone || "UTC");
  const [savingTimezone, setSavingTimezone] = useState(false);
  const [timezoneFeedback, setTimezoneFeedback] = useState<string | null>(null);
  const [timezoneError, setTimezoneError] = useState<string | null>(null);

  const [confirmInput, setConfirmInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletedResult, setDeletedResult] = useState<{ deletedMonitorCount: number } | null>(null);

  const canDelete = confirmInput.trim() === "DELETE" && !submitting && deletedResult === null;
  const timezoneChoices = COMMON_TIMEZONES.includes(timezoneInput)
    ? COMMON_TIMEZONES
    : [timezoneInput, ...COMMON_TIMEZONES];

  function handleDetectTimezone(): void {
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) {
        setTimezoneInput(detected);
        setTimezoneFeedback(null);
        setTimezoneError(null);
      }
    } catch {
      setTimezoneError("Your browser did not provide a timezone automatically.");
    }
  }

  async function handleSaveTimezone(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSavingTimezone(true);
    setTimezoneFeedback(null);
    setTimezoneError(null);

    try {
      const response = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: timezoneInput.trim() }),
      });
      const payload = (await response.json()) as {
        account?: { timezone: string };
        error?: { message?: string };
      };
      if (!response.ok || !payload.account) {
        setTimezoneError(payload.error?.message ?? "Could not update timezone.");
        return;
      }
      setTimezoneInput(payload.account.timezone);
      setTimezoneFeedback(`Display timezone updated to ${payload.account.timezone}.`);
    } catch {
      setTimezoneError("Network error while saving timezone.");
    } finally {
      setSavingTimezone(false);
    }
  }

  async function handleAccountDelete(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canDelete) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
      });
      const payload = (await response.json()) as {
        deletedMonitorCount?: number;
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "Failed to delete account data.");
        return;
      }

      setDeletedResult({
        deletedMonitorCount: payload.deletedMonitorCount ?? 0,
      });
    } catch {
      setError("Network error while deleting account data.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main id="main-content" className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
          Account Settings
        </h1>
        <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
          Manage your display timezone, download a copy of your monitoring history, or remove your
          account.
        </p>
      </div>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Your Profile</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Name</dt>
            <dd className="mt-1 text-xs font-medium text-[var(--text-primary)]">
              {profile.displayName ?? "Not provided"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--text-muted)]">Email</dt>
            <dd className="mt-1 text-xs font-medium text-[var(--text-primary)]">
              {profile.email ?? "Not provided"}
            </dd>
          </div>
        </dl>

        <details className="mt-4 text-xs text-[var(--text-secondary)]">
          <summary className="cursor-pointer font-medium hover:text-[var(--text-primary)]">
            Technical details
          </summary>
          <p className="mt-2 font-mono text-[11px]">Account ID: {profile.id}</p>
        </details>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Display Timezone</h2>
        </div>
        <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
          WatchWeft stores every check time in UTC and converts timestamps to this timezone across
          your monitor timelines.
        </p>

        <form onSubmit={(e) => void handleSaveTimezone(e)} className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="timezone-select" className="sr-only">
              Display timezone
            </label>
            <select
              id="timezone-select"
              value={timezoneInput}
              onChange={(e) => setTimezoneInput(e.target.value)}
              className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
            >
              {timezoneChoices.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleDetectTimezone}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              Use Browser Timezone
            </button>

            <button
              type="submit"
              disabled={savingTimezone}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {savingTimezone ? "Saving..." : "Save Timezone"}
            </button>
          </div>

          {timezoneError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
            >
              {timezoneError}
            </div>
          ) : null}

          {timezoneFeedback ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3 py-2 text-xs text-[var(--status-ok-text)]"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{timezoneFeedback}</span>
            </div>
          ) : null}
        </form>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-lg space-y-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Download Your Data</h2>
            <p className="text-xs leading-5 text-[var(--text-secondary)]">
              Export your monitors, alert rules, snapshots, and change timeline as a JSON file. For
              security, encrypted webhook URLs, bot tokens, and keys are excluded from the export.
            </p>
          </div>
          <a
            href="/api/account/export"
            download="watchweft-export.json"
            className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Download my data (JSON)</span>
          </a>
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--status-error-border)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-center gap-2 text-[var(--status-error-text)]">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <h2 className="text-sm font-semibold">Delete Account and Monitoring Data</h2>
        </div>

        <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
          This permanently deletes all monitors, saved snapshots, rules, and notification channels
          in your workspace and closes your WatchWeft account.
        </p>

        {deletedResult ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-[var(--radius-md)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-3 text-xs text-[var(--status-ok-text)]"
          >
            Account deleted and {deletedResult.deletedMonitorCount} monitors removed. Please sign
            out of your session before closing this window.
          </div>
        ) : (
          <form onSubmit={(e) => void handleAccountDelete(e)} className="mt-4 space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="confirm-delete-account"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Type <code className="font-mono">DELETE</code> to confirm
              </label>
              <input
                id="confirm-delete-account"
                type="text"
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                placeholder="DELETE"
                className="h-9 w-full max-w-xs rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>

            {error ? (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
              >
                {error}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={!canDelete}
              className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {submitting ? "Deleting..." : "Delete Account Data"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
