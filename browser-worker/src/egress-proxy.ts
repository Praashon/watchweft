// SPDX-License-Identifier: Apache-2.0
import dns from "node:dns";
import http from "node:http";
import net from "node:net";
import { pathToFileURL } from "node:url";
import {
  classifyIpAddress,
  isValidIpLiteral,
  stripBracketsFromIpLiteral,
} from "@watchweft/security";

export interface EgressDnsRecord {
  address: string;
  family: 4 | 6;
}

export type EgressDnsResolver = (hostname: string) => Promise<EgressDnsRecord[]>;

export interface EgressProxyOptions {
  allowedPorts?: number[];
  dnsResolver?: EgressDnsResolver;
  requestTimeoutMs?: number;
}

const DEFAULT_ALLOWED_PORTS = new Set([80, 443]);

const defaultDnsResolver: EgressDnsResolver = async (hostname: string) => {
  const entries = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return entries.map((item) => ({
    address: item.address,
    family: item.family === 6 ? 6 : 4,
  }));
};

async function resolvePublicDestination(
  rawHost: string,
  port: number,
  allowedPorts: Set<number>,
  dnsResolver: EgressDnsResolver,
): Promise<{ address: string; family: 4 | 6; reason: string | null }> {
  if (!Number.isInteger(port) || !allowedPorts.has(port)) {
    return { address: "", family: 4, reason: "DISALLOWED_PORT" };
  }

  const host = stripBracketsFromIpLiteral(rawHost.trim());
  if (!host) {
    return { address: "", family: 4, reason: "INVALID_HOST" };
  }

  if (isValidIpLiteral(host)) {
    const check = classifyIpAddress(host);
    if (!check.allowed) {
      return { address: "", family: check.family, reason: check.reasonCode };
    }
    return { address: check.normalizedIp, family: check.family, reason: null };
  }

  let records: EgressDnsRecord[];
  try {
    records = await dnsResolver(host);
  } catch {
    return { address: "", family: 4, reason: "DNS_RESOLUTION_FAILED" };
  }

  if (records.length === 0) {
    return { address: "", family: 4, reason: "DNS_RESOLUTION_FAILED" };
  }

  let validCount = 0;
  let failureReason: string | null = null;
  for (const record of records) {
    const check = classifyIpAddress(record.address);
    if (check.allowed) {
      validCount += 1;
    } else if (!failureReason) {
      failureReason = check.reasonCode;
    }
  }

  if (failureReason) {
    return {
      address: "",
      family: 4,
      reason: validCount > 0 ? "MIXED_DNS_ANSWER" : failureReason,
    };
  }

  const chosen = records[0];
  if (!chosen) {
    return { address: "", family: 4, reason: "DNS_RESOLUTION_FAILED" };
  }
  return { address: chosen.address, family: chosen.family, reason: null };
}

function parseAuthority(
  authority: string,
  defaultPort: number,
): { host: string; port: number } | null {
  const trimmed = authority.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("[")) {
    const endBracket = trimmed.indexOf("]");
    if (endBracket === -1) {
      return null;
    }
    const host = trimmed.slice(1, endBracket);
    const rest = trimmed.slice(endBracket + 1);
    const port = rest.startsWith(":") ? Number.parseInt(rest.slice(1), 10) : defaultPort;
    return Number.isInteger(port) && port > 0 && port <= 65535 ? { host, port } : null;
  }

  const lastColon = trimmed.lastIndexOf(":");
  if (lastColon === -1) {
    return { host: trimmed, port: defaultPort };
  }
  const host = trimmed.slice(0, lastColon);
  const port = Number.parseInt(trimmed.slice(lastColon + 1), 10);
  return host && Number.isInteger(port) && port > 0 && port <= 65535 ? { host, port } : null;
}

export function createEgressProxyServer(options: EgressProxyOptions = {}): http.Server {
  const allowedPorts = new Set(options.allowedPorts ?? Array.from(DEFAULT_ALLOWED_PORTS));
  const dnsResolver = options.dnsResolver ?? defaultDnsResolver;
  const requestTimeoutMs = options.requestTimeoutMs ?? 15000;

  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url ?? "";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawUrl);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Invalid proxy request URL");
      return;
    }

    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Protocol blocked by egress policy");
      return;
    }

    const port = targetUrl.port
      ? Number.parseInt(targetUrl.port, 10)
      : targetUrl.protocol === "https:"
        ? 443
        : 80;

    const resolved = await resolvePublicDestination(
      targetUrl.hostname,
      port,
      allowedPorts,
      dnsResolver,
    );
    if (resolved.reason) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end(`Blocked by egress policy: ${resolved.reason}`);
      return;
    }

    const upstreamReq = http.request(
      {
        host: resolved.address,
        family: resolved.family,
        port,
        method: req.method ?? "GET",
        path: `${targetUrl.pathname}${targetUrl.search}`,
        headers: {
          ...req.headers,
          host: targetUrl.host,
        },
        timeout: requestTimeoutMs,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );

    upstreamReq.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "text/plain" });
      }
      res.end("Upstream connection failed");
    });

    upstreamReq.on("timeout", () => {
      upstreamReq.destroy();
    });

    req.pipe(upstreamReq);
  });

  server.on("connect", async (req, clientSocket, head) => {
    const parsed = parseAuthority(req.url ?? "", 443);
    if (!parsed) {
      clientSocket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      clientSocket.destroy();
      return;
    }

    const resolved = await resolvePublicDestination(
      parsed.host,
      parsed.port,
      allowedPorts,
      dnsResolver,
    );
    if (resolved.reason) {
      clientSocket.write(
        `HTTP/1.1 403 Forbidden\r\nX-WatchWeft-Block-Reason: ${resolved.reason}\r\nConnection: close\r\n\r\n`,
      );
      clientSocket.destroy();
      return;
    }

    const upstreamSocket = net.connect(
      {
        host: resolved.address,
        family: resolved.family,
        port: parsed.port,
      },
      () => {
        clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length > 0) {
          upstreamSocket.write(head);
        }
        upstreamSocket.pipe(clientSocket);
        clientSocket.pipe(upstreamSocket);
      },
    );

    upstreamSocket.setTimeout(requestTimeoutMs);
    upstreamSocket.on("timeout", () => {
      upstreamSocket.destroy();
      clientSocket.destroy();
    });
    upstreamSocket.on("error", () => {
      clientSocket.destroy();
    });
    clientSocket.on("error", () => {
      upstreamSocket.destroy();
    });
  });

  return server;
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const host = process.env.EGRESS_PROXY_HOST || "0.0.0.0";
  const port = Number.parseInt(process.env.EGRESS_PROXY_PORT || "3128", 10);
  const proxy = createEgressProxyServer();
  proxy.listen(port, host, () => {
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "info",
        service: "egress-proxy",
        message: "Egress proxy listening",
        host,
        port,
      }),
    );
  });
}
