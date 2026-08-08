// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  compareDecimals,
  compareVersions,
  evaluateRule,
  extractNumericObservation,
  initializeBaselineRuleState,
  meetsPercentDrop,
  subtractDecimals,
  validateRuleConfig,
} from "../index.js";

describe("@watchweft/core decimal and currency rules", () => {
  it("avoids floating-point drift in decimal math and percentage drop checks", () => {
    expect(subtractDecimals("0.3", "0.1")).toBe("0.2");
    expect(compareDecimals("79.00", "79")).toBe(0);
    expect(meetsPercentDrop({ reference: "100.00", current: "80.00", minDropPercent: "20" })).toBe(
      true,
    );
    expect(meetsPercentDrop({ reference: "100.00", current: "80.01", minDropPercent: "20" })).toBe(
      false,
    );
  });

  it("rejects guessing currency from $ alone and rejects multi-number ambiguity", () => {
    const ambiguousSym = extractNumericObservation("$79.00", { semanticType: "price" });
    expect(ambiguousSym.status).toBe("AMBIGUOUS_CURRENCY");

    const explicitIso = extractNumericObservation("USD 79.00", { semanticType: "price" });
    expect(explicitIso).toEqual({ status: "OK", value: "79", currencyCode: "USD" });

    const mismatch = extractNumericObservation("EUR 79.00", {
      expectedCurrencyCode: "USD",
      semanticType: "price",
    });
    expect(mismatch.status).toBe("CURRENCY_MISMATCH");

    const multi = extractNumericObservation("Was USD 120.00 now USD 79.00", {
      expectedCurrencyCode: "USD",
      semanticType: "price",
    });
    expect(multi.status).toBe("AMBIGUOUS_MULTIPLE_NUMBERS");
  });
});

describe("@watchweft/core version comparison", () => {
  it("compares SemVer and multi-digit dotted versions non-lexicographically", () => {
    const dotted = compareVersions("1.9", "1.10", "semver");
    expect(dotted).toEqual({
      comparable: true,
      comparison: 1,
      normalizedPrevious: "1.9.0",
      normalizedCurrent: "1.10.0",
    });

    const prerelease = compareVersions("2.0.0-beta.1", "2.0.0", "semver");
    expect(prerelease.comparable).toBe(true);
    if (prerelease.comparable) {
      expect(prerelease.comparison).toBe(1);
    }

    const intCmp = compareVersions("99", "100", "integer");
    expect(intCmp.comparable).toBe(true);
    if (intCmp.comparable) {
      expect(intCmp.comparison).toBe(1);
    }

    expect(compareVersions("release-today", "v2.0.0", "semver")).toEqual({
      comparable: false,
      reason: "VERSION_UNPARSEABLE",
    });
  });
});

