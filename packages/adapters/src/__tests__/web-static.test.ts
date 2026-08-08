// SPDX-License-Identifier: Apache-2.0
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { CaptureFailureError, WebStaticAdapter } from "../index.js";

describe("WebStaticAdapter", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
    servers.length = 0;
  });

  async function startHtmlServer(
    handler: http.RequestListener,
  ): Promise<{ port: number; origin: string }> {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    return { port: address.port, origin: `http://127.0.0.1:${address.port}` };
  }

  it("captures normalized text, title, ETag, and unique CSS selector content", async () => {
    const server = await startHtmlServer((_req, res) => {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        ETag: '"v1-etag"',
      });
      res.end(`
        <html>
          <head><title>Store Demo</title></head>
          <body>
            <div class="banner">Promo <span class="noise">ignore me</span></div>
            <div data-testid="price">  $79.00  </div>
            <script>console.log("do not capture")</script>
          </body>
        </html>
      `);
    });

    const adapter = new WebStaticAdapter({
      allowedPorts: [server.port],
      allowLoopbackForTests: true,
    });

    const capture = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000001",
      target: new URL(`${server.origin}/product`),
      config: { cssSelector: '[data-testid="price"]' },
      signal: new AbortController().signal,
    });

    expect(capture.sourceType).toBe("WEB_STATIC");
    expect(capture.contentText).toBe("$79.00");
    expect(capture.sourceRevision).toBe('"v1-etag"');
    expect(capture.structuredData.title).toBe("Store Demo");
    expect(capture.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("flags missing and ambiguous CSS selectors explicitly instead of guessing", async () => {
    const server = await startHtmlServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<div><span class="item">One</span><span class="item">Two</span></div>`);
    });

    const adapter = new WebStaticAdapter({
      allowedPorts: [server.port],
      allowLoopbackForTests: true,
    });

    await expect(
      adapter.capture({
        monitorId: "m1",
        target: new URL(`${server.origin}/`),
        config: { cssSelector: "#missing" },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "SELECTOR_NOT_FOUND", retryable: false });

    await expect(
      adapter.capture({
        monitorId: "m1",
        target: new URL(`${server.origin}/`),
        config: { cssSelector: ".item" },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "SELECTOR_AMBIGUOUS", retryable: false });
  });

  it("classifies 403, 429 with Retry-After, and anti-bot challenges visibly", async () => {
    const server = await startHtmlServer((req, res) => {
      if (req.url === "/403") {
        res.writeHead(403, { "Content-Type": "text/html" });
        res.end("Forbidden");
        return;
      }
      if (req.url === "/429") {
        res.writeHead(429, { "Content-Type": "text/plain", "Retry-After": "120" });
        res.end("Slow down");
        return;
      }
      res.writeHead(403, { "Content-Type": "text/html", "cf-mitigated": "challenge" });
      res.end('<div class="cf-turnstile"></div>');
    });

    const adapter = new WebStaticAdapter({
      allowedPorts: [server.port],
      allowLoopbackForTests: true,
    });

    await expect(
      adapter.capture({
        monitorId: "m1",
        target: new URL(`${server.origin}/403`),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "ACCESS_DENIED", retryable: false, httpStatus: 403 });

    await expect(
      adapter.capture({
        monitorId: "m1",
        target: new URL(`${server.origin}/429`),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
      httpStatus: 429,
      retryAfterSeconds: 120,
    });

    await expect(
      adapter.capture({
        monitorId: "m1",
        target: new URL(`${server.origin}/challenge`),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(CaptureFailureError);
  });

  it("never calls raw fetch() inside packages/adapters source code", () => {
    const adapterPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../web-static/adapter.ts",
    );
    const source = fs.readFileSync(adapterPath, "utf8");
    expect(source).not.toMatch(/\bfetch\s*\(/);
  });
});
