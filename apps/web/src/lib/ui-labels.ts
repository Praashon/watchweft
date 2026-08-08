// SPDX-License-Identifier: Apache-2.0
import type { RuleType, SourceType } from "@watchweft/core";
import type { MonitorStatus, RunStatus } from "@watchweft/db";

export interface SourceDescriptor {
  sourceType: SourceType;
  label: string;
  shortDescription: string;
  targetLabel: string;
  targetPlaceholder: string;
  targetHelp: string;
  badgeText?: string;
  supportsVisualPicker: boolean;
  defaultRuleType: RuleType;
}

export const SOURCE_DESCRIPTORS: Record<SourceType, SourceDescriptor> = {
  WEB_STATIC: {
    sourceType: "WEB_STATIC",
    label: "Public Web Page",
    shortDescription: "Fast monitoring for product pages, documentation, announcements, and blogs.",
    targetLabel: "Web page link",
    targetPlaceholder: "https://example.com/pricing",
    targetHelp: "Paste any public https:// web page URL.",
    supportsVisualPicker: true,
    defaultRuleType: "ANY_TEXT_CHANGE",
  },
  WEB_PLAYWRIGHT: {
    sourceType: "WEB_PLAYWRIGHT",
    label: "Rendered Web Page",
    shortDescription:
      "Browser-rendered capture for pages whose content loads after scripts run. Requires isolated browser worker.",
    targetLabel: "Web page link",
    targetPlaceholder: "https://example.com/app",
    targetHelp: "Requires the isolated browser worker to be enabled in deployment settings.",
    badgeText: "Requires Browser Worker",
    supportsVisualPicker: true,
    defaultRuleType: "ANY_TEXT_CHANGE",
  },
  GITHUB_REPOSITORY: {
    sourceType: "GITHUB_REPOSITORY",
    label: "GitHub Repository",
    shortDescription: "Watches latest software releases, version tags, and repository status.",
    targetLabel: "Repository name or link",
    targetPlaceholder: "owner/repo or https://github.com/owner/repo",
    targetHelp: "Enter owner/repo (for example vercel/next.js) or the full github.com link.",
    supportsVisualPicker: false,
    defaultRuleType: "GITHUB_NEW_RELEASE",
  },
  GITHUB_PROFILE: {
    sourceType: "GITHUB_PROFILE",
    label: "GitHub Profile",
    shortDescription:
      "Watches public profile bio, company, location, website link, and public repository count.",
    targetLabel: "Username or profile link",
    targetPlaceholder: "octocat or https://github.com/octocat",
    targetHelp:
      "Note: GitHub public event history only covers recent activity and can have upstream delays.",
    supportsVisualPicker: false,
    defaultRuleType: "GITHUB_PROFILE_FIELD_CHANGED",
  },
  APP_APPLE_STORE: {
    sourceType: "APP_APPLE_STORE",
    label: "Apple App Store",
    shortDescription: "Watches iOS/macOS app version numbers, release notes, and listed price.",
    targetLabel: "App Store link or numeric App ID",
    targetPlaceholder: "https://apps.apple.com/us/app/id123456789",
    targetHelp: "Paste the apps.apple.com listing link or just the numeric App ID.",
    supportsVisualPicker: false,
    defaultRuleType: "VERSION_INCREASE",
  },
  APP_FDROID: {
    sourceType: "APP_FDROID",
    label: "F-Droid App Listing",
    shortDescription: "Watches open-source Android package version names and version codes.",
    targetLabel: "F-Droid link or package ID",
    targetPlaceholder: "org.mozilla.fennec_fdroid",
    targetHelp: "Enter the reverse-domain package ID or f-droid.org package URL.",
    supportsVisualPicker: false,
    defaultRuleType: "VERSION_INCREASE",
  },
  APP_GOOGLE_PLAY_EXPERIMENTAL: {
    sourceType: "APP_GOOGLE_PLAY_EXPERIMENTAL",
    label: "Google Play Store",
    shortDescription:
      "Best-effort check of public store pages. Google does not provide an official universal public API, so some listings may omit version or block checks.",
    targetLabel: "Google Play link or package ID",
    targetPlaceholder: "com.example.app or https://play.google.com/store/apps/details?id=...",
    targetHelp:
      "Experimental source: WatchWeft never guesses missing fields when a store listing omits them.",
    badgeText: "Experimental",
    supportsVisualPicker: false,
    defaultRuleType: "ANY_TEXT_CHANGE",
  },
};

export interface StatusPresentation {
  label: string;
  tone: "success" | "warning" | "error" | "neutral";
  helpText: string;
}

