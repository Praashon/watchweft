// SPDX-License-Identifier: Apache-2.0
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { verifyWorkerRequest } from "@watchweft/security";
import { ZodError } from "zod";
import { runIsolatedBrowserCapture } from "./capture.js";
import {
  isBrowserIsolationConfigured,
  parseBrowserWorkerEnv,
  type BrowserWorkerEnv,
} from "./policy.js";

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function readBoundedBody(req: IncomingMessage, maxBytes = 65536): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createBrowserWorkerServer(env: BrowserWorkerEnv): http.Server {
  return http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url ?? "/", "http://localhost");

    if (req.method === "GET" && parsedUrl.pathname === "/health/live") {
      sendJson(res, 200, {
        status: "ok",
        service: "browser-worker",
        isolationConfigured: isBrowserIsolationConfigured(env),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (req.method !== "POST" || parsedUrl.pathname !== "/capture") {
      sendJson(res, 404, { error: "not_found" });
      return;
    }

    if (!env.WORKER_SIGNING_SECRET) {
      sendJson(res, 503, { error: "worker_signing_secret_unconfigured" });
      return;
    }

    if (!isBrowserIsolationConfigured(env)) {
      sendJson(res, 503, { error: "browser_isolation_unavailable" });
      return;
    }

    let rawBody: string;
    try {
      rawBody = await readBoundedBody(req);
    } catch {
      sendJson(res, 413, { error: "payload_too_large" });
      return;
    }

    const signature =
      typeof req.headers["x-watchweft-signature"] === "string"
        ? req.headers["x-watchweft-signature"]
        : undefined;
    const timestamp =
      typeof req.headers["x-watchweft-timestamp"] === "string"
        ? req.headers["x-watchweft-timestamp"]
        : undefined;

    const valid = verifyWorkerRequest({
      secret: env.WORKER_SIGNING_SECRET,
      signatureHeader: signature,
      timestampHeader: timestamp,
      method: "POST",
      path: parsedUrl.pathname,
      body: rawBody,
    });

    if (!valid) {
      sendJson(res, 401, { error: "invalid_worker_signature" });
      return;
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      sendJson(res, 400, { error: "invalid_json" });
      return;
    }

    try {
      const result = await runIsolatedBrowserCapture(env, parsedBody);
      sendJson(res, 200, { ok: true, result });
    } catch (error: unknown) {
      if (error instanceof ZodError) {
        sendJson(res, 400, { error: "validation_error" });
        return;
      }
      sendJson(res, 500, { error: "browser_capture_failed" });
    }
  });
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const env = parseBrowserWorkerEnv();
  const server = createBrowserWorkerServer(env);
  server.listen(env.BROWSER_WORKER_PORT, env.BROWSER_WORKER_HOST, () => {
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "info",
        service: "browser-worker",
        message: "Browser worker listening",
        host: env.BROWSER_WORKER_HOST,
        port: env.BROWSER_WORKER_PORT,
        isolationConfigured: isBrowserIsolationConfigured(env),
      }),
    );
  });
}
