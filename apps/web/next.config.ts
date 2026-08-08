// SPDX-License-Identifier: Apache-2.0
import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const originalNodeEnv = process.env.NODE_ENV;
for (const candidate of [
  path.resolve(process.cwd(), "../../.env"),
  path.resolve(process.cwd(), ".env"),
]) {
  if (fs.existsSync(candidate) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(candidate);
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    break;
  }
}

const nextConfig: NextConfig = {
  transpilePackages: [
    "@watchweft/db",
    "@watchweft/core",
    "@watchweft/security",
    "@watchweft/adapters",
  ],
  serverExternalPackages: ["pg", "undici", "ipaddr.js", "sanitize-html", "cheerio"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
