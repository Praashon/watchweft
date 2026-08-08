// SPDX-License-Identifier: Apache-2.0
export class AccountDeletedError extends Error {
  readonly code = "ACCOUNT_DELETED";

  constructor(userId: string) {
    super(`Account ${userId} has been deleted`);
    this.name = "AccountDeletedError";
  }
}

export class MonitorQuotaExceededError extends Error {
  readonly code = "MONITOR_QUOTA_EXCEEDED";
  readonly maxActiveMonitors: number;

  constructor(maxActiveMonitors: number) {
    super(`Active monitor quota exceeded (limit: ${maxActiveMonitors})`);
    this.name = "MonitorQuotaExceededError";
    this.maxActiveMonitors = maxActiveMonitors;
  }
}

export class MonitorNotFoundError extends Error {
  readonly code = "MONITOR_NOT_FOUND";

  constructor(monitorId: string) {
    super(`Monitor ${monitorId} was not found`);
    this.name = "MonitorNotFoundError";
  }
}

export class RuleNotFoundError extends Error {
  readonly code = "RULE_NOT_FOUND";

  constructor(ruleId: string) {
    super(`Rule ${ruleId} was not found`);
    this.name = "RuleNotFoundError";
  }
}

export class RuleQuotaExceededError extends Error {
  readonly code = "RULE_QUOTA_EXCEEDED";
  readonly maxRulesPerMonitor: number;

  constructor(maxRulesPerMonitor: number) {
    super(`Rule quota exceeded for this monitor (limit: ${maxRulesPerMonitor})`);
    this.name = "RuleQuotaExceededError";
    this.maxRulesPerMonitor = maxRulesPerMonitor;
  }
}

export class ChannelNotFoundError extends Error {
  readonly code = "CHANNEL_NOT_FOUND";

  constructor(channelId: string) {
    super(`Notification channel ${channelId} was not found`);
    this.name = "ChannelNotFoundError";
  }
}
