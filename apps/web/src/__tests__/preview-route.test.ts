// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthenticatedError } from "../lib/auth/types.js";
import { PreviewTargetError } from "../lib/http.js";

const requireSessionActorMock = vi.fn();
const generateSanitizedPagePreviewMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  requireSessionActor: requireSessionActorMock,
}));

vi.mock("@/services/previews", () => ({
  generateSanitizedPagePreview: generateSanitizedPagePreviewMock,
}));

describe("POST /api/previews route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated preview requests with 401 and cross-origin requests with 403", async () => {
    requireSessionActorMock.mockRejectedValueOnce(new UnauthenticatedError());
    const { POST } = await import("../app/api/previews/route.js");

    const unauthRes = await POST(
      new Request("http://127.0.0.1:3000/api/previews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({ targetUrl: "https://example.com" }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    const csrfRes = await POST(
      new Request("http://127.0.0.1:3000/api/previews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ targetUrl: "https://example.com" }),
      }),
    );
    expect(csrfRes.status).toBe(403);
  });

  it("returns 200 with Cache-Control: no-store and surfaces SSRF errors with 400", async () => {
    requireSessionActorMock.mockResolvedValue({
      userId: "user_a",
      email: "a@example.com",
      displayName: "User A",
    });

    generateSanitizedPagePreviewMock.mockResolvedValueOnce({
      finalUrl: "https://example.com/",
      title: "Example",
      nonce: "a".repeat(48),
      previewHtml: "<!doctype html>...",
      fullTextSample: "Example Domain",
      selectorTestResult: null,
      warnings: [],
    });

    const { POST } = await import("../app/api/previews/route.js");
    const okRes = await POST(
      new Request("http://127.0.0.1:3000/api/previews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({ targetUrl: "https://example.com" }),
      }),
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");

    generateSanitizedPagePreviewMock.mockRejectedValueOnce(
      new PreviewTargetError("BLOCKED_PRIVATE_IPV4", "Target resolves to a private network", 400),
    );
    const blockedRes = await POST(
      new Request("http://127.0.0.1:3000/api/previews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://127.0.0.1:3000",
        },
        body: JSON.stringify({ targetUrl: "http://127.0.0.1:8080" }),
      }),
    );
    expect(blockedRes.status).toBe(400);
  });
});
