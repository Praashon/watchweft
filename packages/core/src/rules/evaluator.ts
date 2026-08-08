// SPDX-License-Identifier: Apache-2.0
import { sha256Hex } from "../normalization/hash.js";
import {
  compareDecimals,
  extractNumericObservation,
  meetsPercentDrop,
  subtractDecimals,
} from "./decimal.js";
import {
  AnyTextChangeConfigSchema,
  GithubNewReleaseConfigSchema,
  GithubProfileFieldChangedConfigSchema,
  GithubRepositoryCreatedConfigSchema,
  KeywordRuleConfigSchema,
  NumberThresholdConfigSchema,
  parseRuleState,
  PriceDropAmountConfigSchema,
  PriceDropPercentConfigSchema,
  StockAvailableConfigSchema,
  VersionIncreaseConfigSchema,
  type RuleState,
  type RuleType,
} from "./schemas.js";
import { compareVersions, parseComparableVersion } from "./version.js";

export interface RuleSnapshotInput {
  id: string;
  contentText: string;
  contentHash: string;
  numericValue?: string | null;
  currencyCode?: string | null;
  structuredData?: Record<string, unknown>;
}

export type RuleEvaluationOutcome =
  | "FIRED"
  | "NOT_MATCHED"
  | "MUTED_COOLDOWN"
  | "MUTED_DISARMED"
  | "MUTED_DUPLICATE"
  | "WARNING_UNCOMPARABLE";

export interface EvaluateRuleInput {
  monitorId: string;
  ruleId: string;
  ruleType: RuleType;
  config: unknown;
  state: unknown;
  cooldownSeconds: number;
  cooldownUntil: Date | null;
  lastTransitionKey: string | null;
  previousSnapshot: RuleSnapshotInput;
  currentSnapshot: RuleSnapshotInput;
  evaluatedAt: Date;
}

export interface EvaluateRuleResult {
  outcome: RuleEvaluationOutcome;
  transitionKey: string | null;
  summary: string;
  details: Record<string, unknown>;
  nextState: RuleState;
  nextCooldownUntil: Date | null;
}

function buildTransitionKey(parts: Array<string | number | null | undefined>): string {
  return sha256Hex(parts.map((part) => String(part ?? "")).join(":"));
}

function containsKeyword(text: string, keyword: string, caseSensitive: boolean): boolean {
  if (caseSensitive) {
    return text.includes(keyword);
  }
  return text.toLowerCase().includes(keyword.toLowerCase());
}

function resolveSnapshotNumeric(
  snapshot: RuleSnapshotInput,
  options: { expectedCurrencyCode?: string; semanticType: "price" | "count" | "other" },
) {
  if (snapshot.numericValue !== undefined && snapshot.numericValue !== null) {
    if (
      options.expectedCurrencyCode &&
      snapshot.currencyCode &&
      snapshot.currencyCode.toUpperCase() !== options.expectedCurrencyCode.toUpperCase()
    ) {
      return {
        status: "CURRENCY_MISMATCH" as const,
        detectedCurrency: snapshot.currencyCode,
        expectedCurrency: options.expectedCurrencyCode,
        reason: `Stored currency ${snapshot.currencyCode} does not match expected ${options.expectedCurrencyCode}`,
      };
    }
    if (
      options.semanticType === "price" &&
      !snapshot.currencyCode &&
      !options.expectedCurrencyCode
    ) {
      return {
        status: "AMBIGUOUS_CURRENCY" as const,
        reason: "Stored numeric value lacks an explicit ISO currency code",
      };
    }
    return {
      status: "OK" as const,
      value: snapshot.numericValue,
      currencyCode: snapshot.currencyCode ?? options.expectedCurrencyCode ?? null,
    };
  }
  return extractNumericObservation(snapshot.contentText, options);
}

