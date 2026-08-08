// SPDX-License-Identifier: Apache-2.0
"use client";

import type { RuleType, SelectorIdentity, SourceType } from "@watchweft/core";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Info, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { VisualSelectorPicker } from "@/components/visual-selector-picker";
import { FREQUENCY_PRESETS, SOURCE_DESCRIPTORS } from "@/lib/ui-labels";

interface CreateMonitorWizardProps {
  open: boolean;
  minIntervalSeconds: number;
  onClose: () => void;
  onCreated: (monitorId: string) => Promise<void> | void;
}

const SOURCE_ORDER: SourceType[] = [
  "WEB_STATIC",
  "GITHUB_REPOSITORY",
  "GITHUB_PROFILE",
  "APP_APPLE_STORE",
  "APP_FDROID",
  "APP_GOOGLE_PLAY_EXPERIMENTAL",
  "WEB_PLAYWRIGHT",
];

type StarterRuleChoice =
  | "NONE"
  | "ANY_TEXT_CHANGE"
  | "KEYWORD_APPEARS"
  | "PRICE_DROP_AMOUNT"
  | "STOCK_AVAILABLE"
  | "VERSION_INCREASE"
  | "GITHUB_NEW_RELEASE"
  | "GITHUB_REPOSITORY_CREATED"
  | "GITHUB_PROFILE_FIELD_CHANGED";