describe("@watchweft/core transition rule engine", () => {
  it("fires NUMBER_BELOW once on crossing, mutes while below, and re-arms above resetThreshold", () => {
    const config = validateRuleConfig("NUMBER_BELOW", {
      threshold: "80.00",
      resetThreshold: "85.00",
      currencyCode: "USD",
      semanticType: "price",
    });

    const baselineSnap = { id: "s1", contentText: "USD 83.00", contentHash: "h1" };
    const state0 = initializeBaselineRuleState("NUMBER_BELOW", config, baselineSnap);
    expect(state0.armed).toBe(true);

    // 83 -> 79: crosses below 80 and fires.
    const snap2 = { id: "s2", contentText: "USD 79.00", contentHash: "h2" };
    const eval1 = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "NUMBER_BELOW",
      config,
      state: state0,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: baselineSnap,
      currentSnapshot: snap2,
      evaluatedAt: new Date("2026-11-26T08:00:00Z"),
    });
    expect(eval1.outcome).toBe("FIRED");
    expect(eval1.nextState.armed).toBe(false);

    // 79 -> 78: still below 80 and disarmed; must mute explicitly.
    const snap3 = { id: "s3", contentText: "USD 78.00", contentHash: "h3" };
    const eval2 = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "NUMBER_BELOW",
      config,
      state: eval1.nextState,
      cooldownSeconds: 0,
      cooldownUntil: eval1.nextCooldownUntil,
      lastTransitionKey: eval1.transitionKey,
      previousSnapshot: snap2,
      currentSnapshot: snap3,
      evaluatedAt: new Date("2026-11-26T08:15:00Z"),
    });
    expect(eval2.outcome).toBe("MUTED_DISARMED");
    expect(eval2.nextState.armed).toBe(false);

    // 78 -> 82: above threshold 80, but below resetThreshold 85; stays disarmed.
    const snap4 = { id: "s4", contentText: "USD 82.00", contentHash: "h4" };
    const eval3 = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "NUMBER_BELOW",
      config,
      state: eval2.nextState,
      cooldownSeconds: 0,
      cooldownUntil: eval2.nextCooldownUntil,
      lastTransitionKey: eval1.transitionKey,
      previousSnapshot: snap3,
      currentSnapshot: snap4,
      evaluatedAt: new Date("2026-11-26T08:30:00Z"),
    });
    expect(eval3.outcome).toBe("NOT_MATCHED");
    expect(eval3.nextState.armed).toBe(false);

    // 82 -> 86: crosses resetThreshold 85 and re-arms.
    const snap5 = { id: "s5", contentText: "USD 86.00", contentHash: "h5" };
    const eval4 = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "NUMBER_BELOW",
      config,
      state: eval3.nextState,
      cooldownSeconds: 0,
      cooldownUntil: eval3.nextCooldownUntil,
      lastTransitionKey: eval1.transitionKey,
      previousSnapshot: snap4,
      currentSnapshot: snap5,
      evaluatedAt: new Date("2026-11-26T08:45:00Z"),
    });
    expect(eval4.outcome).toBe("NOT_MATCHED");
    expect(eval4.nextState.armed).toBe(true);

    // 86 -> 75: re-armed crossing fires again.
    const snap6 = { id: "s6", contentText: "USD 75.00", contentHash: "h6" };
    const eval5 = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "NUMBER_BELOW",
      config,
      state: eval4.nextState,
      cooldownSeconds: 0,
      cooldownUntil: eval4.nextCooldownUntil,
      lastTransitionKey: eval1.transitionKey,
      previousSnapshot: snap5,
      currentSnapshot: snap6,
      evaluatedAt: new Date("2026-11-26T09:00:00Z"),
    });
    expect(eval5.outcome).toBe("FIRED");
  });

  it("enforces cooldown and transitionKey deduplication for keyword rules", () => {
    const config = validateRuleConfig("KEYWORD_APPEARS", {
      keyword: "In Stock",
      caseSensitive: false,
    });
    const s1 = { id: "s1", contentText: "Out of stock", contentHash: "h1" };
    const s2 = { id: "s2", contentText: "Now In Stock!", contentHash: "h2" };
    const s3 = { id: "s3", contentText: "Out of stock", contentHash: "h3" };
    const s4 = { id: "s4", contentText: "Back In Stock!", contentHash: "h4" };

    const baseState = initializeBaselineRuleState("KEYWORD_APPEARS", config, s1);
    const t0 = new Date("2026-11-26T10:00:00Z");

    const fired = evaluateRule({
      monitorId: "m1",
      ruleId: "r-kw",
      ruleType: "KEYWORD_APPEARS",
      config,
      state: baseState,
      cooldownSeconds: 3600,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: s1,
      currentSnapshot: s2,
      evaluatedAt: t0,
    });
    expect(fired.outcome).toBe("FIRED");
    expect(fired.nextCooldownUntil?.toISOString()).toBe("2026-11-26T11:00:00.000Z");

    // Duplicate exact transition key mutes as MUTED_DUPLICATE.
    const dup = evaluateRule({
      monitorId: "m1",
      ruleId: "r-kw",
      ruleType: "KEYWORD_APPEARS",
      config,
      state: baseState,
      cooldownSeconds: 3600,
      cooldownUntil: null,
      lastTransitionKey: fired.transitionKey,
      previousSnapshot: s1,
      currentSnapshot: s2,
      evaluatedAt: new Date("2026-11-26T12:00:00Z"),
    });
    expect(dup.outcome).toBe("MUTED_DUPLICATE");

    // Disappears -> re-arms, then re-appears inside cooldown -> MUTED_COOLDOWN.
    const reset = evaluateRule({
      monitorId: "m1",
      ruleId: "r-kw",
      ruleType: "KEYWORD_APPEARS",
      config,
      state: fired.nextState,
      cooldownSeconds: 3600,
      cooldownUntil: fired.nextCooldownUntil,
      lastTransitionKey: fired.transitionKey,
      previousSnapshot: s2,
      currentSnapshot: s3,
      evaluatedAt: new Date("2026-11-26T10:15:00Z"),
    });
    expect(reset.nextState.armed).toBe(true);

    const mutedCooldown = evaluateRule({
      monitorId: "m1",
      ruleId: "r-kw",
      ruleType: "KEYWORD_APPEARS",
      config,
      state: reset.nextState,
      cooldownSeconds: 3600,
      cooldownUntil: reset.nextCooldownUntil,
      lastTransitionKey: fired.transitionKey,
      previousSnapshot: s3,
      currentSnapshot: s4,
      evaluatedAt: new Date("2026-11-26T10:30:00Z"),
    });
    expect(mutedCooldown.outcome).toBe("MUTED_COOLDOWN");
  });

  it("supports rolling_high PRICE_DROP_PERCENT and emits WARNING_UNCOMPARABLE on unknown currency", () => {
    const config = validateRuleConfig("PRICE_DROP_PERCENT", {
      minDropPercent: "15",
      currencyCode: "USD",
      referenceMode: "rolling_high",
    });

    const s1 = { id: "s1", contentText: "USD 100.00", contentHash: "h1" };
    const s2 = { id: "s2", contentText: "USD 120.00", contentHash: "h2" };
    const s3 = { id: "s3", contentText: "USD 102.00", contentHash: "h3" };
    const sBad = { id: "s4", contentText: "EUR 80.00", contentHash: "h4" };

    const st0 = initializeBaselineRuleState("PRICE_DROP_PERCENT", config, s1);
    const up = evaluateRule({
      monitorId: "m1",
      ruleId: "r-pct",
      ruleType: "PRICE_DROP_PERCENT",
      config,
      state: st0,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: s1,
      currentSnapshot: s2,
      evaluatedAt: new Date("2026-11-26T10:00:00Z"),
    });
    expect(up.outcome).toBe("NOT_MATCHED");
    expect(up.nextState.rollingHighValue).toBe("120");

    // 120 -> 102 is exactly a 15% drop from rolling high (120 * 0.85 = 102).
    const drop = evaluateRule({
      monitorId: "m1",
      ruleId: "r-pct",
      ruleType: "PRICE_DROP_PERCENT",
      config,
      state: up.nextState,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: s2,
      currentSnapshot: s3,
      evaluatedAt: new Date("2026-11-26T10:30:00Z"),
    });
    expect(drop.outcome).toBe("FIRED");

    const mismatch = evaluateRule({
      monitorId: "m1",
      ruleId: "r-pct",
      ruleType: "PRICE_DROP_PERCENT",
      config,
      state: drop.nextState,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: drop.transitionKey,
      previousSnapshot: s3,
      currentSnapshot: sBad,
      evaluatedAt: new Date("2026-11-26T11:00:00Z"),
    });
    expect(mismatch.outcome).toBe("WARNING_UNCOMPARABLE");
  });
});
