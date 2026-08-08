// SPDX-License-Identifier: Apache-2.0
"use client";

import type { SelectorIdentity } from "@watchweft/core";
import { validatePreviewPostMessage } from "@watchweft/security/preview-client";
import { AlertCircle, CheckCircle2, Eye, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

interface SelectorTestSummary {
  status: "MATCHED" | "FALLBACK_MATCHED" | "NOT_FOUND" | "AMBIGUOUS" | "INVALID_SELECTOR";
  matchCount: number;
  resolvedSelector: string | null;
  extractedText: string;
  confidence: number;
  warnings: string[];
}

interface PreviewResponsePayload {
  finalUrl: string;
  title: string | null;
  nonce: string;
  previewHtml: string;
  fullTextSample: string;
  selectorTestResult: SelectorTestSummary | null;
  warnings: string[];
}

interface VisualSelectorPickerProps {
  targetUrl: string;
  initialSelectorIdentity?: SelectorIdentity | null;
  onSelect: (selection: {
    selectorIdentity: SelectorIdentity | null;
    extractedTextSample: string;
  }) => void;
}

export function VisualSelectorPicker({
  targetUrl,
  initialSelectorIdentity = null,
  onSelect,
}: VisualSelectorPickerProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponsePayload | null>(null);
  const [selectedIdentity, setSelectedIdentity] = useState<SelectorIdentity | null>(
    initialSelectorIdentity,
  );
  const [selectedSample, setSelectedSample] = useState<string>(
    initialSelectorIdentity?.savedTextSample ?? "",
  );
  const [manualSelector, setManualSelector] = useState<string>(
    initialSelectorIdentity?.primarySelector ?? "",
  );
  const [testResult, setTestResult] = useState<SelectorTestSummary | null>(null);
  const [iframeReady, setIframeReady] = useState(false);

  const loadPreview = useCallback(async () => {
    const trimmed = targetUrl.trim();
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
      setError("Enter a complete web address starting with https:// first.");
      return;
    }

    setLoading(true);
    setError(null);
    setIframeReady(false);
    try {
      const response = await fetch("/api/previews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: trimmed,
          ...(selectedIdentity ? { selectorIdentity: selectedIdentity } : {}),
        }),
      });
      const data = (await response.json()) as PreviewResponsePayload & {
        error?: { message?: string };
      };
      if (!response.ok || !data.previewHtml || !data.nonce) {
        setError(data.error?.message ?? "Unable to load a preview for this page.");
        return;
      }
      setPreview(data);
      setTestResult(data.selectorTestResult);
    } catch {
      setError("Network error while loading the page preview.");
    } finally {
      setLoading(false);
    }
  }, [selectedIdentity, targetUrl]);

  useEffect(() => {
    if (!preview?.nonce) {
      return;
    }

    function handleMessage(event: MessageEvent): void {
      const currentPreview = preview;
      if (!currentPreview) {
        return;
      }
      const checked = validatePreviewPostMessage({
        eventSource: event.source,
        expectedWindow: iframeRef.current?.contentWindow ?? null,
        expectedNonce: currentPreview.nonce,
        rawData: event.data,
      });
      if (!checked.ok) {
        return;
      }

      if (checked.message.type === "WATCHWEFT_PREVIEW_READY") {
        setIframeReady(true);
        return;
      }

      if (checked.message.type === "WATCHWEFT_ELEMENT_SELECTED") {
        const nextIdentity = checked.message.selectorIdentity;
        const sample = checked.message.textSample;
        setSelectedIdentity(nextIdentity);
        setManualSelector(nextIdentity.primarySelector);
        setSelectedSample(sample);
        setTestResult({
          status: checked.message.matchCount === 1 ? "MATCHED" : "AMBIGUOUS",
          matchCount: checked.message.matchCount,
          resolvedSelector: nextIdentity.primarySelector,
          extractedText: sample,
          confidence: nextIdentity.confidenceAtCreation,
          warnings: [],
        });
        onSelect({
          selectorIdentity: nextIdentity,
          extractedTextSample: sample,
        });
      }
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [onSelect, preview]);

  async function handleTestManualSelector(): Promise<void> {
    const trimmedSelector = manualSelector.trim();
    if (!trimmedSelector) {
      setSelectedIdentity(null);
      setTestResult(null);
      onSelect({ selectorIdentity: null, extractedTextSample: preview?.fullTextSample ?? "" });
      return;
    }

    setTesting(true);
    setError(null);
    try {
      const response = await fetch("/api/previews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUrl: targetUrl.trim(),
          cssSelector: trimmedSelector,
        }),
      });
      const data = (await response.json()) as PreviewResponsePayload & {
        error?: { message?: string };
      };
      if (!response.ok) {
        setError(data.error?.message ?? "Failed to test this selection.");
        return;
      }

      const result = data.selectorTestResult;
      setTestResult(result);
      if (result && (result.status === "MATCHED" || result.status === "FALLBACK_MATCHED")) {
        const identity: SelectorIdentity = {
          primarySelector: trimmedSelector,
          fallbackSelectors: [],
          tagName: selectedIdentity?.tagName ?? "span",
          stableAttributes: selectedIdentity?.stableAttributes ?? {},
          savedTextSample: result.extractedText.slice(0, 500),
          confidenceAtCreation: result.confidence,
          selectorVersion: 1,
        };
        setSelectedIdentity(identity);
        setSelectedSample(result.extractedText);
        onSelect({ selectorIdentity: identity, extractedTextSample: result.extractedText });
      }
    } catch {
      setError("Network error while testing selection.");
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-recessed)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Pick a section of the page (optional)
          </h3>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Load a safe text preview, then click any price, version, or headline you want to watch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadPreview()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            {loading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            )}
            <span>
              {loading ? "Loading preview..." : preview ? "Reload preview" : "Load preview"}
            </span>
          </button>

          {selectedIdentity ? (
            <button
              type="button"
              onClick={() => {
                setSelectedIdentity(null);
                setManualSelector("");
                setSelectedSample("");
                setTestResult(null);
                onSelect({
                  selectorIdentity: null,
                  extractedTextSample: preview?.fullTextSample ?? "",
                });
              }}
              className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Watch whole page instead
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {preview ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              {iframeReady
                ? "Click any section below to select it. Links will not open."
                : "Preparing isolated preview..."}
            </span>
            <span>Keyboard: arrow keys move, Enter selects.</span>
          </div>

          <iframe
            ref={iframeRef}
            title="Isolated page preview for selecting content"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={preview.previewHtml}
            className="h-72 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-white"
          />

          <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {selectedIdentity ? "Selected text preview" : "Whole page preview"}
              </span>
              {testResult ? (
                <span
                  className={
                    testResult.status === "MATCHED" || testResult.status === "FALLBACK_MATCHED"
                      ? "inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2 py-0.5 text-[11px] text-[var(--status-ok-text)]"
                      : "inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2 py-0.5 text-[11px] text-[var(--status-warn-text)]"
                  }
                >
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {testResult.status === "MATCHED"
                      ? "Matched 1 exact section"
                      : testResult.status === "FALLBACK_MATCHED"
                        ? "Matched backup selector"
                        : testResult.status === "AMBIGUOUS"
                          ? `Matched ${testResult.matchCount} sections (pick a more specific area)`
                          : "Could not find this section on the page"}
                  </span>
                </span>
              ) : null}
            </div>

            <p className="max-h-20 overflow-y-auto rounded bg-[var(--bg-recessed)] px-2.5 py-2 font-mono text-[11px] text-[var(--text-primary)]">
              {(selectedSample || preview.fullTextSample || "No visible text extracted.").slice(
                0,
                320,
              )}
            </p>

            <details className="text-[11px] text-[var(--text-secondary)]">
              <summary className="cursor-pointer font-medium hover:text-[var(--text-primary)]">
                Edit CSS selector manually
              </summary>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={manualSelector}
                  onChange={(e) => setManualSelector(e.target.value)}
                  placeholder="e.g. [data-testid='price']"
                  aria-label="Manual CSS selector"
                  className="h-8 flex-1 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={() => void handleTestManualSelector()}
                  disabled={testing}
                  className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
                >
                  {testing ? "Testing..." : "Test selection"}
                </button>
              </div>
            </details>
          </div>
        </div>
      ) : null}
    </div>
  );
}
