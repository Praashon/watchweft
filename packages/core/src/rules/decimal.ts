// SPDX-License-Identifier: Apache-2.0

const SCALE_FACTOR = 1_000_000n;
const MAX_FRACTION_DIGITS = 6;

const ISO_CURRENCY_CODES = new Set([
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "CAD",
  "AUD",
  "CHF",
  "CNY",
  "INR",
  "SGD",
  "NZD",
  "SEK",
  "NOK",
  "DKK",
  "PLN",
  "BRL",
  "MXN",
  "KRW",
  "HKD",
  "TWD",
  "ZAR",
  "AED",
  "SAR",
  "TRY",
  "ILS",
  "NPR",
]);

const SYMBOL_EXPECTED_CURRENCIES: Record<string, string[]> = {
  $: ["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN", "TWD"],
  "€": ["EUR"],
  "£": ["GBP"],
  "¥": ["JPY", "CNY"],
  "₹": ["INR"],
};

export function parseDecimalToMicros(raw: string): bigint | null {
  const trimmed = raw.trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    return null;
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const wholePart = match[2] ?? "0";
  const fracPart = match[3] ?? "";

  if (fracPart.length > MAX_FRACTION_DIGITS) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(MAX_FRACTION_DIGITS, "0");
  const magnitude = BigInt(wholePart) * SCALE_FACTOR + BigInt(paddedFrac);
  return magnitude * sign;
}

