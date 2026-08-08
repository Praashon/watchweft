// SPDX-License-Identifier: Apache-2.0
import http from "node:http";
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { signWorkerRequest } from "@watchweft/security";
import { runIsolatedBrowserCapture } from "../capture.js";
import { createEgressProxyServer } from "../egress-proxy.js";
import {
  evaluateBrowserRequestPolicy,
  isBrowserIsolationConfigured,
  parseBrowserWorkerEnv,
} from "../policy.js";
import { createBrowserWorkerServer } from "../server.js";

function sendConnectThroughProxy(
  proxyPort: number,
  authority: string,
): Promise<{ statusCode: number; rawHeaders: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: "127.0.0.1", port: proxyPort }, () => {
      socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
    });

    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      if (buffer.includes("\r\n\r\n")) {
        const firstLine = buffer.split("\r\n")[0] ?? "";
        const codeMatch = firstLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
        socket.destroy();
        resolve({
          statusCode: codeMatch?.[1] ? Number.parseInt(codeMatch[1], 10) : 0,
          rawHeaders: buffer,
        });
      }
    });
    socket.on("error", reject);
  });
}

describe("browser-worker isolation and egress-proxy boundaries", () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const fn = closers.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it("refuses Playwright execution when egress proxy isolation is unconfigured", async () => {
    const env = parseBrowserWorkerEnv({ NODE_ENV: "test" });
    expect(isBrowserIsolationConfigured(env)).toBe(false);

    await expect(
      runIsolatedBrowserCapture(env, {
        monitorId: "00000000-0000-4000-8000-000000000001",
        targetUrl: "https://example.com",
      }),
    ).rejects.toThrow("BROWSER_ISOLATION_UNAVAILABLE");

    expect(evaluateBrowserRequestPolicy("file:///etc/passwd", "document").allowed).toBe(false);
    expect(evaluateBrowserRequestPolicy("http://169.254.169.254/latest", "xhr").allowed).toBe(
      false,
    );
    expect(evaluateBrowserRequestPolicy("ws://example.com/ws", "websocket").allowed).toBe(false);
    expect(evaluateBrowserRequestPolicy("https://example.com/page", "document").allowed).toBe(true);
  });

  it("requires valid signed worker auth and returns 503 when isolation is off", async () => {
    const secret = "test-worker-signing-secret-at-least-32-bytes";
    const server = createBrowserWorkerServer(
      parseBrowserWorkerEnv({
        NODE_ENV: "test",
        WORKER_SIGNING_SECRET: secret,
      }),
    );

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => server.close(() => resolve())));
    const addr = server.address() as net.AddressInfo;

    const body = JSON.stringify({
      monitorId: "00000000-0000-4000-8000-000000000001",
      targetUrl: "https://example.com",
    });
    const signed = signWorkerRequest({
      secret,
      timestampSec: Math.floor(Date.now() / 1000),
      method: "POST",
      path: "/capture",
      body,
    });

    const unconfiguredRes = await fetch(`http://127.0.0.1:${addr.port}/capture`, {
      method: "POST",
      headers: { "content-type": "application/json", ...signed },
      body,
    });
    expect(unconfiguredRes.status).toBe(503);

    const serverWithIsolation = createBrowserWorkerServer(
      parseBrowserWorkerEnv({
        NODE_ENV: "test",
        WORKER_SIGNING_SECRET: secret,
        CAPTURE_EGRESS_PROXY_URL: "http://127.0.0.1:3128",
      }),
    );
    await new Promise<void>((resolve) => serverWithIsolation.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => serverWithIsolation.close(() => resolve())));
    const addr2 = serverWithIsolation.address() as net.AddressInfo;

    const unauthorizedRes = await fetch(`http://127.0.0.1:${addr2.port}/capture`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(unauthorizedRes.status).toBe(401);
  });

  it("blocks HTTP and CONNECT proxy requests to loopback, RFC1918, metadata, IPv6 ULA, mapped IPv6, disallowed ports, and mixed DNS", async () => {
    const proxy = createEgressProxyServer({
      dnsResolver: async (hostname) => {
        if (hostname === "mixed.attacker.example") {
          return [
            { address: "93.184.216.34", family: 4 },
            { address: "10.0.0.5", family: 4 },
          ];
        }
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });

    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => proxy.close(() => resolve())));
    const proxyPort = (proxy.address() as net.AddressInfo).port;

    const blockedConnectTargets = [
      "127.0.0.1:443",
      "169.254.169.254:80",
      "10.0.0.1:443",
      "[::1]:443",
      "[::ffff:127.0.0.1]:443",
      "[fc00::1]:443",
      "93.184.216.34:5432",
      "mixed.attacker.example:443",
    ];

    for (const target of blockedConnectTargets) {
      const res = await sendConnectThroughProxy(proxyPort, target);
      expect(res.statusCode).toBe(403);
    }

    // Also test plain HTTP forward-proxy request to metadata IP.
    const httpBlockedStatus = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: proxyPort,
          method: "GET",
          path: "http://169.254.169.254/latest/meta-data/",
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end();
    });
    expect(httpBlockedStatus).toBe(403);
  });
});
