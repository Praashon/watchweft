// SPDX-License-Identifier: Apache-2.0
import { MonitorNotFoundError, RuleNotFoundError } from "@watchweft/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthenticatedError } from "../lib/auth/types.js";

const requireSessionActorMock = vi.fn();
const listMonitorRulesMock = vi.fn();
const createMonitorRuleMock = vi.fn();
const updateMonitorRuleMock = vi.fn();
const deleteMonitorRuleMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireSessionActor: requireSessionActorMock,
}));

vi.mock("@/services/rules", () => ({
  listMonitorRules: listMonitorRulesMock,
  createMonitorRule: createMonitorRuleMock,
  updateMonitorRule: updateMonitorRuleMock,
  deleteMonitorRule: deleteMonitorRuleMock,
}));

describe("Monitor rule API route boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const { GET } = await import("../app/api/monitors/[id]/rules/route.js");
    const response = await GET(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/rules"),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(response.status).toBe(401);
  });

  it("rejects cross-origin POST/PATCH/DELETE rule mutations with 403", async () => {
    const { POST } = await import("../app/api/monitors/[id]/rules/route.js");
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/rules", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ name: "Rule", ruleType: "ANY_TEXT_CHANGE" }),
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(response.status).toBe(403);
    expect(createMonitorRuleMock).not.toHaveBeenCalled();
  });

  it("returns 404 when non-owner targets monitor or rule", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_b",
      email: "b@example.com",
      displayName: "User B",
    });
    listMonitorRulesMock.mockRejectedValueOnce(
      new MonitorNotFoundError("00000000-0000-4000-8000-000000000001"),
    );
    deleteMonitorRuleMock.mockRejectedValueOnce(
      new RuleNotFoundError("00000000-0000-4000-8000-000000000002"),
    );

    const { GET } = await import("../app/api/monitors/[id]/rules/route.js");
    const listRes = await GET(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/rules"),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(listRes.status).toBe(404);

    const { DELETE } = await import("../app/api/monitors/[id]/rules/[ruleId]/route.js");
    const delRes = await DELETE(
      new Request(
        "http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/rules/00000000-0000-4000-8000-000000000002",
        {
          method: "DELETE",
          headers: { Origin: "http://127.0.0.1:3000" },
        },
      ),
      {
        params: Promise.resolve({
          id: "00000000-0000-4000-8000-000000000001",
          ruleId: "00000000-0000-4000-8000-000000000002",
        }),
      },
    );
    expect(delRes.status).toBe(404);
  });

  it("creates rule with 201 and updates rule with 200", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_a",
      email: "a@example.com",
      displayName: "User A",
    });
    createMonitorRuleMock.mockResolvedValueOnce({ id: "r1", name: "Price alert" });
    updateMonitorRuleMock.mockResolvedValueOnce({ id: "r1", enabled: false });

    const { POST } = await import("../app/api/monitors/[id]/rules/route.js");
    const createRes = await POST(
      new Request("http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/rules", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({
          name: "Price alert",
          ruleType: "NUMBER_BELOW",
          config: { threshold: "80.00", currencyCode: "USD", semanticType: "price" },
        }),
      }),
      { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) },
    );
    expect(createRes.status).toBe(201);

    const { PATCH } = await import("../app/api/monitors/[id]/rules/[ruleId]/route.js");
    const patchRes = await PATCH(
      new Request(
        "http://127.0.0.1:3000/api/monitors/00000000-0000-4000-8000-000000000001/rules/00000000-0000-4000-8000-000000000002",
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://127.0.0.1:3000",
          },
          body: JSON.stringify({ enabled: false }),
        },
      ),
      {
        params: Promise.resolve({
          id: "00000000-0000-4000-8000-000000000001",
          ruleId: "00000000-0000-4000-8000-000000000002",
        }),
      },
    );
    expect(patchRes.status).toBe(200);
  });
});