export function formatMicrosToDecimal(micros: bigint): string {
  const negative = micros < 0n;
  const abs = negative ? -micros : micros;
  const whole = abs / SCALE_FACTOR;
  const frac = abs % SCALE_FACTOR;

  if (frac === 0n) {
    return `${negative ? "-" : ""}${whole.toString()}`;
  }

  const fracStr = frac.toString().padStart(MAX_FRACTION_DIGITS, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}.${fracStr}`;
}

export function normalizeDecimalString(raw: string): string | null {
  const micros = parseDecimalToMicros(raw);
  if (micros === null) {
    return null;
  }
  return formatMicrosToDecimal(micros);
}

export function compareDecimals(left: string, right: string): -1 | 0 | 1 {
  const a = parseDecimalToMicros(left);
  const b = parseDecimalToMicros(right);
  if (a === null || b === null) {
    throw new Error("Cannot compare invalid decimal strings");
  }
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

export function subtractDecimals(left: string, right: string): string {
  const a = parseDecimalToMicros(left);
  const b = parseDecimalToMicros(right);
  if (a === null || b === null) {
    throw new Error("Cannot subtract invalid decimal strings");
  }
  return formatMicrosToDecimal(a - b);
}

export function meetsPercentDrop(params: {
  reference: string;
  current: string;
  minDropPercent: string;
}): boolean {
  const ref = parseDecimalToMicros(params.reference);
  const cur = parseDecimalToMicros(params.current);
  const pct = parseDecimalToMicros(params.minDropPercent);

  if (ref === null || cur === null || pct === null) {
    return false;
  }
  if (ref <= 0n || cur >= ref || pct <= 0n) {
    return false;
  }

  // Exact integer comparison: (ref - cur) / ref >= pct / 100
  return (ref - cur) * 100n * SCALE_FACTOR >= pct * ref;
}

function stripGroupingCommas(rawNumber: string): string {
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(rawNumber)) {
    return rawNumber.replace(/,/g, "");
  }
  return rawNumber;
}

export type NumericExtractionResult =
  | {
      status: "OK";
      value: string;
      currencyCode: string | null;
    }
  | {
      status: "NOT_FOUND";
      reason: string;
    }
  | {
      status: "AMBIGUOUS_CURRENCY";
      reason: string;
    }
  | {
      status: "CURRENCY_MISMATCH";
      detectedCurrency: string;
      expectedCurrency: string;
      reason: string;
    }
  | {
      status: "AMBIGUOUS_MULTIPLE_NUMBERS";
      candidates: string[];
      reason: string;
    };

interface ParsedToken {
  value: string;
  explicitCurrency: string | null;
  symbol: string | null;
}

const TOKEN_REGEX =
  /(?:(?<prefixIso>[A-Z]{3})\s*)?(?<prefixSym>[$€£¥₹])?\s*(?<num>-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,6})?)(?:\s*(?<suffixIso>[A-Z]{3}))?/g;

export function extractNumericObservation(
  text: string,
  options: {
    expectedCurrencyCode?: string;
    semanticType?: "price" | "count" | "other";
  } = {},
): NumericExtractionResult {
  const semanticType = options.semanticType ?? "other";
  const expectedCurrency = options.expectedCurrencyCode?.toUpperCase();
  const tokens: ParsedToken[] = [];

  for (const match of text.matchAll(TOKEN_REGEX)) {
    const groups = match.groups;
    if (!groups?.num) {
      continue;
    }

    const normalizedNum = normalizeDecimalString(stripGroupingCommas(groups.num));
    if (normalizedNum === null) {
      continue;
    }

    const prefixIso =
      groups.prefixIso && ISO_CURRENCY_CODES.has(groups.prefixIso) ? groups.prefixIso : null;
    const suffixIso =
      groups.suffixIso && ISO_CURRENCY_CODES.has(groups.suffixIso) ? groups.suffixIso : null;

    tokens.push({
      value: normalizedNum,
      explicitCurrency: prefixIso ?? suffixIso ?? null,
      symbol: groups.prefixSym ?? null,
    });
  }

  if (tokens.length === 0) {
    return {
      status: "NOT_FOUND",
      reason: "No parseable numeric value was found in the captured content",
    };
  }

  const distinctValues = Array.from(new Set(tokens.map((t) => t.value)));
  if (distinctValues.length > 1) {
    return {
      status: "AMBIGUOUS_MULTIPLE_NUMBERS",
      candidates: distinctValues.slice(0, 10),
      reason: `Multiple numeric values detected (${distinctValues.slice(0, 5).join(", ")}); narrow the selector to a single value`,
    };
  }

  const chosen = tokens[0];
  if (!chosen) {
    return { status: "NOT_FOUND", reason: "No numeric token found" };
  }

  if (chosen.explicitCurrency) {
    if (expectedCurrency && chosen.explicitCurrency !== expectedCurrency) {
      return {
        status: "CURRENCY_MISMATCH",
        detectedCurrency: chosen.explicitCurrency,
        expectedCurrency,
        reason: `Observed currency ${chosen.explicitCurrency} does not match expected ${expectedCurrency}`,
      };
    }
    return {
      status: "OK",
      value: chosen.value,
      currencyCode: chosen.explicitCurrency,
    };
  }

  if (chosen.symbol) {
    const compatibleCurrencies = SYMBOL_EXPECTED_CURRENCIES[chosen.symbol] ?? [];
    if (!expectedCurrency) {
      return {
        status: "AMBIGUOUS_CURRENCY",
        reason: `Currency symbol "${chosen.symbol}" is ambiguous without an explicit ISO currency code`,
      };
    }
    if (compatibleCurrencies.length > 0 && !compatibleCurrencies.includes(expectedCurrency)) {
      return {
        status: "CURRENCY_MISMATCH",
        detectedCurrency: chosen.symbol,
        expectedCurrency,
        reason: `Currency symbol "${chosen.symbol}" is incompatible with configured currency ${expectedCurrency}`,
      };
    }
    return {
      status: "OK",
      value: chosen.value,
      currencyCode: expectedCurrency,
    };
  }

  if (semanticType === "price") {
    if (!expectedCurrency) {
      return {
        status: "AMBIGUOUS_CURRENCY",
        reason: "Price tracking requires an explicit ISO currency code or configured currency",
      };
    }
    return {
      status: "OK",
      value: chosen.value,
      currencyCode: expectedCurrency,
    };
  }

  return {
    status: "OK",
    value: chosen.value,
    currencyCode: expectedCurrency ?? null,
  };
}
