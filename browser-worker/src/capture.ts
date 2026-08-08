// SPDX-License-Identifier: Apache-2.0
import { chromium } from "playwright-core";
import { z } from "zod";
import {
  evaluateBrowserRequestPolicy,
  isBrowserIsolationConfigured,
  type BrowserWorkerEnv,
} from "./policy.js";

export const BrowserCaptureRequestSchema = z.object({
  monitorId: z.string().uuid(),
  targetUrl: z.string().url().max(2048),
  cssSelector: z.string().trim().min(1).max(500).optional(),
  fallbackSelectors: z.array(z.string().trim().min(1).max(500)).max(5).default([]),
  captureScreenshot: z.boolean().default(false),
  timeoutMs: z.coerce.number().int().min(1000).max(45000).default(15000),
});

export type BrowserCaptureRequest = z.infer<typeof BrowserCaptureRequestSchema>;

export interface BrowserCaptureResponse {
  finalUrl: string;
  httpStatus: number | null;
  title: string | null;
  bodyText: string;
  resolvedSelector: string | null;
  selectorMatchCount: number;
  usedFallbackIndex: number | null;
  screenshotPngBase64: string | null;
}

const MAX_SCREENSHOT_BYTES = 1_572_864;

export async function runIsolatedBrowserCapture(
  env: BrowserWorkerEnv,
  rawRequest: unknown,
): Promise<BrowserCaptureResponse> {
  if (!isBrowserIsolationConfigured(env)) {
    throw new Error("BROWSER_ISOLATION_UNAVAILABLE");
  }

  const request = BrowserCaptureRequestSchema.parse(rawRequest);
  const proxyServer = env.CAPTURE_EGRESS_PROXY_URL!;
  const timeoutMs = Math.min(request.timeoutMs, env.MAX_CAPTURE_DURATION_MS);

  const browser = await chromium.launch({
    headless: true,
    executablePath: env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    proxy: {
      server: proxyServer,
    },
  });

  try {
    const context = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: false,
      ignoreHTTPSErrors: false,
      viewport: { width: 1280, height: 800 },
      userAgent: "WatchWeft-Browser/0.1 (+https://github.com/watchweft/watchweft; public-monitor)",
    });

    try {
      await context.route("**/*", async (route) => {
        const req = route.request();
        const policy = evaluateBrowserRequestPolicy(req.url(), req.resourceType());
        if (!policy.allowed) {
          await route.abort("blockedbyclient");
          return;
        }
        await route.continue();
      });

      const page = await context.newPage();
      const response = await page.goto(request.targetUrl, {
        waitUntil: "domcontentloaded",
        timeout: timeoutMs,
      });

      // Allow brief client-side hydration settle without blocking indefinitely.
      await page
        .waitForLoadState("networkidle", { timeout: Math.min(3000, timeoutMs) })
        .catch(() => undefined);

      const finalUrl = page.url();
      const httpStatus = response ? response.status() : null;
      const title = (await page.title().catch(() => "")) || null;

      let resolvedSelector: string | null = null;
      let selectorMatchCount = 1;
      let usedFallbackIndex: number | null = null;
      let extractedText = "";

      if (request.cssSelector) {
        const primaryCount = await page.locator(request.cssSelector).count();
        if (primaryCount === 1) {
          resolvedSelector = request.cssSelector;
          extractedText =
            (await page
              .locator(request.cssSelector)
              .first()
              .innerText()
              .catch(() => "")) ?? "";
        } else if (primaryCount > 1) {
          selectorMatchCount = primaryCount;
          resolvedSelector = null;
        } else {
          selectorMatchCount = 0;
          for (let idx = 0; idx < request.fallbackSelectors.length; idx += 1) {
            const fb = request.fallbackSelectors[idx];
            if (!fb) continue;
            const fbCount = await page.locator(fb).count();
            if (fbCount === 1) {
              resolvedSelector = fb;
              selectorMatchCount = 1;
              usedFallbackIndex = idx;
              extractedText =
                (await page
                  .locator(fb)
                  .first()
                  .innerText()
                  .catch(() => "")) ?? "";
              break;
            }
          }
        }
      } else {
        extractedText =
          (await page
            .locator("body")
            .innerText()
            .catch(() => "")) ?? "";
      }

      let screenshotPngBase64: string | null = null;
      if (request.captureScreenshot) {
        const pngBuffer = await page.screenshot({ type: "png", fullPage: false });
        if (pngBuffer.byteLength <= MAX_SCREENSHOT_BYTES) {
          screenshotPngBase64 = pngBuffer.toString("base64");
        }
      }

      return {
        finalUrl,
        httpStatus,
        title,
        bodyText: extractedText.slice(0, 500_000),
        resolvedSelector,
        selectorMatchCount,
        usedFallbackIndex,
        screenshotPngBase64,
      };
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