export function getMonitorStatusPresentation(status: MonitorStatus): StatusPresentation {
  switch (status) {
    case "ACTIVE":
      return {
        label: "Watching",
        tone: "success",
        helpText: "Scheduled checks are running normally.",
      };
    case "PAUSED":
      return {
        label: "Paused",
        tone: "neutral",
        helpText: "Automatic checks are paused until you resume them.",
      };
    case "DEGRADED":
      return {
        label: "Retrying",
        tone: "warning",
        helpText: "A temporary issue occurred on the last check. WatchWeft will retry soon.",
      };
    case "SELECTOR_REVIEW_REQUIRED":
      return {
        label: "Needs selection fix",
        tone: "error",
        helpText:
          "The website layout changed and WatchWeft could not find the exact part you selected. Pick it again below to resume.",
      };
    case "ERROR":
      return {
        label: "Needs attention",
        tone: "error",
        helpText:
          "Checks stopped because the page blocked access or could not be reached. Review the details below.",
      };
  }
}

export function getRunStatusPresentation(status: RunStatus): StatusPresentation {
  switch (status) {
    case "SUCCEEDED_BASELINE":
      return {
        label: "First snapshot saved",
        tone: "neutral",
        helpText: "This initial capture established the starting baseline.",
      };
    case "SUCCEEDED_CHANGED":
      return {
        label: "Change found",
        tone: "success",
        helpText: "Content differed from the previous snapshot.",
      };
    case "SUCCEEDED_UNCHANGED":
      return {
        label: "No change",
        tone: "neutral",
        helpText: "Page matched the latest saved snapshot.",
      };
    case "SELECTOR_REVIEW_REQUIRED":
      return {
        label: "Selected part missing",
        tone: "error",
        helpText: "The tracked area of the page was missing or matched multiple elements.",
      };
    case "BLOCKED":
      return {
        label: "Blocked by site",
        tone: "error",
        helpText: "The target website refused access or presented a bot protection screen.",
      };
    case "FAILED_RETRYABLE":
      return {
        label: "Temporary error",
        tone: "warning",
        helpText: "Network timeout or temporary rate limit. Scheduled to retry automatically.",
      };
    case "FAILED_PERMANENT":
      return {
        label: "Check failed",
        tone: "error",
        helpText: "Target returned not found or an unsupported page layout.",
      };
  }
}

export function explainCaptureError(errorCode: string | null): {
  title: string;
  suggestion: string;
} {
  switch (errorCode) {
    case "SELECTOR_NOT_FOUND":
      return {
        title: "Tracked section not found",
        suggestion:
          "The page structure likely changed. Use Fix Selection to choose the element again, or switch to whole-page tracking.",
      };
    case "SELECTOR_AMBIGUOUS":
      return {
        title: "Selection matched more than one item",
        suggestion:
          "Multiple parts of the page now match this selection. Use Fix Selection to pick a more specific spot.",
      };
    case "BLOCKED_BY_TARGET":
    case "ACCESS_DENIED":
      return {
        title: "Website blocked automated access",
        suggestion:
          "This website uses strict bot protection or requires signing in. WatchWeft does not bypass logins or anti-bot gates.",
      };
    case "RATE_LIMITED":
      return {
        title: "Too many requests to the site",
        suggestion:
          "The site asked WatchWeft to slow down. Increase the check interval or wait for the automatic retry.",
      };
    case "NOT_FOUND":
      return {
        title: "Page or listing was not found",
        suggestion: "Verify that the URL, repository name, or app ID still exists publicly.",
      };
    case "SSRF_BLOCKED":
      return {
        title: "Address rejected by safety rules",
        suggestion:
          "Only supported public web links are allowed. Private network addresses and non-web protocols are blocked.",
      };
    case "PARSE_UNSUPPORTED":
      return {
        title: "Page format not supported",
        suggestion: "The response did not contain readable HTML or structured listing fields.",
      };
    case "BROWSER_ISOLATION_UNAVAILABLE":
      return {
        title: "Isolated browser worker is not configured",
        suggestion:
          "Enable the isolated browser worker service or switch this monitor to Public Web Page.",
      };
    case "TRANSPORT_ERROR":
      return {
        title: "Connection timed out",
        suggestion: "The site took too long to respond. WatchWeft will automatically try again.",
      };
    default:
      return {
        title: "Check could not complete",
        suggestion: "Verify the target address works in a public browser and check again.",
      };
  }
}

export const FREQUENCY_PRESETS: Array<{ label: string; seconds: number; hint: string }> = [
  { label: "Every 15 minutes", seconds: 900, hint: "Best for active releases or stock checks" },
  { label: "Every 30 minutes", seconds: 1800, hint: "Balanced default schedule" },
  { label: "Every hour", seconds: 3600, hint: "Gentle on upstream sites" },
  { label: "Every 6 hours", seconds: 21600, hint: "Good for daily news and app listings" },
  { label: "Once a day", seconds: 86400, hint: "Low-frequency daily check" },
];

export function formatIntervalPlain(seconds: number): string {
  const exact = FREQUENCY_PRESETS.find((p) => p.seconds === seconds);
  if (exact) {
    return exact.label;
  }
  if (seconds < 3600) {
    return `Every ${Math.max(1, Math.round(seconds / 60))} minutes`;
  }
  if (seconds < 86400) {
    const hours = Math.round(seconds / 3600);
    return hours === 1 ? "Every hour" : `Every ${hours} hours`;
  }
  const days = Math.round(seconds / 86400);
  return days === 1 ? "Once a day" : `Every ${days} days`;
}