function applyDeliveryControls(params: {
  input: EvaluateRuleInput;
  state: RuleState;
  nextArmed: boolean;
  nextRollingHigh?: string | null;
  nextObservedValue?: string | null;
  candidateTransitionKey: string;
  fireSummary: string;
  details: Record<string, unknown>;
}): EvaluateRuleResult {
  const { input, state, candidateTransitionKey } = params;

  if (input.lastTransitionKey === candidateTransitionKey) {
    return {
      outcome: "MUTED_DUPLICATE",
      transitionKey: candidateTransitionKey,
      summary: `Suppressed duplicate transition: ${params.fireSummary}`,
      details: params.details,
      nextState: {
        ...state,
        armed: params.nextArmed,
        lastMatched: true,
        rollingHighValue: params.nextRollingHigh ?? state.rollingHighValue ?? null,
        lastObservedValue: params.nextObservedValue ?? state.lastObservedValue ?? null,
      },
      nextCooldownUntil: input.cooldownUntil,
    };
  }

  if (input.cooldownUntil && input.evaluatedAt.getTime() < input.cooldownUntil.getTime()) {
    return {
      outcome: "MUTED_COOLDOWN",
      transitionKey: candidateTransitionKey,
      summary: `Muted during cooldown until ${input.cooldownUntil.toISOString()}: ${params.fireSummary}`,
      details: params.details,
      nextState: {
        ...state,
        armed: params.nextArmed,
        lastMatched: true,
        rollingHighValue: params.nextRollingHigh ?? state.rollingHighValue ?? null,
        lastObservedValue: params.nextObservedValue ?? state.lastObservedValue ?? null,
      },
      nextCooldownUntil: input.cooldownUntil,
    };
  }

  const nextCooldownUntil =
    input.cooldownSeconds > 0
      ? new Date(input.evaluatedAt.getTime() + input.cooldownSeconds * 1000)
      : null;

  return {
    outcome: "FIRED",
    transitionKey: candidateTransitionKey,
    summary: params.fireSummary,
    details: params.details,
    nextState: {
      armed: params.nextArmed,
      lastMatched: true,
      rollingHighValue: params.nextRollingHigh ?? state.rollingHighValue ?? null,
      lastObservedValue: params.nextObservedValue ?? state.lastObservedValue ?? null,
      lastFiredAt: input.evaluatedAt.toISOString(),
    },
    nextCooldownUntil,
  };
}

export function initializeBaselineRuleState(
  ruleType: RuleType,
  rawConfig: unknown,
  baselineSnapshot: RuleSnapshotInput,
): RuleState {
  if (ruleType === "KEYWORD_APPEARS") {
    const cfg = KeywordRuleConfigSchema.parse(rawConfig ?? {});
    const present = containsKeyword(baselineSnapshot.contentText, cfg.keyword, cfg.caseSensitive);
    return {
      armed: !present,
      lastMatched: present,
      lastObservedValue: null,
      rollingHighValue: null,
      lastFiredAt: null,
    };
  }

  if (ruleType === "KEYWORD_DISAPPEARS") {
    const cfg = KeywordRuleConfigSchema.parse(rawConfig ?? {});
    const present = containsKeyword(baselineSnapshot.contentText, cfg.keyword, cfg.caseSensitive);
    return {
      armed: present,
      lastMatched: !present,
      lastObservedValue: null,
      rollingHighValue: null,
      lastFiredAt: null,
    };
  }

  if (ruleType === "NUMBER_BELOW" || ruleType === "NUMBER_ABOVE") {
    const cfg = NumberThresholdConfigSchema.parse(rawConfig ?? {});
    const extracted = resolveSnapshotNumeric(baselineSnapshot, {
      expectedCurrencyCode: cfg.currencyCode,
      semanticType: cfg.semanticType,
    });
    if (extracted.status !== "OK") {
      return {
        armed: true,
        lastMatched: false,
        lastObservedValue: null,
        rollingHighValue: null,
        lastFiredAt: null,
      };
    }
    const cmp = compareDecimals(extracted.value, cfg.threshold);
    const inTargetRegion = ruleType === "NUMBER_BELOW" ? cmp < 0 : cmp > 0;
    return {
      armed: !inTargetRegion,
      lastMatched: inTargetRegion,
      lastObservedValue: extracted.value,
      rollingHighValue: extracted.value,
      lastFiredAt: null,
    };
  }

  if (ruleType === "PRICE_DROP_AMOUNT" || ruleType === "PRICE_DROP_PERCENT") {
    const cfg =
      ruleType === "PRICE_DROP_AMOUNT"
        ? PriceDropAmountConfigSchema.parse(rawConfig ?? {})
        : PriceDropPercentConfigSchema.parse(rawConfig ?? {});
    const extracted = resolveSnapshotNumeric(baselineSnapshot, {
      expectedCurrencyCode: cfg.currencyCode,
      semanticType: "price",
    });
    const observed = extracted.status === "OK" ? extracted.value : null;
    return {
      armed: true,
      lastMatched: false,
      lastObservedValue: observed,
      rollingHighValue: observed,
      lastFiredAt: null,
    };
  }

  if (ruleType === "VERSION_INCREASE") {
    const cfg = VersionIncreaseConfigSchema.parse(rawConfig ?? {});
    const rawVer =
      typeof baselineSnapshot.structuredData?.version === "string"
        ? baselineSnapshot.structuredData.version
        : typeof baselineSnapshot.structuredData?.versionCode === "number"
          ? String(baselineSnapshot.structuredData.versionCode)
          : baselineSnapshot.contentText;
    const parsed = parseComparableVersion(rawVer, cfg.scheme);
    return {
      armed: true,
      lastMatched: false,
      lastObservedValue: parsed,
      rollingHighValue: null,
      lastFiredAt: null,
    };
  }

  if (ruleType === "STOCK_AVAILABLE") {
    const stockState = baselineSnapshot.structuredData?.stockState;
    return {
      armed: stockState !== "available",
      lastMatched: stockState === "available",
      lastObservedValue: typeof stockState === "string" ? stockState : null,
      rollingHighValue: null,
      lastFiredAt: null,
    };
  }

  return {
    armed: true,
    lastMatched: false,
    lastObservedValue: null,
    rollingHighValue: null,
    lastFiredAt: null,
  };
}

