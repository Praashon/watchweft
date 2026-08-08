// SPDX-License-Identifier: Apache-2.0
import { computeTextDiff, type TextDiffResult } from "@watchweft/core";

export interface DemoSnapshotItem {
  id: string;
  capturedAt: string;
  isBaseline: boolean;
  label: string;
  contentText: string;
  numericDisplay: string | null;
  sourceRevision: string | null;
}

export interface DemoRuleItem {
  id: string;
  name: string;
  plainSummary: string;
  cooldownLabel: string;
  statusLabel: string;
}

export interface DemoDeliveryItem {
  id: string;
  channelLabel: string;
  summary: string;
  observedAt: string;
  deliveryStatus: string;
}

export interface DemoMonitorFixture {
  id: string;
  isSampleData: true;
  name: string;
  sourceType: "WEB_STATIC" | "GITHUB_REPOSITORY" | "APP_APPLE_STORE";
  sourceLabel: string;
  targetDisplay: string;
  statusLabel: string;
  intervalLabel: string;
  baselineSnapshot: DemoSnapshotItem;
  updatedSnapshot: DemoSnapshotItem;
  diff: TextDiffResult;
  rule: DemoRuleItem;
  sampleDelivery: DemoDeliveryItem;
}

function buildDemoMonitorFixtures(): DemoMonitorFixture[] {
  const jacketBase =
    "Trail Rain Shell Jacket\nAvailability: In stock\nPrice: USD 149.00\nShipping: Free 2-day shipping";
  const jacketNext =
    "Trail Rain Shell Jacket\nAvailability: In stock\nPrice: USD 119.00\nShipping: Free 2-day shipping";

  const repoBase =
    "Repository: acme/monitoring-cli\nLatest release: v1.4.0\nPublished: 2026-09-10T14:00:00Z\nStars: 842";
  const repoNext =
    "Repository: acme/monitoring-cli\nLatest release: v1.5.0\nPublished: 2026-10-18T16:30:00Z\nStars: 891";

  const iosBase =
    "App: Pocket Ledger\nStorefront: US\nVersion: 3.1.2\nPrice: USD 4.99\nRelease notes: CSV import fixes.";
  const iosNext =
    "App: Pocket Ledger\nStorefront: US\nVersion: 3.2.0\nPrice: USD 4.99\nRelease notes: Added multi-currency ledger summaries.";

  return [
    {
      id: "demo-static-jacket",
      isSampleData: true,
      name: "Trail Rain Shell Jacket (Sample Store Page)",
      sourceType: "WEB_STATIC",
      sourceLabel: "Public web page",
      targetDisplay: "https://shop.example.com/gear/trail-jacket",
      statusLabel: "Watching",
      intervalLabel: "Checks every 30 minutes",
      baselineSnapshot: {
        id: "demo-snap-jacket-1",
        capturedAt: "2026-10-18T10:00:00.000Z",
        isBaseline: true,
        label: "First snapshot (starting baseline)",
        contentText: jacketBase,
        numericDisplay: "USD 149.00",
        sourceRevision: '"etag-jacket-v1"',
      },
      updatedSnapshot: {
        id: "demo-snap-jacket-2",
        capturedAt: "2026-10-18T14:30:00.000Z",
        isBaseline: false,
        label: "Price change observed",
        contentText: jacketNext,
        numericDisplay: "USD 119.00",
        sourceRevision: '"etag-jacket-v2"',
      },
      diff: computeTextDiff(jacketBase, jacketNext),
      rule: {
        id: "demo-rule-jacket",
        name: "Price drop alert",
        plainSummary: "Alert when price drops by at least $15.00 (USD)",
        cooldownLabel: "At most once every 24 hours",
        statusLabel: "Fired on latest change",
      },
      sampleDelivery: {
        id: "demo-deliv-jacket",
        channelLabel: "WatchWeft Inbox + Email",
        summary: "Price dropped from USD 149.00 to USD 119.00 (-20.1%)",
        observedAt: "2026-10-18T14:30:02.000Z",
        deliveryStatus: "Delivered (sample)",
      },
    },
    {
      id: "demo-github-release",
      isSampleData: true,
      name: "acme/monitoring-cli Releases (Sample Repository)",
      sourceType: "GITHUB_REPOSITORY",
      sourceLabel: "GitHub repository",
      targetDisplay: "https://github.com/acme/monitoring-cli",
      statusLabel: "Watching",
      intervalLabel: "Checks every hour",
      baselineSnapshot: {
        id: "demo-snap-repo-1",
        capturedAt: "2026-10-17T08:00:00.000Z",
        isBaseline: true,
        label: "First snapshot (starting baseline)",
        contentText: repoBase,
        numericDisplay: "1.4.0",
        sourceRevision: '"etag-repo-140"',
      },
      updatedSnapshot: {
        id: "demo-snap-repo-2",
        capturedAt: "2026-10-18T16:35:00.000Z",
        isBaseline: false,
        label: "New release observed",
        contentText: repoNext,
        numericDisplay: "1.5.0",
        sourceRevision: '"etag-repo-150"',
      },
      diff: computeTextDiff(repoBase, repoNext),
      rule: {
        id: "demo-rule-repo",
        name: "New version published",
        plainSummary: "Alert when a new GitHub release tag is published",
        cooldownLabel: "Every new tag",
        statusLabel: "Fired on latest change",
      },
      sampleDelivery: {
        id: "demo-deliv-repo",
        channelLabel: "Discord Webhook",
        summary: "New release v1.5.0 published on acme/monitoring-cli",
        observedAt: "2026-10-18T16:35:03.000Z",
        deliveryStatus: "Delivered (sample)",
      },
    },
    {
      id: "demo-apple-app",
      isSampleData: true,
      name: "Pocket Ledger iOS Listing (Sample App Store)",
      sourceType: "APP_APPLE_STORE",
      sourceLabel: "Apple App Store",
      targetDisplay: "https://apps.apple.com/us/app/id123456789",
      statusLabel: "Watching",
      intervalLabel: "Checks every 6 hours",
      baselineSnapshot: {
        id: "demo-snap-ios-1",
        capturedAt: "2026-10-15T12:00:00.000Z",
        isBaseline: true,
        label: "First snapshot (starting baseline)",
        contentText: iosBase,
        numericDisplay: "3.1.2",
        sourceRevision: "3.1.2",
      },
      updatedSnapshot: {
        id: "demo-snap-ios-2",
        capturedAt: "2026-10-18T18:00:00.000Z",
        isBaseline: false,
        label: "App update observed",
        contentText: iosNext,
        numericDisplay: "3.2.0",
        sourceRevision: "3.2.0",
      },
      diff: computeTextDiff(iosBase, iosNext),
      rule: {
        id: "demo-rule-ios",
        name: "Version bump notification",
        plainSummary: "Alert when the store version increases",
        cooldownLabel: "Every new version",
        statusLabel: "Fired on latest change",
      },
      sampleDelivery: {
        id: "demo-deliv-ios",
        channelLabel: "WatchWeft Inbox",
        summary: "Version increased from 3.1.2 to 3.2.0",
        observedAt: "2026-10-18T18:00:01.000Z",
        deliveryStatus: "Delivered (sample)",
      },
    },
  ];
}

export const DEMO_FIXTURES: DemoMonitorFixture[] = buildDemoMonitorFixtures();
