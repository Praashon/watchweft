// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import {
  buildCreateMonitorSchema,
  buildUpdateMonitorSchema,
  ListMonitorsQuerySchema,
  MonitorIdParamSchema,
} from "../services/monitors.js";

describe("Milestone 1 monitor validation schemas", () => {
  const createSchema = buildCreateMonitorSchema(1800);
  const updateSchema = buildUpdateMonitorSchema(1800);

  it("accepts valid public HTTP/HTTPS monitor inputs", () => {
    const parsed = createSchema.parse({
      name: "Release page",
      sourceType: "WEB_STATIC",
      targetUrl: "https://example.com/releases?tab=latest",
      intervalSeconds: 1800,
    });

    expect(parsed.name).toBe("Release page");
    expect(parsed.status).toBe("ACTIVE");
    expect(parsed.intervalSeconds).toBe(1800);
  });

  it("rejects non-HTTP(S) schemes and embedded URL credentials", () => {
    expect(() =>
      createSchema.parse({
        name: "Unsafe scheme",
        targetUrl: "javascript:alert(1)",
        intervalSeconds: 1800,
      }),
    ).toThrow();

    expect(() =>
      createSchema.parse({
        name: "File scheme",
        targetUrl: "file:///etc/passwd",
        intervalSeconds: 1800,
      }),
    ).toThrow();

    expect(() =>
      createSchema.parse({
        name: "Credential URL",
        targetUrl: "https://admin:secret@example.com/private",
        intervalSeconds: 1800,
      }),
    ).toThrow();
  });

  it("enforces minimum interval floor and update field requirements", () => {
    expect(() =>
      createSchema.parse({
        name: "Too fast",
        targetUrl: "https://example.com",
        intervalSeconds: 60,
      }),
    ).toThrow();

    expect(() => updateSchema.parse({})).toThrow();
    expect(() => MonitorIdParamSchema.parse("not-a-uuid")).toThrow();

    const listQuery = ListMonitorsQuerySchema.parse({});
    expect(listQuery.limit).toBe(20);
    expect(listQuery.offset).toBe(0);
  });
});
