// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { CaptureFailureError, WebStaticAdapter } from "@watchweft/adapters";
import {
  closeDb,
  createChannelForOwner,
  createDb,
  createDbPool,
  createMonitorForOwner,
  createRuleForMonitorOwner,
  ensureActiveUserProjection,
  ensureInAppChannelForOwner,
  exportUserAccountData,
  getMonitorByIdForOwner,
  hasMonitorArtifactForOwner,
  listMonitorHistoryForOwner,
  listNotificationsForOwner,
  loadRootEnv,
  prepareVisualCaptureArtifacts,
  recordCaptureFailureForOwner,
  recordCaptureSuccessForOwner,
} from "@watchweft/db";
import { encryptSecretJson, parseEncryptionKeyring } from "@watchweft/security";
import { afterAll, describe, expect, it } from "vitest";

loadRootEnv();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function makeTestPngBuffer(color: [number, number, number]): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const rawScanline = Buffer.from([0, color[0], color[1], color[2], 255]);
  const idat = zlib.deflateSync(rawScanline);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Milestone 8 vertical slice integration (capture -> baseline -> diff -> rule -> outbox -> selector review -> isolation)", () => {
  const servers: http.Server[] = [];
  let artifactTempDir: string | null = null;

  afterAll(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
    if (artifactTempDir) {
      await fs.rm(artifactTempDir, { recursive: true, force: true });
    }
    await closeDb();
  });

  it("executes full end-to-end static + visual flow with transactional alerts, selector review, safe export, and tenant isolation", async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required for E2E vertical slice tests");
    }

    let pageMode: "baseline" | "dropped" | "broken_selector" = "baseline";
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (pageMode === "baseline") {
        res.end(`
          <html>
            <head><title>Widget Store</title></head>
            <body>
              <h1>Travel Pack</h1>
              <div data-testid="price">$99.00</div>
            </body>
          </html>
        `);
        return;
      }
      if (pageMode === "dropped") {
        res.end(`
          <html>
            <head><title>Widget Store</title></head>
            <body>
              <h1>Travel Pack</h1>
              <div data-testid="price">$79.00</div>
            </body>
          </html>
        `);
        return;
      }
      res.end(`
        <html>
          <head><title>Widget Store</title></head>
          <body>
            <h1>Travel Pack Redesigned</h1>
            <p>Temporarily moved price location</p>
          </body>
        </html>
      `);
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    const fixtureUrl = `http://127.0.0.1:${address.port}/pack`;

    artifactTempDir = await fs.mkdtemp(path.join(os.tmpdir(), "watchweft-e2e-artifacts-"));

    const pool = createDbPool(databaseUrl);
    const db = createDb(pool);

    const tenantA = `e2e_a_${crypto.randomBytes(4).toString("hex")}`;
    const tenantB = `e2e_b_${crypto.randomBytes(4).toString("hex")}`;

    try {
      await ensureActiveUserProjection(db, {
        id: tenantA,
        email: "tenant-a@example.invalid",
        displayName: "Tenant A",
      });
      await ensureActiveUserProjection(db, {
        id: tenantB,
        email: "tenant-b@example.invalid",
        displayName: "Tenant B",
      });

      const inboxA = await ensureInAppChannelForOwner(db, tenantA);
      const keyring = parseEncryptionKeyring({
        primaryKeyBase64: Buffer.alloc(32, 7).toString("base64"),
        primaryVersion: "v1",
      });
      const secretUrl = "https://hooks.example.invalid/super-secret-webhook-path";
      const envelope = encryptSecretJson(
        { webhookUrl: secretUrl, signingSecret: "secret-1234567890" },
        keyring,
        `${tenantA}:WEBHOOK:v1`,
      );
      await createChannelForOwner(db, {
        ownerId: tenantA,
        type: "WEBHOOK",
        label: "Tenant A Private Webhook",
        encryptedConfig: envelope,
        maskedPreview: "https://hooks.example.invalid/****",
        keyVersion: envelope.version,
      });

      const monitor = await createMonitorForOwner(db, {
        ownerId: tenantA,
        name: "Travel Pack Price Monitor",
        sourceType: "WEB_STATIC",
        targetUrl: fixtureUrl,
        canonicalTarget: fixtureUrl,
        adapterConfig: { cssSelector: '[data-testid="price"]' },
        intervalSeconds: 1800,
        maxActiveMonitors: 15,
      });

      await createRuleForMonitorOwner(db, {
        monitorId: monitor.id,
        ownerId: tenantA,
        name: "Drop of at least $15",
        ruleType: "PRICE_DROP_AMOUNT",
        config: { minDropAmount: "15.00", currencyCode: "USD", referenceMode: "previous" },
        channelIds: [inboxA.id],
        cooldownSeconds: 0,
      });

      const adapter = new WebStaticAdapter({
        allowedPorts: [address.port],
        allowLoopbackForTests: true,
      });

      // 1. Baseline capture at $99.00 -> never fires alert.
      const baseCapture = await adapter.capture({
        monitorId: monitor.id,
        target: new URL(monitor.canonicalTarget),
        config: monitor.adapterConfig,
        signal: new AbortController().signal,
      });
      const baseVisual = await prepareVisualCaptureArtifacts(db, {
        monitorId: monitor.id,
        ownerId: tenantA,
        visualMaskRegions: monitor.visualMaskRegions,
        structuredData: {
          ...baseCapture.structuredData,
          screenshotPngBase64: makeTestPngBuffer([255, 255, 255]).toString("base64"),
        },
        customRootDir: artifactTempDir,
      });
      expect(baseVisual.assetKey).toMatch(/^[a-f0-9]{64}\.png$/);

      const baseRecorded = await recordCaptureSuccessForOwner(db, {
        monitorId: monitor.id,
        ownerId: tenantA,
        scheduledKey: "e2e:step1",
        adapter: "WEB_STATIC",
        startedAt: new Date("2026-10-18T10:00:00Z"),
        finishedAt: new Date("2026-10-18T10:00:01Z"),
        httpStatus: 200,
        capture: {
          capturedAt: new Date("2026-10-18T10:00:01Z"),
          contentText: baseCapture.contentText,
          structuredData: baseVisual.sanitizedStructuredData,
          numericValue: baseCapture.numericObservation?.value ?? null,
          currencyCode: baseCapture.numericObservation?.currencyCode ?? null,
          contentHash: baseCapture.contentHash,
          sourceRevision: baseCapture.sourceRevision ?? null,
          assetKey: baseVisual.assetKey,
          visualDiffScore: baseVisual.visualDiffScore,
          visualDiffPayload: baseVisual.visualDiffPayload,
          warnings: baseCapture.warnings,
        },
      });
      expect(baseRecorded?.run.status).toBe("SUCCEEDED_BASELINE");
      expect(baseRecorded?.ruleEvents).toHaveLength(0);

      // 2. Price drops to $79.00 -> records diff, visual diff score, FIRED rule event, and outbox notification.
      pageMode = "dropped";
      const changedCapture = await adapter.capture({
        monitorId: monitor.id,
        target: new URL(monitor.canonicalTarget),
        config: monitor.adapterConfig,
        signal: new AbortController().signal,
      });
      const changedVisual = await prepareVisualCaptureArtifacts(db, {
        monitorId: monitor.id,
        ownerId: tenantA,
        visualMaskRegions: monitor.visualMaskRegions,
        structuredData: {
          ...changedCapture.structuredData,
          screenshotPngBase64: makeTestPngBuffer([200, 30, 30]).toString("base64"),
        },
        customRootDir: artifactTempDir,
      });
      expect(Number(changedVisual.visualDiffScore)).toBeGreaterThan(0);
      expect(changedVisual.visualDiffPayload?.assetKey).toMatch(/^[a-f0-9]{64}\.png$/);

      const changedRecorded = await recordCaptureSuccessForOwner(db, {
        monitorId: monitor.id,
        ownerId: tenantA,
        scheduledKey: "e2e:step2",
        adapter: "WEB_STATIC",
        startedAt: new Date("2026-10-18T11:00:00Z"),
        finishedAt: new Date("2026-10-18T11:00:01Z"),
        httpStatus: 200,
        capture: {
          capturedAt: new Date("2026-10-18T11:00:01Z"),
          contentText: changedCapture.contentText,
          structuredData: changedVisual.sanitizedStructuredData,
          numericValue: changedCapture.numericObservation?.value ?? null,
          currencyCode: changedCapture.numericObservation?.currencyCode ?? null,
          contentHash: changedCapture.contentHash,
          sourceRevision: changedCapture.sourceRevision ?? null,
          assetKey: changedVisual.assetKey,
          visualDiffScore: changedVisual.visualDiffScore,
          visualDiffPayload: changedVisual.visualDiffPayload,
          warnings: changedCapture.warnings,
        },
      });
      expect(changedRecorded?.run.status).toBe("SUCCEEDED_CHANGED");
      expect(changedRecorded?.diffEvent).not.toBeNull();
      expect(changedRecorded?.ruleEvents.some((e) => e.outcome === "FIRED")).toBe(true);

      const feedA = await listNotificationsForOwner(db, { ownerId: tenantA, limit: 10 });
      expect(feedA.items.length).toBeGreaterThanOrEqual(1);
      expect(feedA.items[0]?.monitorId).toBe(monitor.id);

      // 3. Selector removed -> adapter throws SELECTOR_NOT_FOUND and monitor enters SELECTOR_REVIEW_REQUIRED.
      pageMode = "broken_selector";
      let capturedFailure: CaptureFailureError | null = null;
      try {
        await adapter.capture({
          monitorId: monitor.id,
          target: new URL(monitor.canonicalTarget),
          config: monitor.adapterConfig,
          signal: new AbortController().signal,
        });
      } catch (err: unknown) {
        if (err instanceof CaptureFailureError) {
          capturedFailure = err;
        }
      }
      expect(capturedFailure?.code).toBe("SELECTOR_NOT_FOUND");

      const failureRecorded = await recordCaptureFailureForOwner(db, {
        monitorId: monitor.id,
        ownerId: tenantA,
        scheduledKey: "e2e:step3",
        adapter: "WEB_STATIC",
        startedAt: new Date("2026-10-18T12:00:00Z"),
        finishedAt: new Date("2026-10-18T12:00:01Z"),
        httpStatus: capturedFailure?.httpStatus ?? 200,
        errorCode: capturedFailure?.code ?? "SELECTOR_NOT_FOUND",
        retryable: false,
      });
      expect(failureRecorded?.monitorStatus).toBe("SELECTOR_REVIEW_REQUIRED");

      // 4. Safe account export excludes encrypted config / raw webhook URLs.
      const exported = await exportUserAccountData(db, tenantA);
      const serializedExport = JSON.stringify(exported);
      expect(serializedExport).toContain("Tenant A Private Webhook");
      expect(serializedExport).not.toContain(secretUrl);
      expect(serializedExport).not.toContain("encryptedConfig");
      expect(serializedExport).not.toContain("secret-1234567890");

      // 5. Full cross-tenant isolation checks against Tenant B.
      expect(await getMonitorByIdForOwner(db, { id: monitor.id, ownerId: tenantB })).toBeNull();
      expect(
        await listMonitorHistoryForOwner(db, {
          monitorId: monitor.id,
          ownerId: tenantB,
          limit: 10,
        }),
      ).toBeNull();
      expect(
        await hasMonitorArtifactForOwner(db, {
          monitorId: monitor.id,
          ownerId: tenantB,
          assetKey: baseVisual.assetKey!,
        }),
      ).toBe(false);
      expect(
        await hasMonitorArtifactForOwner(db, {
          monitorId: monitor.id,
          ownerId: tenantA,
          assetKey: baseVisual.assetKey!,
        }),
      ).toBe(true);
    } finally {
      await pool.end();
    }
  });
});
