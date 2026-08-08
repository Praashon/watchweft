// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { checkDatabaseReadiness, parseDatabaseConfig, type QueryablePool } from "../client.js";

describe("parseDatabaseConfig", () => {
  it("accepts a valid postgresql connection string", () => {
    const config = parseDatabaseConfig("postgresql://watchweft:secret@127.0.0.1:5432/watchweft");
    expect(config.maxConnections).toBe(10);
    expect(config.connectionTimeoutMs).toBe(5000);
  });

  it("rejects missing DATABASE_URL without leaking values", () => {
    expect(() => parseDatabaseConfig("")).toThrowError(/Invalid database configuration/);
  });

  it("rejects non-postgres schemes without echoing the invalid input", () => {
    const secretUrl = "mysql://user:super_secret_pw@db.internal:3306/app";
    let caught: Error | null = null;
    try {
      parseDatabaseConfig(secretUrl);
    } catch (error: unknown) {
      caught = error instanceof Error ? error : new Error("unknown");
    }

    expect(caught).not.toBeNull();
    expect(caught?.message).not.toContain("super_secret_pw");
    expect(caught?.message).toContain("postgresql://");
  });
});

describe("checkDatabaseReadiness", () => {
  it("returns ok with non-negative latency when SELECT 1 succeeds", async () => {
    const pool: QueryablePool = {
      query: async () => ({ rows: [{ "?column?": 1 }] }),
      end: async () => undefined,
    };

    const result = await checkDatabaseReadiness(pool, 500);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    }
  });

  it("returns DATABASE_UNAVAILABLE without leaking query error details", async () => {
    const pool: QueryablePool = {
      query: async () => {
        throw new Error("password authentication failed for postgresql://user:leak@host/db");
      },
      end: async () => undefined,
    };

    const result = await checkDatabaseReadiness(pool, 500);
    expect(result).toEqual({
      ok: false,
      errorCode: "DATABASE_UNAVAILABLE",
    });
  });

  it("times out cleanly when the database hangs", async () => {
    const pool: QueryablePool = {
      query: () => new Promise(() => undefined),
      end: async () => undefined,
    };

    const result = await checkDatabaseReadiness(pool, 25);
    expect(result).toEqual({
      ok: false,
      errorCode: "DATABASE_UNAVAILABLE",
    });
  });
});
