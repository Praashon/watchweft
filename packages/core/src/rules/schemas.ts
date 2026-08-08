// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";
import { parseDecimalToMicros } from "./decimal.js";

export const RuleTypeSchema = z.enum([
  "ANY_TEXT_CHANGE",
  "KEYWORD_APPEARS",
  "KEYWORD_DISAPPEARS",
  "NUMBER_BELOW",
  "NUMBER_ABOVE",
  "PRICE_DROP_AMOUNT",
  "PRICE_DROP_PERCENT",
  "VERSION_INCREASE",
  "STOCK_AVAILABLE",
  "GITHUB_NEW_RELEASE",
  "GITHUB_REPOSITORY_CREATED",
  "GITHUB_PROFILE_FIELD_CHANGED",
]);

export type RuleType = z.infer<typeof RuleTypeSchema>;

export const DecimalStringSchema = z
  .string()
  .trim()
  .refine((value) => parseDecimalToMicros(value) !== null, {
    message: "Must be a valid decimal string with up to 6 fractional digits",
  });

export const PositiveDecimalStringSchema = DecimalStringSchema.refine(
  (value) => {
    const micros = parseDecimalToMicros(value);
    return micros !== null && micros > 0n;
  },
  { message: "Must be greater than zero" },
);

export const IsoCurrencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Currency code must be a 3-letter ISO code (e.g. USD, EUR)");

export const AnyTextChangeConfigSchema = z.object({
  caseInsensitive: z.boolean().default(false),
});

export const KeywordRuleConfigSchema = z.object({
  keyword: z.string().trim().min(1, "Keyword is required").max(200),
  caseSensitive: z.boolean().default(false),
});

export const NumberThresholdConfigSchema = z.object({
  threshold: DecimalStringSchema,
  resetThreshold: DecimalStringSchema.optional(),
  currencyCode: IsoCurrencyCodeSchema.optional(),
  semanticType: z.enum(["price", "count", "other"]).default("other"),
});

export const PriceDropAmountConfigSchema = z.object({
  minDropAmount: PositiveDecimalStringSchema,
  currencyCode: IsoCurrencyCodeSchema,
  referenceMode: z.enum(["previous", "rolling_high"]).default("previous"),
});

export const PriceDropPercentConfigSchema = z.object({
  minDropPercent: PositiveDecimalStringSchema.refine(
    (value) => {
      const micros = parseDecimalToMicros(value);
      return micros !== null && micros <= 100_000_000n;
    },
    { message: "Drop percent cannot exceed 100" },
  ),
  currencyCode: IsoCurrencyCodeSchema,
  referenceMode: z.enum(["previous", "rolling_high"]).default("previous"),
});

export const VersionIncreaseConfigSchema = z.object({
  scheme: z.enum(["semver", "integer"]).default("semver"),
});

export const StockAvailableConfigSchema = z.object({});

export const GithubNewReleaseConfigSchema = z.object({
  includePrereleases: z.boolean().default(false),
});

export const GithubRepositoryCreatedConfigSchema = z.object({});

export const GithubProfileFieldChangedConfigSchema = z.object({
  fields: z
    .array(z.enum(["name", "bio", "company", "location", "blog", "publicRepos", "followers"]))
    .min(1, "Select at least one public profile field")
    .default(["bio", "company", "location", "blog"]),
});

export type AnyTextChangeConfig = z.infer<typeof AnyTextChangeConfigSchema>;
export type KeywordRuleConfig = z.infer<typeof KeywordRuleConfigSchema>;
export type NumberThresholdConfig = z.infer<typeof NumberThresholdConfigSchema>;
export type PriceDropAmountConfig = z.infer<typeof PriceDropAmountConfigSchema>;
export type PriceDropPercentConfig = z.infer<typeof PriceDropPercentConfigSchema>;
export type VersionIncreaseConfig = z.infer<typeof VersionIncreaseConfigSchema>;
export type StockAvailableConfig = z.infer<typeof StockAvailableConfigSchema>;
export type GithubNewReleaseConfig = z.infer<typeof GithubNewReleaseConfigSchema>;
export type GithubRepositoryCreatedConfig = z.infer<typeof GithubRepositoryCreatedConfigSchema>;
export type GithubProfileFieldChangedConfig = z.infer<typeof GithubProfileFieldChangedConfigSchema>;