export function formatObservedTime(isoUtc: string, timeZone = "UTC"): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    return isoUtc;
  }
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatRuleSentence(ruleType: RuleType, config: Record<string, unknown>): string {
  switch (ruleType) {
    case "ANY_TEXT_CHANGE":
      return "Alert whenever the watched text changes.";
    case "KEYWORD_APPEARS": {
      const word = typeof config.keyword === "string" ? config.keyword : "keyword";
      return `Alert when "${word}" appears on the page.`;
    }
    case "KEYWORD_DISAPPEARS": {
      const word = typeof config.keyword === "string" ? config.keyword : "keyword";
      return `Alert when "${word}" disappears from the page.`;
    }
    case "NUMBER_BELOW": {
      const threshold = typeof config.threshold === "string" ? config.threshold : "threshold";
      const cur = typeof config.currencyCode === "string" ? ` ${config.currencyCode}` : "";
      return `Alert when the tracked number drops below ${threshold}${cur}.`;
    }
    case "NUMBER_ABOVE": {
      const threshold = typeof config.threshold === "string" ? config.threshold : "threshold";
      const cur = typeof config.currencyCode === "string" ? ` ${config.currencyCode}` : "";
      return `Alert when the tracked number rises above ${threshold}${cur}.`;
    }
    case "PRICE_DROP_AMOUNT": {
      const amt = typeof config.minDropAmount === "string" ? config.minDropAmount : "0";
      const cur = typeof config.currencyCode === "string" ? config.currencyCode : "";
      return `Alert when the price drops by at least ${amt} ${cur}.`;
    }
    case "PRICE_DROP_PERCENT": {
      const pct = typeof config.minDropPercent === "string" ? config.minDropPercent : "0";
      const cur = typeof config.currencyCode === "string" ? ` (${config.currencyCode})` : "";
      return `Alert when the price drops by at least ${pct}%${cur}.`;
    }
    case "VERSION_INCREASE":
      return "Alert when a higher version number is detected.";
    case "STOCK_AVAILABLE":
      return "Alert when availability changes to in stock.";
    case "GITHUB_NEW_RELEASE":
      return "Alert when the GitHub repository publishes a new release.";
    case "GITHUB_REPOSITORY_CREATED":
      return "Alert when this GitHub profile publishes a new public repository.";
    case "GITHUB_PROFILE_FIELD_CHANGED": {
      const fields = Array.isArray(config.fields)
        ? config.fields.filter((f): f is string => typeof f === "string")
        : ["bio", "company", "location", "blog"];
      return `Alert when any of these GitHub profile fields change: ${fields.join(", ")}.`;
    }
  }
}

export const RULE_TYPE_OPTIONS: Array<{
  ruleType: RuleType;
  label: string;
  description: string;
}> = [
  {
    ruleType: "ANY_TEXT_CHANGE",
    label: "Any change",
    description: "Send an alert whenever any part of the captured content changes.",
  },
  {
    ruleType: "KEYWORD_APPEARS",
    label: "Word or phrase appears",
    description: "Alert when a word such as 'Back in stock' starts appearing.",
  },
  {
    ruleType: "KEYWORD_DISAPPEARS",
    label: "Word or phrase disappears",
    description: "Alert when a word or notice is removed from the page.",
  },
  {
    ruleType: "PRICE_DROP_AMOUNT",
    label: "Price drops by fixed amount",
    description: "Alert when the currency price drops by at least a specific amount.",
  },
  {
    ruleType: "PRICE_DROP_PERCENT",
    label: "Price drops by percentage",
    description: "Alert when the currency price drops by a percentage.",
  },
  {
    ruleType: "NUMBER_BELOW",
    label: "Number drops below target",
    description: "Alert when a tracked number falls under a threshold.",
  },
  {
    ruleType: "NUMBER_ABOVE",
    label: "Number rises above target",
    description: "Alert when a tracked number climbs past a threshold.",
  },
  {
    ruleType: "VERSION_INCREASE",
    label: "Version increases",
    description: "Alert when an app version number goes up.",
  },
  {
    ruleType: "STOCK_AVAILABLE",
    label: "Back in stock",
    description: "Alert when availability turns from unavailable to in stock.",
  },
  {
    ruleType: "GITHUB_NEW_RELEASE",
    label: "New GitHub release",
    description: "Alert when a watched GitHub repository posts a new release tag.",
  },
  {
    ruleType: "GITHUB_REPOSITORY_CREATED",
    label: "New GitHub repository",
    description: "Alert when a watched GitHub user creates a new public repository.",
  },
  {
    ruleType: "GITHUB_PROFILE_FIELD_CHANGED",
    label: "GitHub profile info changed",
    description: "Alert when bio, company, location, website, or public stats change.",
  },
];

export const COMMON_TIMEZONES: string[] = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Australia/Sydney",
];
