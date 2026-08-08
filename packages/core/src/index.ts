// SPDX-License-Identifier: Apache-2.0
export { computeTextDiff, type TextDiffResult, type TextDiffSegment } from "./diff/text-diff.js";
export {
  comparePngBuffers,
  VisualDiffResultSchema,
  VisualMaskRegionSchema,
  type ComparePngOptions,
  type VisualDiffResult,
  type VisualMaskRegion,
} from "./diff/visual-diff.js";
export {
  canonicalJsonStringify,
  computeCaptureContentHash,
  sha256Hex,
} from "./normalization/hash.js";
export { normalizeText, type NormalizeTextOptions } from "./normalization/text.js";
export {
  compareDecimals,
  extractNumericObservation,
  formatMicrosToDecimal,
  meetsPercentDrop,
  normalizeDecimalString,
  parseDecimalToMicros,
  subtractDecimals,
  type NumericExtractionResult,
} from "./rules/decimal.js";
export {
  evaluateRule,
  initializeBaselineRuleState,
  type EvaluateRuleInput,
  type EvaluateRuleResult,
  type RuleEvaluationOutcome,
  type RuleSnapshotInput,
} from "./rules/evaluator.js";
export {
  AnyTextChangeConfigSchema,
  DecimalStringSchema,
  GithubNewReleaseConfigSchema,
  GithubProfileFieldChangedConfigSchema,
  GithubRepositoryCreatedConfigSchema,
  IsoCurrencyCodeSchema,
  KeywordRuleConfigSchema,
  NumberThresholdConfigSchema,
  parseRuleState,
  PositiveDecimalStringSchema,
  PriceDropAmountConfigSchema,
  PriceDropPercentConfigSchema,
  RuleStateSchema,
  RuleTypeSchema,
  StockAvailableConfigSchema,
  validateRuleConfig,
  VersionIncreaseConfigSchema,
  type AnyTextChangeConfig,
  type GithubNewReleaseConfig,
  type GithubProfileFieldChangedConfig,
  type GithubRepositoryCreatedConfig,
  type KeywordRuleConfig,
  type NumberThresholdConfig,
  type ParsedRuleConfig,
  type PriceDropAmountConfig,
  type PriceDropPercentConfig,
  type RuleState,
  type RuleType,
  type StockAvailableConfig,
  type VersionIncreaseConfig,
} from "./rules/schemas.js";
export {
  compareVersions,
  parseComparableVersion,
  type VersionComparisonResult,
  type VersionScheme,
} from "./rules/version.js";
export {
  computeCandidateIdentityConfidence,
  isGeneratedOrUtilityClass,
  resolveSelectorMatch,
  SelectorIdentitySchema,
  type SelectorCandidateSignal,
  type SelectorIdentity,
  type SelectorResolutionResult,
} from "./selector/identity.js";
export {
  NormalizedCaptureSchema,
  NumericObservationSchema,
  SourceTypeSchema,
  type CaptureContext,
  type NormalizedCapture,
  type NumericObservation,
  type SourceType,
  type TrackerAdapter,
} from "./types/capture.js";