export type ParsedRuleConfig =
  | { ruleType: "ANY_TEXT_CHANGE"; config: AnyTextChangeConfig }
  | { ruleType: "KEYWORD_APPEARS"; config: KeywordRuleConfig }
  | { ruleType: "KEYWORD_DISAPPEARS"; config: KeywordRuleConfig }
  | { ruleType: "NUMBER_BELOW"; config: NumberThresholdConfig }
  | { ruleType: "NUMBER_ABOVE"; config: NumberThresholdConfig }
  | { ruleType: "PRICE_DROP_AMOUNT"; config: PriceDropAmountConfig }
  | { ruleType: "PRICE_DROP_PERCENT"; config: PriceDropPercentConfig }
  | { ruleType: "VERSION_INCREASE"; config: VersionIncreaseConfig }
  | { ruleType: "STOCK_AVAILABLE"; config: StockAvailableConfig }
  | { ruleType: "GITHUB_NEW_RELEASE"; config: GithubNewReleaseConfig }
  | { ruleType: "GITHUB_REPOSITORY_CREATED"; config: GithubRepositoryCreatedConfig }
  | { ruleType: "GITHUB_PROFILE_FIELD_CHANGED"; config: GithubProfileFieldChangedConfig };

export function validateRuleConfig(
  ruleType: RuleType,
  rawConfig: unknown,
): Record<string, unknown> {
  switch (ruleType) {
    case "ANY_TEXT_CHANGE":
      return AnyTextChangeConfigSchema.parse(rawConfig ?? {});
    case "KEYWORD_APPEARS":
    case "KEYWORD_DISAPPEARS":
      return KeywordRuleConfigSchema.parse(rawConfig ?? {});
    case "NUMBER_BELOW":
    case "NUMBER_ABOVE":
      return NumberThresholdConfigSchema.parse(rawConfig ?? {});
    case "PRICE_DROP_AMOUNT":
      return PriceDropAmountConfigSchema.parse(rawConfig ?? {});
    case "PRICE_DROP_PERCENT":
      return PriceDropPercentConfigSchema.parse(rawConfig ?? {});
    case "VERSION_INCREASE":
      return VersionIncreaseConfigSchema.parse(rawConfig ?? {});
    case "STOCK_AVAILABLE":
      return StockAvailableConfigSchema.parse(rawConfig ?? {});
    case "GITHUB_NEW_RELEASE":
      return GithubNewReleaseConfigSchema.parse(rawConfig ?? {});
    case "GITHUB_REPOSITORY_CREATED":
      return GithubRepositoryCreatedConfigSchema.parse(rawConfig ?? {});
    case "GITHUB_PROFILE_FIELD_CHANGED":
      return GithubProfileFieldChangedConfigSchema.parse(rawConfig ?? {});
  }
}

export const RuleStateSchema = z.object({
  armed: z.boolean().default(true),
  lastMatched: z.boolean().default(false),
  rollingHighValue: z.string().nullable().optional(),
  lastObservedValue: z.string().nullable().optional(),
  lastFiredAt: z.string().nullable().optional(),
});

export type RuleState = z.infer<typeof RuleStateSchema>;

export function parseRuleState(raw: unknown): RuleState {
  const parsed = RuleStateSchema.safeParse(raw ?? {});
  if (parsed.success) {
    return parsed.data;
  }
  return {
    armed: true,
    lastMatched: false,
    rollingHighValue: null,
    lastObservedValue: null,
    lastFiredAt: null,
  };
}
