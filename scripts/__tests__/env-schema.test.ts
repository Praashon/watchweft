// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { validatePlatformEnv } from "../env-schema.js";

describe("validatePlatformEnv", () => {
  it("accepts a valid Milestone 0 environment configuration", () => {
    const key = Buffer.alloc(32, 7).toString("base64");
    const result = validatePlatformEnv({
      NODE_ENV: "development",
      APP_BASE_URL: "http://127.0.0.1:3000",
      DATABASE_URL: "postgresql://watchweft:pw@127.0.0.1:5432/watchweft",
      ENCRYPTION_MASTER_KEY: key,
    });

    expect(result.ok).toBe(true);
    expect(result.invalidKeys).toEqual([]);
    expect(result.env?.MAX_ACTIVE_MONITORS_PER_USER).toBe(15);
    expect(result.env?.MIN_MONITOR_INTERVAL_SECONDS).toBe(1800);
  });

  it("rejects malformed ENCRYPTION_MASTER_KEY and missing required variables", () => {
    const result = validatePlatformEnv({
      APP_BASE_URL: "not-a-url",
      DATABASE_URL: "",
      ENCRYPTION_MASTER_KEY: "too-short",
    });

    expect(result.ok).toBe(false);
    expect(result.invalidKeys).toContain("APP_BASE_URL");
    expect(result.invalidKeys).toContain("DATABASE_URL");
    expect(result.invalidKeys).toContain("ENCRYPTION_MASTER_KEY");
  });
});
