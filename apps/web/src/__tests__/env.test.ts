// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { parseWebEnv } from "../lib/env.js";

describe("parseWebEnv", () => {
  it("applies defaults when optional fields are omitted", () => {
    const env = parseWebEnv({});
    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_BASE_URL).toBe("http://127.0.0.1:3000");
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("rejects invalid DATABASE_URL without leaking the secret", () => {
    const secretInvalid = "mysql://user:secret_pass@host/db";
    let caught: Error | null = null;
    try {
      parseWebEnv({ DATABASE_URL: secretInvalid });
    } catch (error: unknown) {
      caught = error instanceof Error ? error : new Error("unknown");
    }

    expect(caught).not.toBeNull();
    expect(caught?.message).toContain("DATABASE_URL");
    expect(caught?.message).not.toContain("secret_pass");
  });
});
