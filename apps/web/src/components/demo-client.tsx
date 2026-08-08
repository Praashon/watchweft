// SPDX-License-Identifier: Apache-2.0
"use client";

import { ArrowRight, Bell, CheckCircle2, FileDiff, Info, Play, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { DemoMonitorFixture } from "@/lib/demo-fixtures";

interface DemoClientProps {
  fixtures: DemoMonitorFixture[];
}

export function DemoClient({ fixtures }: DemoClientProps) {
  const [selectedId, setSelectedId] = useState<string>(fixtures[0]?.id ?? "");
  const [simulatedChangedIds, setSimulatedChangedIds] = useState<Record<string, boolean>>({});

  const activeFixture = fixtures.find((item) => item.id === selectedId) ?? fixtures[0];
  if (!activeFixture) {
    return null;
  }

  const hasSimulatedChange = Boolean(simulatedChangedIds[activeFixture.id]);

  function toggleSimulation(): void {
    if (!activeFixture) {
      return;
    }
    setSimulatedChangedIds((prev) => ({
      ...prev,
      [activeFixture.id]: !prev[activeFixture.id],
    }));
  }

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div
        role="note"
        className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3"
      >
        <div className="flex items-start gap-2.5">
          <Info
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Sample Data Interactive Walkthrough
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              This demo runs locally using built-in sample data and never makes live external
              requests. Switch examples below and simulate a change to see how baselines, diffs, and
              rule alerts work.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-text-on)] transition-colors hover:bg-[var(--accent-hover)]"
        >
          <span>Create a Real Monitor</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <section aria-label="Sample monitor selection" className="grid gap-3 md:grid-cols-3">
        {fixtures.map((item) => {
          const isSelected = item.id === activeFixture.id;
          const isChanged = Boolean(simulatedChangedIds[item.id]);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={`rounded-[var(--radius-lg)] border p-4 text-left transition-colors ${
                isSelected
                  ? "border-[var(--accent-primary)] bg-[var(--bg-surface)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-recessed)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  Sample Data: {item.sourceLabel}
                </span>
                <span
                  className={`rounded-[var(--radius-sm)] px-2 py-0.5 text-[11px] font-semibold ${
                    isChanged
                      ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)]"
                      : "bg-[var(--bg-recessed)] text-[var(--text-secondary)]"
                  }`}
                >
                  {isChanged ? "Change simulated" : "Baseline saved"}
                </span>
              </div>
              <p className="mt-2.5 text-sm font-semibold text-[var(--text-primary)]">{item.name}</p>
              <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
                {item.targetDisplay}
              </p>
            </button>
          );
        })}
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-recessed)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                Sample Data
              </span>
              <span className="text-xs text-[var(--text-secondary)]">
                {activeFixture.intervalLabel}
              </span>
            </div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              {activeFixture.name}
            </h1>
            <p className="font-mono text-xs text-[var(--text-secondary)]">
              {activeFixture.targetDisplay}
            </p>
          </div>

          <button
            type="button"
            onClick={toggleSimulation}
            className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            {hasSimulatedChange ? (
              <>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset to First Snapshot</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Simulate Next Check (Change Found)</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Step 1: Starting Snapshot (Baseline)
              </h2>
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Observed {activeFixture.baselineSnapshot.capturedAt}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              The very first capture records a baseline only. No alerts are sent on the first check.
            </p>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-xs leading-5 text-[var(--text-primary)]">
              {activeFixture.baselineSnapshot.contentText}
            </pre>
          </div>

          <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {hasSimulatedChange
                  ? "Step 2: What Changed on the Next Check"
                  : "Step 2: Waiting for Next Check"}
              </h2>
              {hasSimulatedChange ? (
                <span className="text-xs font-medium text-[var(--accent-primary)]">
                  Observed {activeFixture.updatedSnapshot.capturedAt}
                </span>
              ) : null}
            </div>

            {!hasSimulatedChange ? (
              <div className="flex min-h-[120px] flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-center">
                <FileDiff className="h-5 w-5 text-[var(--text-secondary)]" aria-hidden="true" />
                <p className="mt-2 text-xs text-[var(--text-secondary)]">
                  Click &ldquo;Simulate Next Check (Change Found)&rdquo; above to preview how
                  WatchWeft compares snapshots and decides whether to alert you.
                </p>
              </div>
            ) : (
              <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <p className="text-xs font-medium text-[var(--text-secondary)]">
                  Summary: {activeFixture.diff.summary}
                </p>
                <div className="space-y-1 font-mono text-xs leading-5">
                  {activeFixture.diff.segments.map((segment, index) => (
                    <div
                      key={`${segment.kind}-${index}`}
                      className={
                        segment.kind === "removed"
                          ? "rounded bg-[var(--diff-removed-bg)] px-2 py-0.5 text-[var(--diff-removed-text)]"
                          : segment.kind === "added"
                            ? "rounded bg-[var(--diff-added-bg)] px-2 py-0.5 text-[var(--diff-added-text)]"
                            : "px-2 py-0.5 text-[var(--text-secondary)]"
                      }
                    >
                      <span className="mr-2 select-none font-semibold">
                        {segment.kind === "removed" ? "-" : segment.kind === "added" ? "+" : " "}
                      </span>
                      <span>{segment.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Alert Rule Configured
              </h2>
            </div>
            <p className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
              {activeFixture.rule.name}
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {activeFixture.rule.plainSummary}
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              Frequency guardrail: {activeFixture.rule.cooldownLabel}
            </p>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Notification Outcome
              </h2>
            </div>
            {hasSimulatedChange ? (
              <div className="mt-2 space-y-1">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {activeFixture.sampleDelivery.summary}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Destination: {activeFixture.sampleDelivery.channelLabel} (
                  {activeFixture.sampleDelivery.deliveryStatus})
                </p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--text-secondary)]">
                Waiting for a matching change. Only state transitions trigger notifications.
              </p>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
