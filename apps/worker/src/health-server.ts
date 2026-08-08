// SPDX-License-Identifier: Apache-2.0
import http, { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { DatabaseReadinessResult } from "@watchweft/db";

export interface HealthServerOptions {
  host: string;
  port: number;
  checkReadiness: () => Promise<DatabaseReadinessResult>;
  checkQueueReady?: () => boolean;
  startedAtMs?: number;
}

export interface RunningHealthServer {
  server: Server;
  host: string;
  port: number;
  close(): Promise<void>;
}

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

function getPathname(req: IncomingMessage): string {
  const rawUrl = req.url ?? "/";
  const parsed = new URL(rawUrl, "http://localhost");
  return parsed.pathname;
}

export function createHealthServer(options: HealthServerOptions): Server {
  const startedAtMs = options.startedAtMs ?? Date.now();

  return http.createServer((req, res) => {
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }

    const pathname = getPathname(req);

    if (pathname === "/health/live") {
      const uptimeSeconds = Math.floor((Date.now() - startedAtMs) / 1000);
      sendJson(res, 200, {
        status: "ok",
        service: "worker",
        uptimeSeconds: Math.max(0, uptimeSeconds),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (pathname === "/health/ready") {
      const queueReady = options.checkQueueReady ? options.checkQueueReady() : true;
      options
        .checkReadiness()
        .then((readiness) => {
          if (readiness.ok && queueReady) {
            sendJson(res, 200, {
              status: "ready",
              service: "worker",
              checks: {
                database: "ok",
                ...(options.checkQueueReady ? { queue: "ok" } : {}),
              },
              latencyMs: readiness.latencyMs,
              timestamp: new Date().toISOString(),
            });
            return;
          }

          sendJson(res, 503, {
            status: "not_ready",
            service: "worker",
            checks: {
              database: readiness.ok ? "ok" : "unavailable",
              ...(options.checkQueueReady ? { queue: queueReady ? "ok" : "unavailable" } : {}),
            },
            timestamp: new Date().toISOString(),
          });
        })
        .catch(() => {
          sendJson(res, 503, {
            status: "not_ready",
            service: "worker",
            checks: {
              database: "unavailable",
              ...(options.checkQueueReady ? { queue: queueReady ? "ok" : "unavailable" } : {}),
            },
            timestamp: new Date().toISOString(),
          });
        });
      return;
    }

    sendJson(res, 404, { error: "not_found" });
  });
}

export async function startHealthServer(
  options: HealthServerOptions,
): Promise<RunningHealthServer> {
  const server = createHealthServer(options);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(options.port, options.host);
  });

  const address = server.address();
  const resolvedPort =
    typeof address === "object" && address !== null ? address.port : options.port;

  return {
    server,
    host: options.host,
    port: resolvedPort,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      }),
  };
}
