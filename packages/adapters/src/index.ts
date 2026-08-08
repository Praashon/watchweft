// SPDX-License-Identifier: Apache-2.0
export { CaptureFailureError, type CaptureErrorCode } from "./errors.js";
export {
  AppleAppStoreAdapter,
  AppleAppStoreConfigSchema,
  extractAppleAppTarget,
  type AppleAppStoreConfig,
  type AppStoreTransportOverrides,
} from "./app-stores/apple-adapter.js";
export {
  extractFDroidPackageId,
  FDroidAdapter,
  FDroidConfigSchema,
  type FDroidConfig,
} from "./app-stores/fdroid-adapter.js";
export {
  extractGooglePlayTarget,
  GooglePlayExperimentalAdapter,
  GooglePlayExperimentalConfigSchema,
  type GooglePlayExperimentalConfig,
} from "./app-stores/google-play-experimental-adapter.js";
export {
  computeGithubRateLimitRetrySeconds,
  extractGithubUsername,
  GithubProfileAdapter,
  GithubProfileConfigSchema,
  type GithubAdapterTransportOverrides,
  type GithubProfileConfig,
} from "./github/profile-adapter.js";
export {
  extractGithubRepoSlug,
  GithubRepositoryAdapter,
  GithubRepositoryConfigSchema,
  type GithubRepositoryConfig,
} from "./github/repository-adapter.js";
export { createAdapterRegistry, type AdapterRegistryOptions } from "./registry.js";
export {
  WebPlaywrightAdapter,
  WebPlaywrightConfigSchema,
  type WebPlaywrightAdapterOptions,
  type WebPlaywrightConfig,
} from "./web-playwright/adapter.js";
export {
  testSelectorOnHtml,
  WebStaticAdapter,
  WebStaticConfigSchema,
  webStaticAdapter,
  type SelectorTestResult,
  type WebStaticConfig,
  type WebStaticTransportOverrides,
} from "./web-static/adapter.js";
