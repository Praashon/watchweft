// SPDX-License-Identifier: Apache-2.0
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  AppleAppStoreAdapter,
  CaptureFailureError,
  FDroidAdapter,
  GooglePlayExperimentalAdapter,
  extractAppleAppTarget,
  extractFDroidPackageId,
  extractGooglePlayTarget,
} from "../index.js";

describe("App store adapters", () => {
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

  async function startFixtureServer(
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

  it("extracts Apple App Store, F-Droid, and Google Play targets strictly", () => {
    expect(extractAppleAppTarget("https://apps.apple.com/gb/app/demo/id123456789")).toEqual({
      appId: "123456789",
      country: "gb",
    });
    expect(extractAppleAppTarget("id123456789", "ca")).toEqual({
      appId: "123456789",
      country: "ca",
    });
    expect(extractAppleAppTarget("https://evil.example/id123456789")).toBeNull();

    expect(extractFDroidPackageId("org.example.app")).toBe("org.example.app");
    expect(extractFDroidPackageId("https://f-droid.org/en/packages/org.example.app/")).toBe(
      "org.example.app",
    );
    expect(extractFDroidPackageId("https://other.org/packages/org.example.app")).toBeNull();

    expect(
      extractGooglePlayTarget(
        "https://play.google.com/store/apps/details?id=com.example.app&gl=de&hl=de",
      ),
    ).toEqual({ packageId: "com.example.app", country: "de", language: "de" });
    expect(extractGooglePlayTarget("com.example.app")).toEqual({
      packageId: "com.example.app",
      country: "us",
      language: "en",
    });
  });

  it("captures Apple App Store metadata including text/javascript lookup payloads", async () => {
    let emptyResults = false;
    const server = await startFixtureServer((req, res) => {
      expect(req.url).toBe("/lookup?id=123456789&country=gb");
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      if (emptyResults) {
        res.end(JSON.stringify({ resultCount: 0, results: [] }));
        return;
      }
      res.end(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              trackId: 123456789,
              trackName: "Pocket Ledger",
              bundleId: "com.example.ledger",
              version: "3.2.1",
              currentVersionReleaseDate: "2026-10-12T00:00:00Z",
              releaseNotes: "Performance improvements",
              averageUserRating: 4.85,
              price: 4.99,
              currency: "gbp",
            },
          ],
        }),
      );
    });

    const adapter = new AppleAppStoreAdapter({
      apiBaseUrl: server.origin,
      allowLoopbackForTests: true,
    });

    const capture = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000010",
      target: new URL("https://apps.apple.com/gb/app/pocket-ledger/id123456789"),
      config: { country: "gb" },
      signal: new AbortController().signal,
    });

    expect(capture.sourceType).toBe("APP_APPLE_STORE");
    expect(capture.sourceRevision).toBe("3.2.1");
    expect(capture.structuredData.trackName).toBe("Pocket Ledger");
    expect(capture.structuredData.currency).toBe("GBP");
    expect(capture.numericObservation).toEqual({
      value: "4.99",
      currencyCode: "GBP",
      semanticType: "price",
    });

    emptyResults = true;
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000010",
        target: new URL("https://apps.apple.com/gb/app/pocket-ledger/id123456789"),
        config: { country: "gb" },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", retryable: false });
  });

  it("captures F-Droid suggestedVersionCode cleanly and fails explicitly on 404", async () => {
    let notFound = false;
    const server = await startFixtureServer((req, res) => {
      expect(req.url).toBe("/api/v1/packages/org.example.app");
      if (notFound) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          packageName: "org.example.app",
          suggestedVersionCode: 20400,
          packages: [{ versionName: "2.4.0", versionCode: 20400 }],
        }),
      );
    });

    const adapter = new FDroidAdapter({
      apiBaseUrl: server.origin,
      allowLoopbackForTests: true,
    });

    const capture = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000011",
      target: new URL("https://f-droid.org/packages/org.example.app/"),
      config: {},
      signal: new AbortController().signal,
    });

    expect(capture.sourceType).toBe("APP_FDROID");
    expect(capture.sourceRevision).toBe("20400");
    expect(capture.structuredData.version).toBe("2.4.0");
    expect(capture.structuredData.versionCode).toBe(20400);
    expect(capture.numericObservation).toEqual({ value: "20400", semanticType: "version" });

    notFound = true;
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000011",
        target: new URL("https://f-droid.org/packages/org.example.app/"),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(CaptureFailureError);
  });

  it("handles Experimental Google Play parsing, explicit warning, missing fields, and 403/unsupported pages", async () => {
    let scenario: "ldjson" | "partial" | "empty" | "blocked" = "ldjson";
    const server = await startFixtureServer((_req, res) => {
      if (scenario === "blocked") {
        res.writeHead(403, { "Content-Type": "text/html" });
        res.end("<html><body>Blocked</body></html>");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (scenario === "ldjson") {
        res.end(`
          <html>
            <head>
              <script type="application/ld+json">
                {
                  "@type": "SoftwareApplication",
                  "name": "Field Notes Pro",
                  "softwareVersion": "5.1.0",
                  "aggregateRating": { "ratingValue": 4.7 },
                  "offers": { "price": 2.49, "priceCurrency": "USD" }
                }
              </script>
            </head>
            <body><h1>Field Notes Pro</h1></body>
          </html>
        `);
        return;
      }
      if (scenario === "partial") {
        res.end(`<html><body><h1>Field Notes Free</h1><p>Varies with device</p></body></html>`);
        return;
      }
      res.end(`<html><body><div>No app structure here</div></body></html>`);
    });

    const adapter = new GooglePlayExperimentalAdapter({
      apiBaseUrl: server.origin,
      allowLoopbackForTests: true,
    });

    const fullCapture = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000012",
      target: new URL(
        "https://play.google.com/store/apps/details?id=com.example.notes&hl=en&gl=us",
      ),
      config: { country: "us", language: "en" },
      signal: new AbortController().signal,
    });

    expect(fullCapture.sourceType).toBe("APP_GOOGLE_PLAY_EXPERIMENTAL");
    expect(fullCapture.sourceRevision).toBe("5.1.0");
    expect(fullCapture.structuredData.experimental).toBe(true);
    expect(fullCapture.numericObservation).toEqual({
      value: "2.49",
      currencyCode: "USD",
      semanticType: "price",
    });
    expect(fullCapture.warnings.some((w) => w.startsWith("EXPERIMENTAL_ADAPTER:"))).toBe(true);

    scenario = "partial";
    const partialCapture = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000012",
      target: new URL(
        "https://play.google.com/store/apps/details?id=com.example.notes&hl=en&gl=us",
      ),
      config: { country: "us", language: "en" },
      signal: new AbortController().signal,
    });
    // Never fabricates missing version or price.
    expect(partialCapture.structuredData.appName).toBe("Field Notes Free");
    expect(partialCapture.structuredData.version).toBeNull();
    expect(partialCapture.structuredData.price).toBeNull();
    expect(partialCapture.numericObservation).toBeNull();

    scenario = "empty";
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000012",
        target: new URL(
          "https://play.google.com/store/apps/details?id=com.example.notes&hl=en&gl=us",
        ),
        config: { country: "us", language: "en" },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "PARSE_UNSUPPORTED", retryable: false });

    scenario = "blocked";
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000012",
        target: new URL(
          "https://play.google.com/store/apps/details?id=com.example.notes&hl=en&gl=us",
        ),
        config: { country: "us", language: "en" },
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "BLOCKED_BY_TARGET", retryable: false });
  });
});