export function CreateMonitorWizard({
  open,
  minIntervalSeconds,
  onClose,
  onCreated,
}: CreateMonitorWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sourceType, setSourceType] = useState<SourceType>("WEB_STATIC");
  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [storeCountry, setStoreCountry] = useState("us");
  const [includePrereleases, setIncludePrereleases] = useState(false);
  const [includePublicEvents, setIncludePublicEvents] = useState(false);

  const [selectionMode, setSelectionMode] = useState<"whole" | "part">("whole");
  const [selectorIdentity, setSelectorIdentity] = useState<SelectorIdentity | null>(null);
  const [selectedSampleText, setSelectedSampleText] = useState("");
  const [manualCssSelector, setManualCssSelector] = useState("");

  const availablePresets = FREQUENCY_PRESETS.filter((p) => p.seconds >= minIntervalSeconds);
  const defaultInterval =
    availablePresets[1]?.seconds ??
    availablePresets[0]?.seconds ??
    Math.max(minIntervalSeconds, 1800);
  const [intervalSeconds, setIntervalSeconds] = useState<number>(defaultInterval);

  const [starterRule, setStarterRule] = useState<StarterRuleChoice>("ANY_TEXT_CHANGE");
  const [keywordText, setKeywordText] = useState("");
  const [priceDropAmount, setPriceDropAmount] = useState("10.00");
  const [priceCurrency, setPriceCurrency] = useState("USD");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return null;
  }

  const descriptor = SOURCE_DESCRIPTORS[sourceType];

  function handleSelectSource(nextSource: SourceType): void {
    setSourceType(nextSource);
    setError(null);
    const nextDefault = SOURCE_DESCRIPTORS[nextSource].defaultRuleType;
    if (
      nextDefault === "ANY_TEXT_CHANGE" ||
      nextDefault === "VERSION_INCREASE" ||
      nextDefault === "GITHUB_NEW_RELEASE" ||
      nextDefault === "GITHUB_PROFILE_FIELD_CHANGED"
    ) {
      setStarterRule(nextDefault);
    } else {
      setStarterRule("ANY_TEXT_CHANGE");
    }
    if (!SOURCE_DESCRIPTORS[nextSource].supportsVisualPicker) {
      setSelectionMode("whole");
      setSelectorIdentity(null);
      setManualCssSelector("");
    }
  }

  function handleNextFromStep1(): void {
    setError(null);
    if (!name.trim()) {
      setError("Give this monitor a clear display name.");
      return;
    }
    if (!targetUrl.trim()) {
      setError(`Enter a ${descriptor.targetLabel.toLowerCase()} to watch.`);
      return;
    }
    setStep(2);
  }

  function buildAdapterConfig(): Record<string, unknown> {
    const config: Record<string, unknown> = {};
    if (descriptor.supportsVisualPicker && selectionMode === "part") {
      if (selectorIdentity) {
        config.selectorIdentity = selectorIdentity;
      } else if (manualCssSelector.trim()) {
        config.cssSelector = manualCssSelector.trim();
      }
    }
    if (sourceType === "APP_APPLE_STORE" || sourceType === "APP_GOOGLE_PLAY_EXPERIMENTAL") {
      config.country = storeCountry;
    }
    if (sourceType === "GITHUB_REPOSITORY") {
      config.includePrereleases = includePrereleases;
    }
    if (sourceType === "GITHUB_PROFILE") {
      config.includeRecentRepos = true;
      config.includePublicEvents = includePublicEvents;
    }
    return config;
  }

  function buildStarterRuleRequest(): {
    name: string;
    ruleType: RuleType;
    config: Record<string, unknown>;
  } | null {
    switch (starterRule) {
      case "NONE":
        return null;
      case "ANY_TEXT_CHANGE":
        return { name: "Notify on any change", ruleType: "ANY_TEXT_CHANGE", config: {} };
      case "KEYWORD_APPEARS":
        return {
          name: `When "${keywordText.trim()}" appears`,
          ruleType: "KEYWORD_APPEARS",
          config: { keyword: keywordText.trim(), caseSensitive: false },
        };
      case "PRICE_DROP_AMOUNT":
        return {
          name: `Price drop of ${priceDropAmount.trim()} ${priceCurrency.trim().toUpperCase()}`,
          ruleType: "PRICE_DROP_AMOUNT",
          config: {
            minDropAmount: priceDropAmount.trim(),
            currencyCode: priceCurrency.trim().toUpperCase(),
            referenceMode: "previous",
          },
        };
      case "STOCK_AVAILABLE":
        return { name: "Back in stock alert", ruleType: "STOCK_AVAILABLE", config: {} };
      case "VERSION_INCREASE":
        return {
          name: "New version update",
          ruleType: "VERSION_INCREASE",
          config: { scheme: sourceType === "APP_FDROID" ? "integer" : "semver" },
        };
      case "GITHUB_NEW_RELEASE":
        return {
          name: "New release published",
          ruleType: "GITHUB_NEW_RELEASE",
          config: { includePrereleases },
        };
      case "GITHUB_REPOSITORY_CREATED":
        return {
          name: "New public repository created",
          ruleType: "GITHUB_REPOSITORY_CREATED",
          config: {},
        };
      case "GITHUB_PROFILE_FIELD_CHANGED":
        return {
          name: "Public profile details changed",
          ruleType: "GITHUB_PROFILE_FIELD_CHANGED",
          config: { fields: ["bio", "company", "location", "blog"] },
        };
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    if (starterRule === "KEYWORD_APPEARS" && !keywordText.trim()) {
      setError("Enter the word or phrase that should trigger this alert.");
      return;
    }

    setSubmitting(true);
    try {
      const monitorResponse = await fetch("/api/monitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          sourceType,
          targetUrl: targetUrl.trim(),
          intervalSeconds,
          status: "ACTIVE",
          ...(descriptor.supportsVisualPicker && selectionMode === "part" && selectorIdentity
            ? { selectorIdentity }
            : {}),
          adapterConfig: buildAdapterConfig(),
        }),
      });

      const monitorPayload = (await monitorResponse.json()) as {
        monitor?: { id: string };
        error?: { message?: string; issues?: Array<{ message: string }> };
      };

      if (!monitorResponse.ok || !monitorPayload.monitor) {
        const firstIssue = monitorPayload.error?.issues?.[0]?.message;
        setError(firstIssue ?? monitorPayload.error?.message ?? "Could not create monitor.");
        return;
      }

      const createdMonitorId = monitorPayload.monitor.id;
      const starterRulePayload = buildStarterRuleRequest();
      if (starterRulePayload) {
        const ruleResponse = await fetch(`/api/monitors/${createdMonitorId}/rules`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(starterRulePayload),
        });
        if (!ruleResponse.ok) {
          const ruleErr = (await ruleResponse.json()) as {
            error?: { message?: string };
          };
          setError(
            `Monitor was created, but the starter alert rule could not be saved: ${
              ruleErr.error?.message ?? "check rule settings on the monitor page."
            }`,
          );
          await onCreated(createdMonitorId);
          return;
        }
      }

      await onCreated(createdMonitorId);
      onClose();
    } catch {
      setError("Network error while creating your monitor.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-wizard-title"
    >
      <div className="w-full max-w-3xl rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <p className="text-xs font-semibold text-[var(--accent-primary)]">Step {step} of 3</p>
            <h2
              id="create-wizard-title"
              className="mt-0.5 text-base font-semibold text-[var(--text-primary)]"
            >
              {step === 1
                ? "What do you want to watch?"
                : step === 2
                  ? "Which part should WatchWeft check?"
                  : "How often should it check, and when to alert?"}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close monitor wizard"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-5">
          {step === 1 ? (
            <>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {SOURCE_ORDER.map((type) => {
                  const item = SOURCE_DESCRIPTORS[type];
                  const active = sourceType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleSelectSource(type)}
                      className={`rounded-[var(--radius-md)] border p-3 text-left transition-colors ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-subtle)]/30"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-default)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {item.label}
                        </span>
                        {item.badgeText ? (
                          <span className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                            {item.badgeText}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[11px] leading-4 text-[var(--text-secondary)]">
                        {item.shortDescription}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="wizard-monitor-name"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Display name
                  </label>
                  <input
                    id="wizard-monitor-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Winter Jacket Price or Next.js Releases"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="wizard-target-input"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    {descriptor.targetLabel}
                  </label>
                  <input
                    id="wizard-target-input"
                    type="text"
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder={descriptor.targetPlaceholder}
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                    required
                  />
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {descriptor.targetHelp}
                  </p>
                </div>
              </div>

              {sourceType === "APP_APPLE_STORE" || sourceType === "APP_GOOGLE_PLAY_EXPERIMENTAL" ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="wizard-store-country"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Storefront region
                  </label>
                  <select
                    id="wizard-store-country"
                    value={storeCountry}
                    onChange={(e) => setStoreCountry(e.target.value)}
                    className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                  >
                    <option value="us">United States (us)</option>
                    <option value="gb">United Kingdom (gb)</option>
                    <option value="ca">Canada (ca)</option>
                    <option value="de">Germany (de)</option>
                    <option value="fr">France (fr)</option>
                    <option value="au">Australia (au)</option>
                    <option value="jp">Japan (jp)</option>
                    <option value="in">India (in)</option>
                  </select>
                </div>
              ) : null}

              {sourceType === "GITHUB_REPOSITORY" ? (
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={includePrereleases}
                    onChange={(e) => setIncludePrereleases(e.target.checked)}
                  />
                  <span>Also notify on pre-release versions (beta or release candidates)</span>
                </label>
              ) : null}

              {sourceType === "GITHUB_PROFILE" ? (
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={includePublicEvents}
                    onChange={(e) => setIncludePublicEvents(e.target.checked)}
                  />
                  <span>
                    Include recent public GitHub events (limited upstream feed; delayed or
                    incomplete)
                  </span>
                </label>
              ) : null}
            </>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              {descriptor.supportsVisualPicker ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectionMode("whole");
                        setSelectorIdentity(null);
                        setManualCssSelector("");
                      }}
                      className={`rounded-[var(--radius-md)] border p-3.5 text-left ${
                        selectionMode === "whole"
                          ? "border-[var(--accent-primary)] bg-[var(--accent-subtle)]/30"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                      }`}
                    >
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Watch the whole page
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        Simplest choice. Compares the main readable text across the entire page.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectionMode("part")}
                      className={`rounded-[var(--radius-md)] border p-3.5 text-left ${
                        selectionMode === "part"
                          ? "border-[var(--accent-primary)] bg-[var(--accent-subtle)]/30"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                      }`}
                    >
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Pick a specific part of the page
                      </p>
                      <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                        Load a safe preview and click a price, stock badge, or heading to ignore
                        unrelated page edits.
                      </p>
                    </button>
                  </div>

                  {selectionMode === "part" ? (
                    <div className="space-y-3">
                      <VisualSelectorPicker
                        targetUrl={targetUrl}
                        initialSelectorIdentity={selectorIdentity}
                        onSelect={({ selectorIdentity: next, extractedTextSample }) => {
                          setSelectorIdentity(next);
                          setSelectedSampleText(extractedTextSample);
                          if (next?.primarySelector) {
                            setManualCssSelector(next.primarySelector);
                          }
                        }}
                      />

                      {selectorIdentity ? (
                        <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-3 text-xs text-[var(--status-ok-text)]">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <div>
                            <p className="font-semibold">Selected area ready</p>
                            {selectedSampleText ? (
                              <p className="mt-0.5 line-clamp-2 text-[11px]">
                                Captured text preview: &ldquo;{selectedSampleText}&rdquo;
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      <details className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                        <summary className="cursor-pointer font-medium text-[var(--text-secondary)]">
                          Advanced: enter a CSS selector manually
                        </summary>
                        <div className="mt-2 space-y-1.5">
                          <input
                            type="text"
                            value={manualCssSelector}
                            onChange={(e) => {
                              setManualCssSelector(e.target.value);
                              setSelectorIdentity(null);
                            }}
                            placeholder='e.g. [data-testid="price"]'
                            className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 font-mono text-xs text-[var(--text-primary)]"
                          />
                        </div>
                      </details>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <div className="flex items-start gap-2.5">
                    <Info
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Structured fields are tracked automatically
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        Because you selected <strong>{descriptor.label}</strong>, WatchWeft extracts
                        official structured fields directly without needing manual page selection.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">Check frequency</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(availablePresets.length > 0
                    ? availablePresets
                    : [
                        {
                          label: `Every ${minIntervalSeconds}s`,
                          seconds: minIntervalSeconds,
                          hint: "Minimum allowed schedule",
                        },
                      ]
                  ).map((preset) => (
                    <button
                      key={preset.seconds}
                      type="button"
                      onClick={() => setIntervalSeconds(preset.seconds)}
                      className={`rounded-[var(--radius-md)] border p-3 text-left ${
                        intervalSeconds === preset.seconds
                          ? "border-[var(--accent-primary)] bg-[var(--accent-subtle)]/30"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                      }`}
                    >
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        {preset.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {preset.hint}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="wizard-starter-rule"
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  When should WatchWeft notify you?
                </label>
                <select
                  id="wizard-starter-rule"
                  value={starterRule}
                  onChange={(e) => setStarterRule(e.target.value as StarterRuleChoice)}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="ANY_TEXT_CHANGE">Any time watched content changes</option>
                  <option value="KEYWORD_APPEARS">When a specific word or phrase appears</option>
                  <option value="PRICE_DROP_AMOUNT">When a price drops by a specific amount</option>
                  <option value="STOCK_AVAILABLE">When an item comes back in stock</option>
                  <option value="VERSION_INCREASE">When an app or release version increases</option>
                  {sourceType === "GITHUB_REPOSITORY" ? (
                    <option value="GITHUB_NEW_RELEASE">
                      When a new GitHub release is published
                    </option>
                  ) : null}
                  {sourceType === "GITHUB_PROFILE" ? (
                    <>
                      <option value="GITHUB_REPOSITORY_CREATED">
                        When a new public repository is created
                      </option>
                      <option value="GITHUB_PROFILE_FIELD_CHANGED">
                        When profile details change
                      </option>
                    </>
                  ) : null}
                  <option value="NONE">Do not create an alert rule yet</option>
                </select>

                {starterRule === "KEYWORD_APPEARS" ? (
                  <input
                    type="text"
                    value={keywordText}
                    onChange={(e) => setKeywordText(e.target.value)}
                    placeholder="Word or phrase, e.g. In stock"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                  />
                ) : null}

                {starterRule === "PRICE_DROP_AMOUNT" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      value={priceDropAmount}
                      onChange={(e) => setPriceDropAmount(e.target.value)}
                      placeholder="Drop amount, e.g. 10.00"
                      className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                    />
                    <input
                      type="text"
                      value={priceCurrency}
                      onChange={(e) => setPriceCurrency(e.target.value)}
                      placeholder="Currency, e.g. USD"
                      maxLength={3}
                      className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs uppercase text-[var(--text-primary)]"
                    />
                  </div>
                ) : null}
              </div>

              <div
                role="note"
                className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] p-3 text-xs text-[var(--text-secondary)]"
              >
                <Info
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>
                  Your first check saves a starting snapshot and will not send an alert. Alerts
                  start triggering on future checks whenever your rule condition becomes true.
                </span>
              </div>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <div>
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(step === 3 ? 2 : 1);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
              )}
            </div>

            <div>
              {step === 1 ? (
                <button
                  type="button"
                  onClick={handleNextFromStep1}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : step === 2 ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(3);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-9 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {submitting ? "Creating monitor..." : "Save and Start Watching"}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