export function evaluateRule(input: EvaluateRuleInput): EvaluateRuleResult {
  const state = parseRuleState(input.state);
  const { previousSnapshot, currentSnapshot } = input;

  if (input.ruleType === "ANY_TEXT_CHANGE") {
    const cfg = AnyTextChangeConfigSchema.parse(input.config ?? {});
    const prevText = cfg.caseInsensitive
      ? previousSnapshot.contentText.toLowerCase()
      : previousSnapshot.contentText;
    const currText = cfg.caseInsensitive
      ? currentSnapshot.contentText.toLowerCase()
      : currentSnapshot.contentText;

    if (prevText === currText) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: "Normalized text unchanged",
        details: {},
        nextState: { ...state, lastMatched: false, armed: true },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const key = buildTransitionKey([input.ruleId, previousSnapshot.id, currentSnapshot.id]);
    return applyDeliveryControls({
      input,
      state,
      nextArmed: true,
      candidateTransitionKey: key,
      fireSummary: "Monitored text changed",
      details: {
        previousSnapshotId: previousSnapshot.id,
        currentSnapshotId: currentSnapshot.id,
      },
    });
  }

  if (input.ruleType === "KEYWORD_APPEARS" || input.ruleType === "KEYWORD_DISAPPEARS") {
    const cfg = KeywordRuleConfigSchema.parse(input.config ?? {});
    const wasPresent = containsKeyword(
      previousSnapshot.contentText,
      cfg.keyword,
      cfg.caseSensitive,
    );
    const isPresent = containsKeyword(currentSnapshot.contentText, cfg.keyword, cfg.caseSensitive);

    const isAppears = input.ruleType === "KEYWORD_APPEARS";
    const conditionSatisfied = isAppears ? isPresent : !isPresent;
    const crossedBoundary = isAppears ? !wasPresent && isPresent : wasPresent && !isPresent;
    const resetOccurred = isAppears ? !isPresent : isPresent;

    if (resetOccurred) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: isAppears
          ? `Keyword "${cfg.keyword}" absent; rule armed`
          : `Keyword "${cfg.keyword}" present; rule armed`,
        details: { keyword: cfg.keyword, isPresent },
        nextState: { ...state, armed: true, lastMatched: false },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    if (!state.armed && conditionSatisfied && !crossedBoundary) {
      const key = buildTransitionKey([input.ruleId, currentSnapshot.id, "disarmed"]);
      return {
        outcome: "MUTED_DISARMED",
        transitionKey: key,
        summary: isAppears
          ? `Keyword "${cfg.keyword}" remains present; waiting for absence to re-arm`
          : `Keyword "${cfg.keyword}" remains absent; waiting for return to re-arm`,
        details: { keyword: cfg.keyword, isPresent },
        nextState: { ...state, armed: false, lastMatched: true },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    if (crossedBoundary || (state.armed && conditionSatisfied)) {
      const key = buildTransitionKey([
        input.ruleId,
        previousSnapshot.id,
        currentSnapshot.id,
        cfg.keyword,
      ]);
      return applyDeliveryControls({
        input,
        state,
        nextArmed: false,
        candidateTransitionKey: key,
        fireSummary: isAppears
          ? `Keyword "${cfg.keyword}" appeared`
          : `Keyword "${cfg.keyword}" disappeared`,
        details: { keyword: cfg.keyword, wasPresent, isPresent },
      });
    }

    return {
      outcome: "NOT_MATCHED",
      transitionKey: null,
      summary: "Keyword condition not matched",
      details: { keyword: cfg.keyword, isPresent },
      nextState: state,
      nextCooldownUntil: input.cooldownUntil,
    };
  }

  if (input.ruleType === "NUMBER_BELOW" || input.ruleType === "NUMBER_ABOVE") {
    const cfg = NumberThresholdConfigSchema.parse(input.config ?? {});
    const currNum = resolveSnapshotNumeric(currentSnapshot, {
      expectedCurrencyCode: cfg.currencyCode,
      semanticType: cfg.semanticType,
    });
    const prevNum = resolveSnapshotNumeric(previousSnapshot, {
      expectedCurrencyCode: cfg.currencyCode,
      semanticType: cfg.semanticType,
    });

    if (currNum.status !== "OK") {
      return {
        outcome: "WARNING_UNCOMPARABLE",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, currNum.status]),
        summary: currNum.reason,
        details: { reasonStatus: currNum.status },
        nextState: state,
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const isBelow = input.ruleType === "NUMBER_BELOW";
    const resetTarget = cfg.resetThreshold ?? cfg.threshold;
    const currVsThreshold = compareDecimals(currNum.value, cfg.threshold);
    const currVsReset = compareDecimals(currNum.value, resetTarget);

    const currentlyMatches = isBelow ? currVsThreshold < 0 : currVsThreshold > 0;
    const resetSatisfied = isBelow ? currVsReset >= 0 : currVsReset <= 0;

    if (!currentlyMatches) {
      const rearmed = state.armed || resetSatisfied;
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: `Observed ${currNum.value} does not cross ${cfg.threshold}`,
        details: {
          currentValue: currNum.value,
          threshold: cfg.threshold,
          currencyCode: currNum.currencyCode,
          armed: rearmed,
        },
        nextState: {
          ...state,
          armed: rearmed,
          lastMatched: false,
          lastObservedValue: currNum.value,
        },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    if (!state.armed) {
      return {
        outcome: "MUTED_DISARMED",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, "disarmed"]),
        summary: `Value ${currNum.value} remains past ${cfg.threshold}; waiting for reset boundary ${resetTarget}`,
        details: {
          currentValue: currNum.value,
          threshold: cfg.threshold,
          resetThreshold: resetTarget,
          currencyCode: currNum.currencyCode,
        },
        nextState: {
          ...state,
          armed: false,
          lastMatched: true,
          lastObservedValue: currNum.value,
        },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const prevValue = prevNum.status === "OK" ? prevNum.value : (state.lastObservedValue ?? null);
    const key = buildTransitionKey([
      input.ruleId,
      previousSnapshot.id,
      currentSnapshot.id,
      currNum.value,
    ]);

    return applyDeliveryControls({
      input,
      state,
      nextArmed: false,
      nextObservedValue: currNum.value,
      candidateTransitionKey: key,
      fireSummary: isBelow
        ? `Value crossed below ${cfg.threshold} (observed ${currNum.value}${currNum.currencyCode ? ` ${currNum.currencyCode}` : ""})`
        : `Value crossed above ${cfg.threshold} (observed ${currNum.value}${currNum.currencyCode ? ` ${currNum.currencyCode}` : ""})`,
      details: {
        previousValue: prevValue,
        currentValue: currNum.value,
        threshold: cfg.threshold,
        currencyCode: currNum.currencyCode,
      },
    });
  }

  if (input.ruleType === "PRICE_DROP_AMOUNT" || input.ruleType === "PRICE_DROP_PERCENT") {
    const cfg =
      input.ruleType === "PRICE_DROP_AMOUNT"
        ? PriceDropAmountConfigSchema.parse(input.config ?? {})
        : PriceDropPercentConfigSchema.parse(input.config ?? {});

    const currPrice = resolveSnapshotNumeric(currentSnapshot, {
      expectedCurrencyCode: cfg.currencyCode,
      semanticType: "price",
    });
    const prevPrice = resolveSnapshotNumeric(previousSnapshot, {
      expectedCurrencyCode: cfg.currencyCode,
      semanticType: "price",
    });

    if (currPrice.status !== "OK") {
      return {
        outcome: "WARNING_UNCOMPARABLE",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, currPrice.status]),
        summary: currPrice.reason,
        details: { reasonStatus: currPrice.status },
        nextState: state,
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const prevValue =
      prevPrice.status === "OK" ? prevPrice.value : (state.lastObservedValue ?? null);
    const existingRollingHigh = state.rollingHighValue ?? prevValue;
    const nextRollingHigh =
      existingRollingHigh === null || compareDecimals(currPrice.value, existingRollingHigh) > 0
        ? currPrice.value
        : existingRollingHigh;

    const referenceValue = cfg.referenceMode === "rolling_high" ? existingRollingHigh : prevValue;

    if (referenceValue === null) {
      return {
        outcome: "WARNING_UNCOMPARABLE",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, "NO_REFERENCE"]),
        summary: "No valid prior price reference available for comparison",
        details: { currentValue: currPrice.value },
        nextState: {
          ...state,
          lastObservedValue: currPrice.value,
          rollingHighValue: nextRollingHigh,
        },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const dropAmount = subtractDecimals(referenceValue, currPrice.value);
    const dropped =
      input.ruleType === "PRICE_DROP_AMOUNT"
        ? compareDecimals(
            dropAmount,
            PriceDropAmountConfigSchema.parse(input.config).minDropAmount,
          ) >= 0
        : meetsPercentDrop({
            reference: referenceValue,
            current: currPrice.value,
            minDropPercent: PriceDropPercentConfigSchema.parse(input.config).minDropPercent,
          });

    if (!dropped) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: `Price ${currPrice.value} ${cfg.currencyCode} did not meet drop threshold from ${referenceValue}`,
        details: {
          referenceValue,
          currentValue: currPrice.value,
          currencyCode: cfg.currencyCode,
        },
        nextState: {
          ...state,
          armed: true,
          lastMatched: false,
          lastObservedValue: currPrice.value,
          rollingHighValue: nextRollingHigh,
        },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const key = buildTransitionKey([
      input.ruleId,
      previousSnapshot.id,
      currentSnapshot.id,
      currPrice.value,
    ]);

    return applyDeliveryControls({
      input,
      state,
      nextArmed: true,
      nextRollingHigh: cfg.referenceMode === "rolling_high" ? currPrice.value : nextRollingHigh,
      nextObservedValue: currPrice.value,
      candidateTransitionKey: key,
      fireSummary: `Price dropped from ${referenceValue} ${cfg.currencyCode} to ${currPrice.value} ${cfg.currencyCode}`,
      details: {
        referenceValue,
        currentValue: currPrice.value,
        dropAmount,
        currencyCode: cfg.currencyCode,
        referenceMode: cfg.referenceMode,
      },
    });
  }

  if (input.ruleType === "VERSION_INCREASE") {
    const cfg = VersionIncreaseConfigSchema.parse(input.config ?? {});
    const prevRaw =
      typeof previousSnapshot.structuredData?.version === "string"
        ? previousSnapshot.structuredData.version
        : typeof previousSnapshot.structuredData?.versionCode === "number"
          ? String(previousSnapshot.structuredData.versionCode)
          : previousSnapshot.contentText;
    const currRaw =
      typeof currentSnapshot.structuredData?.version === "string"
        ? currentSnapshot.structuredData.version
        : typeof currentSnapshot.structuredData?.versionCode === "number"
          ? String(currentSnapshot.structuredData.versionCode)
          : currentSnapshot.contentText;

    const cmp = compareVersions(prevRaw, currRaw, cfg.scheme);

    if (!cmp.comparable) {
      return {
        outcome: "WARNING_UNCOMPARABLE",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, cmp.reason]),
        summary: `Unable to compare versions under "${cfg.scheme}" scheme`,
        details: {
          scheme: cfg.scheme,
          previousRaw: prevRaw.slice(0, 80),
          currentRaw: currRaw.slice(0, 80),
        },
        nextState: state,
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    if (cmp.comparison <= 0) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: `Version ${cmp.normalizedCurrent} is not newer than ${cmp.normalizedPrevious}`,
        details: {
          previousVersion: cmp.normalizedPrevious,
          currentVersion: cmp.normalizedCurrent,
        },
        nextState: {
          ...state,
          lastMatched: false,
          lastObservedValue: cmp.normalizedCurrent,
        },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const key = buildTransitionKey([input.ruleId, cmp.normalizedPrevious, cmp.normalizedCurrent]);

    return applyDeliveryControls({
      input,
      state,
      nextArmed: true,
      nextObservedValue: cmp.normalizedCurrent,
      candidateTransitionKey: key,
      fireSummary: `Version increased from ${cmp.normalizedPrevious} to ${cmp.normalizedCurrent}`,
      details: {
        scheme: cfg.scheme,
        previousVersion: cmp.normalizedPrevious,
        currentVersion: cmp.normalizedCurrent,
      },
    });
  }

  if (input.ruleType === "STOCK_AVAILABLE") {
    StockAvailableConfigSchema.parse(input.config ?? {});
    const prevStock = previousSnapshot.structuredData?.stockState;
    const currStock = currentSnapshot.structuredData?.stockState;

    if (
      (prevStock !== "available" && prevStock !== "unavailable") ||
      (currStock !== "available" && currStock !== "unavailable")
    ) {
      return {
        outcome: "WARNING_UNCOMPARABLE",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, "stock-unknown"]),
        summary: "Stock status could not be classified from captured metadata",
        details: { prevStock: prevStock ?? null, currStock: currStock ?? null },
        nextState: state,
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    if (currStock !== "available") {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: "Item unavailable; rule armed for restock",
        details: { currStock },
        nextState: { ...state, armed: true, lastMatched: false, lastObservedValue: currStock },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const crossed = prevStock === "unavailable" && currStock === "available";
    if (!state.armed && !crossed) {
      return {
        outcome: "MUTED_DISARMED",
        transitionKey: buildTransitionKey([input.ruleId, currentSnapshot.id, "stock-disarmed"]),
        summary: "Item remains in stock; waiting for out-of-stock state to re-arm",
        details: { currStock },
        nextState: { ...state, armed: false, lastMatched: true, lastObservedValue: currStock },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    return applyDeliveryControls({
      input,
      state,
      nextArmed: false,
      nextObservedValue: currStock,
      candidateTransitionKey: buildTransitionKey([
        input.ruleId,
        previousSnapshot.id,
        currentSnapshot.id,
        "stock-available",
      ]),
      fireSummary: "Item changed from unavailable to available",
      details: { previousStock: prevStock, currentStock: currStock },
    });
  }

  if (input.ruleType === "GITHUB_NEW_RELEASE") {
    const cfg = GithubNewReleaseConfigSchema.parse(input.config ?? {});
    const prevTag =
      previousSnapshot.structuredData?.latestReleaseId ??
      previousSnapshot.structuredData?.latestReleaseTag ??
      null;
    const currTag =
      currentSnapshot.structuredData?.latestReleaseId ??
      currentSnapshot.structuredData?.latestReleaseTag ??
      null;
    const isPrerelease = currentSnapshot.structuredData?.latestReleasePrerelease === true;

    if (!currTag || (!cfg.includePrereleases && isPrerelease)) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: "No matching release observed",
        details: {},
        nextState: { ...state, lastMatched: false },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    if (String(currTag) === String(prevTag)) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: "Latest GitHub release is unchanged",
        details: { releaseId: currTag },
        nextState: { ...state, lastMatched: false, lastObservedValue: String(currTag) },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const releaseName =
      typeof currentSnapshot.structuredData?.latestReleaseTag === "string"
        ? currentSnapshot.structuredData.latestReleaseTag
        : String(currTag);

    return applyDeliveryControls({
      input,
      state,
      nextArmed: true,
      nextObservedValue: releaseName,
      candidateTransitionKey: buildTransitionKey([input.ruleId, "gh-release", String(currTag)]),
      fireSummary: `New GitHub release observed: ${releaseName}`,
      details: { previousRelease: prevTag, currentRelease: releaseName },
    });
  }

  if (input.ruleType === "GITHUB_REPOSITORY_CREATED") {
    GithubRepositoryCreatedConfigSchema.parse(input.config ?? {});
    const prevRepos = Array.isArray(previousSnapshot.structuredData?.recentRepoNames)
      ? previousSnapshot.structuredData.recentRepoNames.map(String)
      : [];
    const currRepos = Array.isArray(currentSnapshot.structuredData?.recentRepoNames)
      ? currentSnapshot.structuredData.recentRepoNames.map(String)
      : [];

    const prevSet = new Set(prevRepos);
    const added = currRepos.filter((name) => !prevSet.has(name));

    const prevCount =
      typeof previousSnapshot.structuredData?.publicRepos === "number"
        ? previousSnapshot.structuredData.publicRepos
        : null;
    const currCount =
      typeof currentSnapshot.structuredData?.publicRepos === "number"
        ? currentSnapshot.structuredData.publicRepos
        : null;

    if (
      added.length === 0 &&
      !(prevCount !== null && currCount !== null && currCount > prevCount)
    ) {
      return {
        outcome: "NOT_MATCHED",
        transitionKey: null,
        summary: "No newly created public repository detected",
        details: { publicRepos: currCount },
        nextState: { ...state, lastMatched: false },
        nextCooldownUntil: input.cooldownUntil,
      };
    }

    const keySuffix = added.length > 0 ? added.slice().sort().join(",") : String(currCount);
    return applyDeliveryControls({
      input,
      state,
      nextArmed: true,
      nextObservedValue: keySuffix,
      candidateTransitionKey: buildTransitionKey([input.ruleId, "gh-repo-created", keySuffix]),
      fireSummary:
        added.length > 0
          ? `New public repository observed: ${added.join(", ")}`
          : `Public repository count increased from ${prevCount} to ${currCount}`,
      details: { addedRepos: added, previousCount: prevCount, currentCount: currCount },
    });
  }

  // GITHUB_PROFILE_FIELD_CHANGED
  const profileCfg = GithubProfileFieldChangedConfigSchema.parse(input.config ?? {});
  const prevProfile =
    typeof previousSnapshot.structuredData?.profile === "object" &&
    previousSnapshot.structuredData.profile !== null
      ? (previousSnapshot.structuredData.profile as Record<string, unknown>)
      : {};
  const currProfile =
    typeof currentSnapshot.structuredData?.profile === "object" &&
    currentSnapshot.structuredData.profile !== null
      ? (currentSnapshot.structuredData.profile as Record<string, unknown>)
      : {};

  const changedFields: string[] = [];
  for (const field of profileCfg.fields) {
    if ((prevProfile[field] ?? null) !== (currProfile[field] ?? null)) {
      changedFields.push(field);
    }
  }

  if (changedFields.length === 0) {
    return {
      outcome: "NOT_MATCHED",
      transitionKey: null,
      summary: "Monitored GitHub profile fields unchanged",
      details: {},
      nextState: { ...state, lastMatched: false },
      nextCooldownUntil: input.cooldownUntil,
    };
  }

  return applyDeliveryControls({
    input,
    state,
    nextArmed: true,
    nextObservedValue: changedFields.join(","),
    candidateTransitionKey: buildTransitionKey([
      input.ruleId,
      previousSnapshot.id,
      currentSnapshot.id,
      changedFields.join(","),
    ]),
    fireSummary: `GitHub profile updated (${changedFields.join(", ")})`,
    details: { changedFields },
  });
}
