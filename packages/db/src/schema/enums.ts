// SPDX-License-Identifier: Apache-2.0
import { pgEnum } from "drizzle-orm/pg-core";

export const sourceTypeEnum = pgEnum("source_type", [
  "WEB_STATIC",
  "WEB_PLAYWRIGHT",
  "APP_APPLE_STORE",
  "APP_FDROID",
  "APP_GOOGLE_PLAY_EXPERIMENTAL",
  "GITHUB_PROFILE",
  "GITHUB_REPOSITORY",
]);

export const monitorStatusEnum = pgEnum("monitor_status", [
  "ACTIVE",
  "PAUSED",
  "DEGRADED",
  "SELECTOR_REVIEW_REQUIRED",
  "ERROR",
]);

export const webhookProviderEnum = pgEnum("webhook_provider", ["CLERK", "GITHUB"]);

export const webhookProcessingStatusEnum = pgEnum("webhook_processing_status", [
  "RECEIVED",
  "PROCESSED",
  "IGNORED",
  "FAILED",
]);

export const runStatusEnum = pgEnum("run_status", [
  "SUCCEEDED_BASELINE",
  "SUCCEEDED_UNCHANGED",
  "SUCCEEDED_CHANGED",
  "FAILED_RETRYABLE",
  "FAILED_PERMANENT",
  "BLOCKED",
  "SELECTOR_REVIEW_REQUIRED",
]);

export const ruleTypeEnum = pgEnum("rule_type", [
  "ANY_TEXT_CHANGE",
  "KEYWORD_APPEARS",
  "KEYWORD_DISAPPEARS",
  "NUMBER_BELOW",
  "NUMBER_ABOVE",
  "PRICE_DROP_AMOUNT",
  "PRICE_DROP_PERCENT",
  "VERSION_INCREASE",
  "STOCK_AVAILABLE",
  "GITHUB_NEW_RELEASE",
  "GITHUB_REPOSITORY_CREATED",
  "GITHUB_PROFILE_FIELD_CHANGED",
]);

export const ruleEventOutcomeEnum = pgEnum("rule_event_outcome", [
  "FIRED",
  "MUTED_COOLDOWN",
  "MUTED_DISARMED",
  "MUTED_DUPLICATE",
  "WARNING_UNCOMPARABLE",
]);

export const notificationChannelTypeEnum = pgEnum("notification_channel_type", [
  "IN_APP",
  "DISCORD",
  "TELEGRAM",
  "WEBHOOK",
  "EMAIL",
  "WEB_PUSH",
]);

export const notificationDeliveryStateEnum = pgEnum("notification_delivery_state", [
  "PENDING",
  "IN_PROGRESS",
  "SENT",
  "RETRY_SCHEDULED",
  "FAILED_PERMANENT",
  "SUPPRESSED_DUPLICATE",
]);

export type SourceType = (typeof sourceTypeEnum.enumValues)[number];
export type MonitorStatus = (typeof monitorStatusEnum.enumValues)[number];
export type WebhookProvider = (typeof webhookProviderEnum.enumValues)[number];
export type WebhookProcessingStatus = (typeof webhookProcessingStatusEnum.enumValues)[number];
export type RunStatus = (typeof runStatusEnum.enumValues)[number];
export type DbRuleType = (typeof ruleTypeEnum.enumValues)[number];
export type DbRuleEventOutcome = (typeof ruleEventOutcomeEnum.enumValues)[number];
export type NotificationChannelType = (typeof notificationChannelTypeEnum.enumValues)[number];
export type NotificationDeliveryState = (typeof notificationDeliveryStateEnum.enumValues)[number];
