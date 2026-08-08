// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { buildIsolatedPreviewDocument, generatePreviewNonce } from "../preview/document.js";
import { PREVIEW_MESSAGE_MAX_BYTES, validatePreviewPostMessage } from "../preview/postmessage.js";

describe("isolated preview document and postMessage security", () => {
  it("builds CSP-locked preview HTML stripping hostile scripts and inline handlers", () => {
    const nonce = generatePreviewNonce();
    const doc = buildIsolatedPreviewDocument({
      nonce,
      pageTitle: "Test <script>bad</script> Page",
      rawHtml:
        '<main><button onclick="alert(1)">Click</button><script>window.evil=true</script><a href="javascript:alert(2)" data-testid="price">USD 79.00</a></main>',
    });

    expect(doc).toContain(`script-src 'nonce-${nonce}'`);
    expect(doc).toContain("frame-src 'none'");
    expect(doc).toContain("form-action 'none'");
    expect(doc).not.toContain("onclick=");
    expect(doc).not.toContain("window.evil");
    expect(doc).not.toContain("javascript:alert");
    expect(doc).toContain("USD 79.00");
  });

  it("rejects forged sources, wrong nonces, invalid schemas, and oversized payloads regardless of null origin", () => {
    const expectedWindow = { name: "preview-iframe" };
    const otherWindow = { name: "attacker-popup" };
    const nonce = generatePreviewNonce();

    const validPayload = {
      type: "WATCHWEFT_ELEMENT_SELECTED",
      nonce,
      selectorIdentity: {
        primarySelector: '[data-testid="price"]',
        fallbackSelectors: [],
        tagName: "span",
        stableAttributes: { "data-testid": "price" },
        confidenceAtCreation: 0.95,
        selectorVersion: 1,
      },
      textSample: "USD 79.00",
      matchCount: 1,
    };

    expect(
      validatePreviewPostMessage({
        eventSource: otherWindow,
        expectedWindow,
        expectedNonce: nonce,
        rawData: validPayload,
      }),
    ).toEqual({ ok: false, reason: "SOURCE_MISMATCH" });

    expect(
      validatePreviewPostMessage({
        eventSource: expectedWindow,
        expectedWindow,
        expectedNonce: nonce,
        rawData: { ...validPayload, nonce: "0".repeat(48) },
      }),
    ).toEqual({ ok: false, reason: "NONCE_MISMATCH" });

    expect(
      validatePreviewPostMessage({
        eventSource: expectedWindow,
        expectedWindow,
        expectedNonce: nonce,
        rawData: { ...validPayload, textSample: "x".repeat(PREVIEW_MESSAGE_MAX_BYTES + 100) },
      }),
    ).toEqual({ ok: false, reason: "PAYLOAD_TOO_LARGE" });

    expect(
      validatePreviewPostMessage({
        eventSource: expectedWindow,
        expectedWindow,
        expectedNonce: nonce,
        rawData: { type: "ARBITRARY_EXEC", nonce },
      }),
    ).toEqual({ ok: false, reason: "INVALID_SCHEMA" });

    const accepted = validatePreviewPostMessage({
      eventSource: expectedWindow,
      expectedWindow,
      expectedNonce: nonce,
      rawData: validPayload,
    });
    expect(accepted.ok).toBe(true);
  });
});
