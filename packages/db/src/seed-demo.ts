// SPDX-License-Identifier: Apache-2.0
import { computeCaptureContentHash, normalizeText } from "@watchweft/core";
import { closeDb, getDb } from "./client.js";
import { loadRootEnv } from "./env-loader.js";
import {
  createMonitorForOwner,
  createRuleForMonitorOwner,
  ensureActiveUserProjection,
  ensureInAppChannelForOwner,
  listMonitorsByOwner,
  listRulesForMonitorOwner,
  recordCaptureSuccessForOwner,
} from "./repositories/index.js";

const DEMO_USER_ID = "demo_seed_user";

async function seedDemoWorkspace(): Promise<void> {
  loadRootEnv();
  const db = getDb();

  await ensureActiveUserProjection(db, {
    id: DEMO_USER_ID,
    email: "demo-sample@watchweft.local",
    displayName: "Demo Workspace (Sample Data)",
  });
  const inbox = await ensureInAppChannelForOwner(db, DEMO_USER_ID);
  const existingMonitors = await listMonitorsByOwner(db, {
    ownerId: DEMO_USER_ID,
    limit: 50,
    offset: 0,
  });

  const sampleDefinitions = [
    {
      name: "[Sample Data] Trail Rain Shell Jacket",
      sourceType: "WEB_STATIC" as const,
      targetUrl: "https://shop.example.com/gear/trail-jacket",
      canonicalTarget: "https://shop.example.com/gear/trail-jacket",
      adapterConfig: { cssSelector: '[data-testid="price"]' },
      rule: {
        name: "Price drop of $15 or more",
        ruleType: "PRICE_DROP_AMOUNT" as const,
        config: { minDropAmount: "15.00", currencyCode: "USD", referenceMode: "previous" },
      },
      baseline: {
        scheduledKey: "seed:v1:jacket:baseline",
        capturedAt: new Date("2026-10-18T10:00:00.000Z"),
        text: "Trail Rain Shell Jacket\nAvailability: In stock\nPrice: USD 149.00",
        numericValue: "149.00",
        currencyCode: "USD",
        revision: '"seed-jacket-1"',
      },
      change: {
        scheduledKey: "seed:v1:jacket:change",
        capturedAt: new Date("2026-10-18T14:30:00.000Z"),
        text: "Trail Rain Shell Jacket\nAvailability: In stock\nPrice: USD 119.00",
        numericValue: "119.00",
        currencyCode: "USD",
        revision: '"seed-jacket-2"',
      },
    },
    {
      name: "[Sample Data] acme/monitoring-cli",
      sourceType: "GITHUB_REPOSITORY" as const,
      targetUrl: "https://github.com/acme/monitoring-cli",
      canonicalTarget: "https://github.com/acme/monitoring-cli",
      adapterConfig: { includePrereleases: false },
      rule: {
        name: "New GitHub Release",
        ruleType: "GITHUB_NEW_RELEASE" as const,
        config: { includePrereleases: false },
      },
      baseline: {
        scheduledKey: "seed:v1:repo:baseline",
        capturedAt: new Date("2026-10-17T08:00:00.000Z"),
        text: "Repository: acme/monitoring-cli\nLatest release: v1.4.0\nStars: 842",
        numericValue: "1.4",
        currencyCode: null,
        revision: '"seed-repo-140"',
        structuredExtra: { latestReleaseTag: "v1.4.0", latestReleaseId: "140" },
      },
      change: {
        scheduledKey: "seed:v1:repo:change",
        capturedAt: new Date("2026-10-18T16:35:00.000Z"),
        text: "Repository: acme/monitoring-cli\nLatest release: v1.5.0\nStars: 891",
        numericValue: "1.5",
        currencyCode: null,
        revision: '"seed-repo-150"',
        structuredExtra: { latestReleaseTag: "v1.5.0", latestReleaseId: "150" },
      },
    },
    {
      name: "[Sample Data] Pocket Ledger (Apple App Store)",
      sourceType: "APP_APPLE_STORE" as const,
      targetUrl: "https://apps.apple.com/us/app/id123456789",
      canonicalTarget: "https://apps.apple.com/us/app/id123456789",
      adapterConfig: { country: "us" },
      rule: {
        name: "App Version Update",
        ruleType: "VERSION_INCREASE" as const,
        config: { scheme: "semver" },
      },
      baseline: {
        scheduledKey: "seed:v1:ios:baseline",
        capturedAt: new Date("2026-10-15T12:00:00.000Z"),
        text: "App: Pocket Ledger\nStorefront: US\nVersion: 3.1.2\nPrice: USD 4.99",
        numericValue: "4.99",
        currencyCode: "USD",
        revision: "3.1.2",
        structuredExtra: { version: "3.1.2" },
      },
      change: {
        scheduledKey: "seed:v1:ios:change",
        capturedAt: new Date("2026-10-18T18:00:00.000Z"),
        text: "App: Pocket Ledger\nStorefront: US\nVersion: 3.2.0\nPrice: USD 4.99",
        numericValue: "4.99",
        currencyCode: "USD",
        revision: "3.2.0",
        structuredExtra: { version: "3.2.0" },
      },
    },
  ];

  let createdMonitors = 0;

  for (const sample of sampleDefinitions) {
    let monitor =
      existingMonitors.items.find((m) => m.canonicalTarget === sample.canonicalTarget) ?? null;

    if (!monitor) {
      monitor = await createMonitorForOwner(db, {
        ownerId: DEMO_USER_ID,
        name: sample.name,
        sourceType: sample.sourceType,
        targetUrl: sample.targetUrl,
        canonicalTarget: sample.canonicalTarget,
        adapterConfig: sample.adapterConfig,
        intervalSeconds: 3600,
        status: "PAUSED",
        maxActiveMonitors: 25,
      });
      createdMonitors += 1;
    }

    const existingRules = await listRulesForMonitorOwner(db, {
      monitorId: monitor.id,
      ownerId: DEMO_USER_ID,
    });
    if (!existingRules || existingRules.length === 0) {
      await createRuleForMonitorOwner(db, {
        monitorId: monitor.id,
        ownerId: DEMO_USER_ID,
        name: sample.rule.name,
        ruleType: sample.rule.ruleType,
        config: sample.rule.config,
        channelIds: [inbox.id],
        cooldownSeconds: 0,
      });
    }

    const baseText = normalizeText(sample.baseline.text);
    const baseData: Record<string, unknown> = {
      isSampleData: true,
      ...(sample.baseline.structuredExtra ?? {}),
    };
    await recordCaptureSuccessForOwner(db, {
      monitorId: monitor.id,
      ownerId: DEMO_USER_ID,
      scheduledKey: sample.baseline.scheduledKey,
      adapter: sample.sourceType,
      startedAt: sample.baseline.capturedAt,
      finishedAt: new Date(sample.baseline.capturedAt.getTime() + 1200),
      httpStatus: 200,
      capture: {
        capturedAt: sample.baseline.capturedAt,
        contentText: baseText,
        structuredData: baseData,
        numericValue: sample.baseline.numericValue,
        currencyCode: sample.baseline.currencyCode,
        contentHash: computeCaptureContentHash({ contentText: baseText, structuredData: baseData }),
        sourceRevision: sample.baseline.revision,
        warnings: [],
      },
    });

    const changeText = normalizeText(sample.change.text);
    const changeData: Record<string, unknown> = {
      isSampleData: true,
      ...(sample.change.structuredExtra ?? {}),
    };
    await recordCaptureSuccessForOwner(db, {
      monitorId: monitor.id,
      ownerId: DEMO_USER_ID,
      scheduledKey: sample.change.scheduledKey,
      adapter: sample.sourceType,
      startedAt: sample.change.capturedAt,
      finishedAt: new Date(sample.change.capturedAt.getTime() + 1200),
      httpStatus: 200,
      capture: {
        capturedAt: sample.change.capturedAt,
        contentText: changeText,
        structuredData: changeData,
        numericValue: sample.change.numericValue,
        currencyCode: sample.change.currencyCode,
        contentHash: computeCaptureContentHash({
          contentText: changeText,
          structuredData: changeData,
        }),
        sourceRevision: sample.change.revision,
        warnings: [],
      },
    });
  }

  console.log(
    JSON.stringify({
      ok: true,
      seededUserId: DEMO_USER_ID,
      createdMonitors,
      totalSampleFixtures: sampleDefinitions.length,
    }),
  );
}

seedDemoWorkspace()
  .catch((error: unknown) => {
    console.error("Failed to seed demo workspace:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
