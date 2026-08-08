// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { evaluateRule, initializeBaselineRuleState } from "../rules/evaluator.js";

describe("Milestone 7 stock and GitHub transition rules", () => {
  const baseDate = new Date("2026-11-26T10:00:00.000Z");

  it("evaluates STOCK_AVAILABLE transitions, re-arm, and unknown warnings without guessing", () => {
    const baselineState = initializeBaselineRuleState(
      "STOCK_AVAILABLE",
      {},
      {
        id: "snap-0",
        contentText: "Out of stock",
        contentHash: "a".repeat(64),
        structuredData: { stockState: "unavailable" },
      },
    );
    expect(baselineState.armed).toBe(true);

    const restocked = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "STOCK_AVAILABLE",
      config: {},
      state: baselineState,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: {
        id: "snap-0",
        contentText: "Out of stock",
        contentHash: "a".repeat(64),
        structuredData: { stockState: "unavailable" },
      },
      currentSnapshot: {
        id: "snap-1",
        contentText: "In stock",
        contentHash: "b".repeat(64),
        structuredData: { stockState: "available" },
      },
      evaluatedAt: baseDate,
    });
    expect(restocked.outcome).toBe("FIRED");
    expect(restocked.nextState.armed).toBe(false);

    const stillInStock = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "STOCK_AVAILABLE",
      config: {},
      state: restocked.nextState,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: restocked.transitionKey,
      previousSnapshot: {
        id: "snap-1",
        contentText: "In stock",
        contentHash: "b".repeat(64),
        structuredData: { stockState: "available" },
      },
      currentSnapshot: {
        id: "snap-2",
        contentText: "Still in stock",
        contentHash: "c".repeat(64),
        structuredData: { stockState: "available" },
      },
      evaluatedAt: baseDate,
    });
    expect(stillInStock.outcome).toBe("MUTED_DISARMED");

    const unknownStock = evaluateRule({
      monitorId: "m1",
      ruleId: "r1",
      ruleType: "STOCK_AVAILABLE",
      config: {},
      state: baselineState,
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: {
        id: "snap-0",
        contentText: "Out of stock",
        contentHash: "a".repeat(64),
        structuredData: { stockState: "unavailable" },
      },
      currentSnapshot: {
        id: "snap-3",
        contentText: "Unknown",
        contentHash: "d".repeat(64),
        structuredData: {},
      },
      evaluatedAt: baseDate,
    });
    expect(unknownStock.outcome).toBe("WARNING_UNCOMPARABLE");
  });

  it("evaluates GITHUB_NEW_RELEASE, GITHUB_REPOSITORY_CREATED, and GITHUB_PROFILE_FIELD_CHANGED", () => {
    const releaseFired = evaluateRule({
      monitorId: "m2",
      ruleId: "r2",
      ruleType: "GITHUB_NEW_RELEASE",
      config: { includePrereleases: false },
      state: {},
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: {
        id: "s1",
        contentText: "v1.0.0",
        contentHash: "a".repeat(64),
        structuredData: { latestReleaseId: "rel-1", latestReleaseTag: "v1.0.0" },
      },
      currentSnapshot: {
        id: "s2",
        contentText: "v1.1.0",
        contentHash: "b".repeat(64),
        structuredData: { latestReleaseId: "rel-2", latestReleaseTag: "v1.1.0" },
      },
      evaluatedAt: baseDate,
    });
    expect(releaseFired.outcome).toBe("FIRED");
    expect(releaseFired.summary).toContain("v1.1.0");

    const repoCreated = evaluateRule({
      monitorId: "m3",
      ruleId: "r3",
      ruleType: "GITHUB_REPOSITORY_CREATED",
      config: {},
      state: {},
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: {
        id: "s3",
        contentText: "repos: a",
        contentHash: "a".repeat(64),
        structuredData: { recentRepoNames: ["repo-a"], publicRepos: 1 },
      },
      currentSnapshot: {
        id: "s4",
        contentText: "repos: a, b",
        contentHash: "b".repeat(64),
        structuredData: { recentRepoNames: ["repo-a", "repo-b"], publicRepos: 2 },
      },
      evaluatedAt: baseDate,
    });
    expect(repoCreated.outcome).toBe("FIRED");
    expect(repoCreated.summary).toContain("repo-b");

    const profileChanged = evaluateRule({
      monitorId: "m4",
      ruleId: "r4",
      ruleType: "GITHUB_PROFILE_FIELD_CHANGED",
      config: { fields: ["bio", "company"] },
      state: {},
      cooldownSeconds: 0,
      cooldownUntil: null,
      lastTransitionKey: null,
      previousSnapshot: {
        id: "s5",
        contentText: "old bio",
        contentHash: "a".repeat(64),
        structuredData: { profile: { bio: "Builder", company: "OldCo" } },
      },
      currentSnapshot: {
        id: "s6",
        contentText: "new bio",
        contentHash: "b".repeat(64),
        structuredData: { profile: { bio: "Builder", company: "NewCo" } },
      },
      evaluatedAt: baseDate,
    });
    expect(profileChanged.outcome).toBe("FIRED");
    expect(profileChanged.details.changedFields).toEqual(["company"]);
  });
});
