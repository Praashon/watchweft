// SPDX-License-Identifier: Apache-2.0
"use client";

import type { NotificationChannelType } from "@watchweft/db";
import { AlertCircle, Bell, CheckCircle2, Plus, RefreshCw, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import type {
  SerializedChannel,
  SerializedNotificationDelivery,
  SerializedNotificationItem,
} from "@/services/notifications";

interface AlertsClientProps {
  initialItems: SerializedNotificationItem[];
  initialUnreadCount: number;
  initialDeliveries: SerializedNotificationDelivery[];
  initialChannels: SerializedChannel[];
}

type AddChannelType = Exclude<NotificationChannelType, "IN_APP">;

function getDeliveryLabel(state: SerializedNotificationItem["state"]): string {
  switch (state) {
    case "SENT":
      return "Sent";
    case "PENDING":
      return "Waiting to send";
    case "IN_PROGRESS":
      return "Sending";
    case "RETRY_SCHEDULED":
      return "Retrying soon";
    case "FAILED_PERMANENT":
      return "Delivery failed";
    case "SUPPRESSED_DUPLICATE":
      return "Already sent";
  }
}

function getChannelTypeLabel(type: NotificationChannelType): string {
  switch (type) {
    case "IN_APP":
      return "WatchWeft Inbox";
    case "DISCORD":
      return "Discord";
    case "TELEGRAM":
      return "Telegram";
    case "EMAIL":
      return "Email";
    case "WEBHOOK":
      return "Webhook";
    case "WEB_PUSH":
      return "Browser Push";
  }
}

function formatLocalTimestamp(isoUtc: string): string {
  const d = new Date(isoUtc);
  return Number.isNaN(d.getTime()) ? isoUtc : d.toLocaleString();
}

export function AlertsClient({
  initialItems,
  initialUnreadCount,
  initialDeliveries,
  initialChannels,
}: AlertsClientProps) {
  const [items, setItems] = useState<SerializedNotificationItem[]>(initialItems);
  const [unreadCount, setUnreadCount] = useState<number>(initialUnreadCount);
  const [deliveries, setDeliveries] = useState<SerializedNotificationDelivery[]>(initialDeliveries);
  const [channels, setChannels] = useState<SerializedChannel[]>(initialChannels);

  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [channelType, setChannelType] = useState<AddChannelType>("DISCORD");
  const [label, setLabel] = useState("");
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState("");
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [emailAddress, setEmailAddress] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [pushEndpoint, setPushEndpoint] = useState("");
  const [pushP256dh, setPushP256dh] = useState("");
  const [pushAuth, setPushAuth] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [savingChannel, setSavingChannel] = useState(false);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    setBannerError(null);
    try {
      const [notifRes, chanRes] = await Promise.all([
        fetch("/api/notifications?limit=30", { cache: "no-store" }),
        fetch("/api/channels", { cache: "no-store" }),
      ]);
      if (notifRes.ok) {
        const notifData = (await notifRes.json()) as {
          items?: SerializedNotificationItem[];
          unreadCount?: number;
          deliveries?: SerializedNotificationDelivery[];
        };
        if (notifData.items) setItems(notifData.items);
        if (typeof notifData.unreadCount === "number") setUnreadCount(notifData.unreadCount);
        if (notifData.deliveries) setDeliveries(notifData.deliveries);
      }
      if (chanRes.ok) {
        const chanData = (await chanRes.json()) as { channels?: SerializedChannel[] };
        if (chanData.channels) setChannels(chanData.channels);
      }
    } catch {
      setBannerError("Could not refresh your alerts and destinations.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  async function handleMarkRead(outboxId?: string): Promise<void> {
    setBannerError(null);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(outboxId ? { outboxId } : {}),
      });
      if (!res.ok) {
        setBannerError("Could not mark alerts as read.");
        return;
      }
      await refreshAll();
    } catch {
      setBannerError("Network error while updating alert status.");
    }
  }

  function buildChannelConfigPayload(): Record<string, unknown> {
    switch (channelType) {
      case "DISCORD":
        return { webhookUrl: discordWebhookUrl.trim() };
      case "TELEGRAM":
        return { botToken: telegramBotToken.trim(), chatId: telegramChatId.trim() };
      case "EMAIL":
        return { email: emailAddress.trim() };
      case "WEBHOOK":
        return { url: webhookUrl.trim(), signingSecret: webhookSecret.trim() };
      case "WEB_PUSH":
        return {
          endpoint: pushEndpoint.trim(),
          keys: { p256dh: pushP256dh.trim(), auth: pushAuth.trim() },
        };
    }
  }

  async function handleAddChannel(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setFormError(null);
    setSavingChannel(true);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: channelType,
          label: label.trim(),
          config: buildChannelConfigPayload(),
        }),
      });
      const payload = (await res.json()) as {
        error?: { message?: string; issues?: Array<{ message: string }> };
      };
      if (!res.ok) {
        setFormError(
          payload.error?.issues?.[0]?.message ??
            payload.error?.message ??
            "Could not save alert destination.",
        );
        return;
      }
      setModalOpen(false);
      setLabel("");
      setDiscordWebhookUrl("");
      setTelegramBotToken("");
      setTelegramChatId("");
      setEmailAddress("");
      setWebhookUrl("");
      setWebhookSecret("");
      setPushEndpoint("");
      setPushP256dh("");
      setPushAuth("");
      setBannerSuccess("Alert destination saved securely.");
      await refreshAll();
    } catch {
      setFormError("Network error while saving destination.");
    } finally {
      setSavingChannel(false);
    }
  }

  async function handleTestChannel(channel: SerializedChannel): Promise<void> {
    setBusyId(channel.id);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch(`/api/channels/${channel.id}/test`, { method: "POST" });
      const payload = (await res.json()) as {
        outcome?: { ok: boolean; errorMessage?: string | null };
        error?: { message?: string };
      };
      if (res.ok && payload.outcome?.ok) {
        setBannerSuccess(`Test alert sent to "${channel.label}".`);
      } else {
        setBannerError(
          payload.outcome?.errorMessage ??
            payload.error?.message ??
            `Test failed for "${channel.label}".`,
        );
      }
      await refreshAll();
    } catch {
      setBannerError("Network error while sending test alert.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleChannel(channel: SerializedChannel): Promise<void> {
    setBusyId(channel.id);
    setBannerError(null);
    try {
      const res = await fetch(`/api/channels/${channel.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !channel.enabled }),
      });
      if (!res.ok) {
        setBannerError("Could not update alert destination.");
        return;
      }
      await refreshAll();
    } catch {
      setBannerError("Network error while updating alert destination.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteChannel(channel: SerializedChannel): Promise<void> {
    setBusyId(channel.id);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch(`/api/channels/${channel.id}`, { method: "DELETE" });
      if (!res.ok) {
        setBannerError("Could not remove alert destination.");
        return;
      }
      setBannerSuccess(`Removed "${channel.label}".`);
      await refreshAll();
    } catch {
      setBannerError("Network error while removing destination.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Alerts &amp; Delivery
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            See every alert WatchWeft triggered and choose where new alerts should be sent.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={refreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setModalOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add destination</span>
          </button>
        </div>
      </div>

      {bannerError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-3 text-xs text-[var(--status-error-text)]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError(null)} aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {bannerSuccess ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-3 text-xs text-[var(--status-ok-text)]"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bannerSuccess}</span>
          </div>
          <button type="button" onClick={() => setBannerSuccess(null)} aria-label="Dismiss notice">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Where Alerts Go ({channels.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Secrets and webhook addresses are stored encrypted and shown partially masked.
            </p>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {channels.map((channel) => (
            <div
              key={channel.id}
              className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {channel.label}
                  </span>
                  <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {getChannelTypeLabel(channel.type)}
                  </span>
                  <span
                    className={
                      channel.enabled
                        ? "rounded-[var(--radius-sm)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-ok-text)]"
                        : "rounded-[var(--radius-sm)] border border-[var(--status-neutral-border)] bg-[var(--status-neutral-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-neutral-text)]"
                    }
                  >
                    {channel.enabled ? "Active" : "Turned off"}
                  </span>
                  {channel.lastTestStatus ? (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Last test: {channel.lastTestStatus}
                    </span>
                  ) : null}
                </div>
                <div className="font-mono text-[11px] text-[var(--text-muted)]">
                  {channel.maskedPreview}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === channel.id}
                  onClick={() => void handleTestChannel(channel)}
                  className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-md)] border border-[var(--border-default)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
                >
                  <Send className="h-3 w-3" aria-hidden="true" />
                  <span>Send test</span>
                </button>

                {channel.type !== "IN_APP" ? (
                  <>
                    <button
                      type="button"
                      disabled={busyId === channel.id}
                      onClick={() => void handleToggleChannel(channel)}
                      className="inline-flex h-7 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
                    >
                      {channel.enabled ? "Turn off" : "Turn on"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === channel.id}
                      onClick={() => void handleDeleteChannel(channel)}
                      aria-label={`Remove ${channel.label}`}
                      className="inline-flex h-7 items-center rounded-[var(--radius-md)] border border-[var(--status-error-border)] px-2 text-[11px] text-[var(--status-error-text)] hover:bg-[var(--status-error-bg)] disabled:opacity-60"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Alert History ({unreadCount} unread)
            </h2>
          </div>

          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => void handleMarkRead()}
              className="rounded-[var(--radius-md)] border border-[var(--border-default)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Mark all read
            </button>
          ) : null}
        </div>

        {items.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[var(--text-secondary)]">
            No alerts yet. When one of your monitors sees a change that matches a rule, the alert
            will show here along with delivery confirmation.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {items.map((item) => {
              const itemDeliveries = deliveries.filter((d) => d.outboxId === item.id);
              const isUnread = item.channelType === "IN_APP" && item.readAt === null;

              return (
                <article
                  key={item.id}
                  className={isUnread ? "bg-[var(--accent-subtle)]/40 p-5" : "p-5"}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/dashboard/monitors/${item.monitorId}`}
                          className="text-xs font-semibold text-[var(--text-primary)] hover:underline"
                        >
                          {item.payload.monitorName}
                        </Link>
                        <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                          {getChannelTypeLabel(item.channelType)}
                        </span>
                        <span
                          className={
                            item.state === "SENT"
                              ? "rounded-[var(--radius-sm)] border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-ok-text)]"
                              : item.state === "FAILED_PERMANENT"
                                ? "rounded-[var(--radius-sm)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-error-text)]"
                                : "rounded-[var(--radius-sm)] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1.5 py-0.5 text-[11px] text-[var(--status-warn-text)]"
                          }
                        >
                          {getDeliveryLabel(item.state)}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-primary)]">{item.payload.summary}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Observed: {formatLocalTimestamp(item.payload.observedAt)}
                      </p>
                      {item.lastErrorMessage ? (
                        <p className="text-[11px] text-[var(--status-error-text)]">
                          {item.lastErrorMessage}
                        </p>
                      ) : null}
                    </div>

                    {isUnread ? (
                      <button
                        type="button"
                        onClick={() => void handleMarkRead(item.id)}
                        className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        Mark read
                      </button>
                    ) : null}
                  </div>

                  {itemDeliveries.length > 0 ? (
                    <details className="mt-2 text-[11px] text-[var(--text-secondary)]">
                      <summary className="cursor-pointer hover:text-[var(--text-primary)]">
                        Delivery attempts ({itemDeliveries.length})
                      </summary>
                      <ul className="mt-1 space-y-1 pl-3 font-mono">
                        {itemDeliveries.map((attempt) => (
                          <li key={attempt.id}>
                            Attempt {attempt.attemptNumber}: {attempt.status} at{" "}
                            {formatLocalTimestamp(attempt.attemptedAt)}
                            {attempt.errorCode ? ` (${attempt.errorCode})` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-channel-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2
                id="add-channel-heading"
                className="text-sm font-semibold text-[var(--text-primary)]"
              >
                Add Alert Destination
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAddChannel(e)} className="mt-4 space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="channel-type"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Where to send alerts
                </label>
                <select
                  id="channel-type"
                  value={channelType}
                  onChange={(e) => setChannelType(e.target.value as AddChannelType)}
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                >
                  <option value="DISCORD">Discord channel webhook</option>
                  <option value="TELEGRAM">Telegram bot chat</option>
                  <option value="EMAIL">Email address</option>
                  <option value="WEBHOOK">Custom signed HTTPS webhook</option>
                  <option value="WEB_PUSH">Browser Web Push subscription</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="channel-label"
                  className="block text-xs font-medium text-[var(--text-primary)]"
                >
                  Name for this destination
                </label>
                <input
                  id="channel-label"
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Price Alerts Discord"
                  className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                />
              </div>

              {channelType === "DISCORD" ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="discord-url"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Discord Webhook URL
                  </label>
                  <input
                    id="discord-url"
                    type="url"
                    required
                    value={discordWebhookUrl}
                    onChange={(e) => setDiscordWebhookUrl(e.target.value)}
                    placeholder="https://discord.com/api/webhooks/..."
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                  />
                </div>
              ) : null}

              {channelType === "TELEGRAM" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="tg-token"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      Bot token
                    </label>
                    <input
                      id="tg-token"
                      type="password"
                      required
                      value={telegramBotToken}
                      onChange={(e) => setTelegramBotToken(e.target.value)}
                      placeholder="123456:ABC..."
                      className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="tg-chat"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      Chat ID
                    </label>
                    <input
                      id="tg-chat"
                      type="text"
                      required
                      value={telegramChatId}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      placeholder="-1001234567890"
                      className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                </div>
              ) : null}

              {channelType === "EMAIL" ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="email-addr"
                    className="block text-xs font-medium text-[var(--text-primary)]"
                  >
                    Email address
                  </label>
                  <input
                    id="email-addr"
                    type="email"
                    required
                    value={emailAddress}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    placeholder="you@example.com"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 text-xs text-[var(--text-primary)]"
                  />
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Requires server email delivery credentials (SMTP or Resend) to be configured.
                  </p>
                </div>
              ) : null}

              {channelType === "WEBHOOK" ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="wh-url"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      HTTPS Webhook URL
                    </label>
                    <input
                      id="wh-url"
                      type="url"
                      required
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://example.com/webhooks/watchweft"
                      className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="wh-secret"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      Signing secret (minimum 16 characters)
                    </label>
                    <input
                      id="wh-secret"
                      type="password"
                      required
                      minLength={16}
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder="Shared secret used to sign requests"
                      className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Generic webhooks use at-least-once delivery and include signed timestamp
                    headers.
                  </p>
                </div>
              ) : null}

              {channelType === "WEB_PUSH" ? (
                <div className="space-y-2.5">
                  <input
                    type="url"
                    required
                    value={pushEndpoint}
                    onChange={(e) => setPushEndpoint(e.target.value)}
                    placeholder="https://push.example/subscription/..."
                    aria-label="Push endpoint URL"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                  />
                  <input
                    type="text"
                    required
                    value={pushP256dh}
                    onChange={(e) => setPushP256dh(e.target.value)}
                    placeholder="p256dh key"
                    aria-label="Push p256dh key"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                  />
                  <input
                    type="text"
                    required
                    value={pushAuth}
                    onChange={(e) => setPushAuth(e.target.value)}
                    placeholder="auth secret"
                    aria-label="Push auth secret"
                    className="h-9 w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-primary)]"
                  />
                </div>
              ) : null}

              {formError ? (
                <div
                  role="alert"
                  className="rounded-[var(--radius-md)] border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error-text)]"
                >
                  {formError}
                </div>
              ) : null}

              <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 rounded-[var(--radius-md)] border border-[var(--border-default)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingChannel}
                  className="h-9 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {savingChannel ? "Saving..." : "Save destination"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </main>
  );
}
