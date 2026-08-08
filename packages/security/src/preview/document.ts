// SPDX-License-Identifier: Apache-2.0
import crypto from "node:crypto";
import { sanitizePreviewHtml } from "../sanitizer/html-sanitizer.js";
import { PreviewNonceSchema } from "./postmessage.js";

export function generatePreviewNonce(): string {
  return crypto.randomBytes(24).toString("hex");
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildPickerInlineScript(nonce: string): string {
  const safeNonce = JSON.stringify(nonce);
  return `
(() => {
  const NONCE = ${safeNonce};
  const STABLE_ATTRS = ["data-testid", "data-qa", "data-test", "itemprop", "aria-label", "role"];
  const SKIP_TAGS = new Set(["HTML", "BODY", "SCRIPT", "STYLE"]);
  let hovered = null;
  let selected = null;
  let active = null;

  function escapeCss(ident) {
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(ident);
    }
    return String(ident).replace(/[^a-zA-Z0-9_-]/g, (ch) => "\\\\" + ch);
  }

  function isHashOrUtilityClass(cls) {
    if (!cls || cls.length > 48) return true;
    if (cls.includes("[") || cls.includes("]") || cls.includes("!")) return true;
    if (/^(sm|md|lg|xl|2xl|hover|focus|active|disabled|dark|group|peer|aria):/.test(cls)) return true;
    if (/^(css|sc|emotion|styled|jsx)-[a-z0-9_-]{4,}$/i.test(cls)) return true;
    const parts = cls.split(/[_-]/);
    const tail = parts[parts.length - 1] || "";
    if (tail.length >= 6 && /[a-z]/i.test(tail) && /\\d/.test(tail)) return true;
    return false;
  }

  function isUnique(sel) {
    try {
      return document.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  }

  function nthPath(el) {
    const segs = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.body && depth < 5) {
      const tag = cur.tagName.toLowerCase();
      let idx = 1;
      let sib = cur.previousElementSibling;
      while (sib) {
        if (sib.tagName === cur.tagName) idx += 1;
        sib = sib.previousElementSibling;
      }
      segs.unshift(tag + ":nth-of-type(" + idx + ")");
      cur = cur.parentElement;
      depth += 1;
    }
    return segs.join(" > ");
  }

  function buildIdentity(el) {
    const tagName = el.tagName.toLowerCase();
    const stableAttributes = {};
    for (const attr of STABLE_ATTRS) {
      const val = el.getAttribute(attr);
      if (val && val.trim()) {
        stableAttributes[attr] = val.trim().slice(0, 300);
      }
    }

    const candidates = [];
    const idAttr = el.getAttribute("id");
    if (idAttr && idAttr.trim() && !/\\d{5,}/.test(idAttr.trim())) {
      const idSel = "#" + escapeCss(idAttr.trim());
      if (isUnique(idSel)) candidates.push({ selector: idSel, confidence: 0.96 });
    }

    for (const attr of ["data-testid", "data-qa", "data-test", "itemprop", "aria-label"]) {
      const val = el.getAttribute(attr);
      if (val && val.trim()) {
        const attrSel = tagName + "[" + attr + "=" + JSON.stringify(val.trim()) + "]";
        if (isUnique(attrSel)) {
          candidates.push({ selector: attrSel, confidence: 0.92 });
        }
      }
    }

    const cleanClasses = Array.from(el.classList || []).filter((c) => !isHashOrUtilityClass(c));
    if (cleanClasses.length > 0) {
      const classSel = tagName + "." + cleanClasses.slice(0, 2).map(escapeCss).join(".");
      if (isUnique(classSel)) {
        candidates.push({ selector: classSel, confidence: 0.8 });
      }
    }

    const structural = nthPath(el);
    if (structural) {
      candidates.push({ selector: structural, confidence: 0.65 });
    }

    const primary = candidates[0] || { selector: tagName, confidence: 0.5 };
    const fallbackSelectors = [];
    for (let i = 1; i < candidates.length && fallbackSelectors.length < 5; i += 1) {
      if (candidates[i].selector !== primary.selector && !fallbackSelectors.includes(candidates[i].selector)) {
        fallbackSelectors.push(candidates[i].selector);
      }
    }

    const textSample = (el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 1000);
    const parentTag = el.parentElement ? el.parentElement.tagName.toLowerCase() : "";
    const matchCount = (() => {
      try {
        return Math.max(1, Math.min(1000, document.querySelectorAll(primary.selector).length));
      } catch {
        return 1;
      }
    })();

    return {
      selectorIdentity: {
        primarySelector: primary.selector,
        fallbackSelectors,
        tagName,
        stableAttributes,
        parentFingerprint: parentTag || undefined,
        textFingerprint: textSample.slice(0, 200) || undefined,
        savedTextSample: textSample || undefined,
        confidenceAtCreation: primary.confidence,
        selectorVersion: 1,
      },
      textSample,
      matchCount,
    };
  }

  function applyHighlight(el, styleType) {
    if (!el || SKIP_TAGS.has(el.tagName)) return;
    if (styleType === "selected") {
      el.setAttribute("data-ww-selected", "true");
    } else {
      el.setAttribute("data-ww-hover", "true");
    }
  }

  function clearAttr(attrName) {
    const prev = document.querySelectorAll("[" + attrName + "]");
    for (const node of prev) {
      node.removeAttribute(attrName);
    }
  }

  function chooseElement(el) {
    if (!el || SKIP_TAGS.has(el.tagName)) return;
    clearAttr("data-ww-selected");
    selected = el;
    active = el;
    applyHighlight(el, "selected");
    const built = buildIdentity(el);
    window.parent.postMessage(
      {
        type: "WATCHWEFT_ELEMENT_SELECTED",
        nonce: NONCE,
        selectorIdentity: built.selectorIdentity,
        textSample: built.textSample,
        matchCount: built.matchCount,
      },
      "*",
    );
  }

  document.addEventListener(
    "mouseover",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || SKIP_TAGS.has(target.tagName)) return;
      clearAttr("data-ww-hover");
      hovered = target;
      applyHighlight(target, "hover");
    },
    true,
  );

  document.addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      const target = event.target instanceof Element ? event.target : null;
      if (!target || SKIP_TAGS.has(target.tagName)) return;
      chooseElement(target);
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (!active) {
        active = hovered || selected || document.body.firstElementChild;
      }
      if (!active) return;

      if (event.key === "ArrowUp" && active.parentElement && active.parentElement !== document.body) {
        event.preventDefault();
        active = active.parentElement;
        clearAttr("data-ww-hover");
        applyHighlight(active, "hover");
      } else if (event.key === "ArrowDown" && active.firstElementChild) {
        event.preventDefault();
        active = active.firstElementChild;
        clearAttr("data-ww-hover");
        applyHighlight(active, "hover");
      } else if (event.key === "ArrowRight" && active.nextElementSibling) {
        event.preventDefault();
        active = active.nextElementSibling;
        clearAttr("data-ww-hover");
        applyHighlight(active, "hover");
      } else if (event.key === "ArrowLeft" && active.previousElementSibling) {
        event.preventDefault();
        active = active.previousElementSibling;
        clearAttr("data-ww-hover");
        applyHighlight(active, "hover");
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        chooseElement(active);
      }
    },
    true,
  );

  window.parent.postMessage({ type: "WATCHWEFT_PREVIEW_READY", nonce: NONCE }, "*");
})();
`.replaceAll("</script", "<\\/script");
}

/**
 * Wraps already-allowlist-sanitized preview HTML in a locked-down reader
 * document with a strict CSP allowing only the nonce-tagged selector script.
 */
export function buildIsolatedPreviewDocument(input: {
  rawHtml: string;
  nonce: string;
  pageTitle?: string | null;
}): string {
  const nonce = PreviewNonceSchema.parse(input.nonce);
  const sanitizedBody = sanitizePreviewHtml(input.rawHtml);
  const title = escapeHtmlText(input.pageTitle?.trim() || "Page preview");

  const csp = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
    "img-src 'none'",
    "font-src 'none'",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    `<title>${title}</title>`,
    "<style>",
    "body{margin:0;padding:16px;font-family:system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.5;color:#111315;background:#ffffff;cursor:crosshair;}",
    "a{color:#a61818;text-decoration:underline;}",
    "[data-ww-hover]{outline:2px dashed #c81e1e!important;outline-offset:2px!important;background:rgba(200,30,30,0.06)!important;}",
    "[data-ww-selected]{outline:2px solid #c81e1e!important;outline-offset:2px!important;background:rgba(200,30,30,0.12)!important;}",
    "</style>",
    "</head>",
    "<body>",
    sanitizedBody,
    `<script nonce="${nonce}">`,
    buildPickerInlineScript(nonce),
    "</script>",
    "</body>",
    "</html>",
  ].join("\n");
}
