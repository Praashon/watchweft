// SPDX-License-Identifier: Apache-2.0
import http from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { safeFetch, type DnsResolver } from "../index.js";

describe("safeFetch SSRF and transport controls", () => {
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
    return {
      port: address.port,
      origin: `http://127.0.0.1:${address.port}`,
    };
  }

  it("blocks private, loopback, metadata, and mixed public+private DNS answers before connecting", async () => {
    await expect(safeFetch("http://127.0.0.1/")).rejects.toMatchObject({
      code: "BLOCKED_LOOPBACK",
    });

    await expect(safeFetch("http://169.254.169.254/latest/meta-data/")).rejects.toMatchObject({
      code: "BLOCKED_LINK_LOCAL_METADATA",
    });

    const mixedDns: DnsResolver = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];

    await expect(
      safeFetch("https://mixed.example/", { dnsResolver: mixedDns }),
    ).rejects.toMatchObject({
      code: "MIXED_DNS_ANSWER",
    });
  });

  it("defeats DNS rebinding by pinning the validated address per hop", async () => {
    const fixture = await startFixtureServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<p>host:${req.headers.host ?? ""}</p>`);
    });

    let lookupCount = 0;
    const rebindingDns: DnsResolver = async () => {
      lookupCount += 1;
      if (lookupCount === 1) {
        return [{ address: "127.0.0.1", family: 4 }];
      }
      // Subsequent lookup would point elsewhere if transport re-queried DNS.
      return [{ address: "10.254.254.254", family: 4 }];
    };

    const response = await safeFetch(`http://rebind.test:${fixture.port}/page`, {
      allowedPorts: [fixture.port],
      dnsResolver: rebindingDns,
      allowLoopbackForTests: true,
    });

    expect(lookupCount).toBe(1);
    expect(response.status).toBe(200);
    expect(response.bodyText).toContain(`host:rebind.test:${fixture.port}`);
  });

  it("blocks redirects to metadata or private targets and caps redirect hops", async () => {
    const fixture = await startFixtureServer((req, res) => {
      if (req.url === "/to-metadata") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
        return;
      }
      if (req.url === "/to-private") {
        res.writeHead(302, { Location: "http://10.0.0.1/internal" });
        res.end();
        return;
      }
      res.writeHead(302, { Location: `/loop?n=${Date.now()}` });
      res.end();
    });

    await expect(
      safeFetch(`http://127.0.0.1:${fixture.port}/to-metadata`, {
        allowedPorts: [80, 443, fixture.port],
        allowLoopbackForTests: true,
      }),
    ).rejects.toMatchObject({
      code: "BLOCKED_LINK_LOCAL_METADATA",
    });

    await expect(
      safeFetch(`http://127.0.0.1:${fixture.port}/to-private`, {
        allowedPorts: [80, 443, fixture.port],
        allowLoopbackForTests: true,
      }),
    ).rejects.toMatchObject({
      code: "BLOCKED_PRIVATE_IP",
    });

    await expect(
      safeFetch(`http://127.0.0.1:${fixture.port}/loop`, {
        allowedPorts: [fixture.port],
        maxRedirects: 2,
        allowLoopbackForTests: true,
      }),
    ).rejects.toMatchObject({
      code: "REDIRECT_LIMIT_EXCEEDED",
    });
  });

  it("enforces MIME allowlist, decompressed response byte caps, and timeouts", async () => {
    const fixture = await startFixtureServer((req, res) => {
      if (req.url === "/binary") {
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        res.end("binary");
        return;
      }
      if (req.url === "/bomb") {
        const huge = Buffer.alloc(1024 * 128, 65);
        const gz = zlib.gzipSync(huge);
        res.writeHead(200, {
          "Content-Type": "text/html",
          "Content-Encoding": "gzip",
        });
        res.end(gz);
        return;
      }
      if (req.url === "/slow") {
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "text/html" });
          res.end("<p>late</p>");
        }, 400);
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<p>ok</p>");
    });

    await expect(
      safeFetch(`${fixture.origin}/binary`, {
        allowedPorts: [fixture.port],
        allowLoopbackForTests: true,
      }),
    ).rejects.toMatchObject({ code: "DISALLOWED_MIME_TYPE" });

    await expect(
      safeFetch(`${fixture.origin}/bomb`, {
        allowedPorts: [fixture.port],
        maxResponseBytes: 4096,
        allowLoopbackForTests: true,
      }),
    ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });

    await expect(
      safeFetch(`${fixture.origin}/slow`, {
        allowedPorts: [fixture.port],
        maxDurationMs: 75,
        allowLoopbackForTests: true,
      }),
    ).rejects.toMatchObject({ code: "REQUEST_TIMEOUT" });
  });
});
