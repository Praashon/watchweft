// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { parseWorkerEnv } from "../env.js";
import { formatLogLine } from "../logger.js";

describe("formatLogLine", () => {
  it("redacts secret-bearing fields recursively", () => {
    const line = formatLogLine(
      "info",
      "Configuration loaded",
      {
        databaseUrl: "postgresql://user:secret@localhost:5432/watchweft",
        headers: {
          authorization: "Bearer top_secret",
          safeHeader: "application/json",
        },
        nested: {
          webhookUrl: "https://discord.com/api/webhooks/123/abc",
        },
      },
      "corr-123",
    );

    const parsed = JSON.parse(line) as {
      correlationId: string;
      meta: {
        databaseUrl: string;
        headers: { authorization: string; safeHeader: string };
        nested: { webhookUrl: string };
      };
    };

    expect(parsed.correlationId).toBe("corr-123");
    expect(parsed.meta.databaseUrl).toBe("[REDACTED]");
    expect(parsed.meta.headers.authorization).toBe("[REDACTED]");
    expect(parsed.meta.headers.safeHeader).toBe("application/json");
    expect(parsed.meta.nested.webhookUrl).toBe("[REDACTED]");
    expect(line).not.toContain("top_secret");
    expect(line).not.toContain("discord.com");
  });
});

describe("parseWorkerEnv", () => {
  it("validates valid env and applies defaults", () => {
    const env = parseWorkerEnv({
      DATABASE_URL: "postgresql://watchweft:pw@127.0.0.1:5432/watchweft",
    });

    expect(env.NODE_ENV).toBe("development");
    expect(env.WORKER_HEALTH_HOST).toBe("127.0.0.1");
    expect(env.WORKER_HEALTH_PORT).toBe(4010);
  });

  it("fails without echoing secret values when fields are invalid", () => {
    const secretInvalidUrl = "mysql://user:do_not_leak@localhost:3306/db";
    let caught: Error | null = null;
    try {
      parseWorkerEnv({
        DATABASE_URL: secretInvalidUrl,
        WORKER_HEALTH_PORT: "99999",
      });
    } catch (error: unknown) {
      caught = error instanceof Error ? error : new Error("unknown");
    }

    expect(caught).not.toBeNull();
    expect(caught?.message).toContain("DATABASE_URL");
    expect(caught?.message).toContain("WORKER_HEALTH_PORT");
    expect(caught?.message).not.toContain("do_not_leak");
  });
});
