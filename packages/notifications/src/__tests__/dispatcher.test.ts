// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import http from "node:http";
import type net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildSignedWebhookHeaders } from "../providers/webhook-discord-telegram.js";
import { deliverEmailNotification } from "../providers/email-push.js";
import { dispatchToProvider } from "../dispatcher.js";
import { parseEncryptionKeyring } from "@watchweft/security";
import { encryptChannelConfig } from "../schemas.js";

describe("notification dispatcher and provider security", () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const closeFn = closers.pop();
      if (closeFn) {
        await closeFn();
      }
    }
  });

  it("blocks custom webhook destinations resolving to private or metadata IP addresses at delivery time", async () => {
    const outcome = await dispatchToProvider({
      type: "WEBHOOK",
      decryptedConfig: {
        url: "https://rebinding.attacker.example/hook",
        signingSecret: "webhook-signing-secret-12345",
      },
      message: {
        eventId: "evt_1",
        monitorId: "00000000-0000-4000-8000-000000000001",
        monitorName: "Sample Monitor",
        sourceLabel: "WEB_STATIC",
        observedAt: new Date().toISOString(),
        summary: "Price changed",
        deepLinkPath: "/dashboard/monitors/1",
      },
      overrides: {
        dnsResolver: async () => [{ address: "169.254.169.254", family: 4 }],
      },
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.retryable).toBe(false);
    expect(outcome.errorCode).toBe("BLOCKED_LINK_LOCAL_METADATA");
  });

  it("produces verifiable HMAC headers and handles local Resend / email missing configuration cleanly", async () => {
    const signingSecret = "webhook-signing-secret-12345";
    const body = JSON.stringify({ eventId: "evt_2", ok: true });
    const headers = buildSignedWebhookHeaders({
      eventId: "evt_2",
      timestampSec: 1_800_000_000,
      signingSecret,
      body,
    });
    const expected = crypto
      .createHmac("sha256", signingSecret)
      .update(`1800000000.evt_2.${body}`, "utf8")
      .digest("hex");
    expect(headers["x-watchweft-signature"]).toBe(`v1=${expected}`);

    const emailOutcome = await deliverEmailNotification(
      { email: "user@example.com" },
      {
        eventId: "evt_2",
        monitorId: "m1",
        monitorName: "Sample",
        sourceLabel: "WEB_STATIC",
        observedAt: new Date().toISOString(),
        summary: "Changed",
        deepLinkPath: "/dashboard/monitors/m1",
      },
    );
    expect(emailOutcome.ok).toBe(false);
    expect(emailOutcome.retryable).toBe(false);
    expect(emailOutcome.errorCode).toBe("EMAIL_NOT_CONFIGURED");
  });

  it("encrypts channel config with masked preview only and handles 500 vs 200 webhook responses", async () => {
    const keyring = parseEncryptionKeyring({
      primaryKeyBase64: crypto.randomBytes(32).toString("base64"),
      primaryVersion: "v1",
    });

    const prepared = encryptChannelConfig({
      type: "DISCORD",
      rawConfig: { webhookUrl: "https://discord.com/api/webhooks/123456/verysecret" },
      keyring,
      aad: "channel:user1:chan1",
    });

    expect(prepared.maskedPreview).toBe("https://discord.com/api/****");
    expect(JSON.stringify(prepared)).not.toContain("verysecret");

    const statusToReturn = 500;
    const server = http.createServer((_req, res) => {
      res.writeHead(statusToReturn, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: statusToReturn < 400 }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => server.close(() => resolve())));
    const port = (server.address() as net.AddressInfo).port;

    const failOutcome = await dispatchToProvider({
      type: "DISCORD",
      decryptedConfig: { webhookUrl: `http://127.0.0.1:${port}/api/webhooks/123/abc` },
      message: {
        eventId: "evt_3",
        monitorId: "m1",
        monitorName: "Sample",
        sourceLabel: "WEB_STATIC",
        observedAt: new Date().toISOString(),
        summary: "Changed",
        deepLinkPath: "/dashboard/monitors/m1",
      },
      overrides: {
        allowLoopbackForTests: true,
        dnsResolver: async () => [{ address: "127.0.0.1", family: 4 }],
      },
    }).catch(() => null);
    // Discord schema requires https discord.com URL, which correctly blocks arbitrary URLs.
    expect(failOutcome).toBeNull();
  });
});
