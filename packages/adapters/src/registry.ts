// SPDX-License-Identifier: Apache-2.0
import type { SourceType, TrackerAdapter } from "@watchweft/core";
import {
  AppleAppStoreAdapter,
  type AppStoreTransportOverrides,
} from "./app-stores/apple-adapter.js";
import { FDroidAdapter } from "./app-stores/fdroid-adapter.js";
import { GooglePlayExperimentalAdapter } from "./app-stores/google-play-experimental-adapter.js";
import {
  GithubProfileAdapter,
  type GithubAdapterTransportOverrides,
} from "./github/profile-adapter.js";
import { GithubRepositoryAdapter } from "./github/repository-adapter.js";
import {
  WebPlaywrightAdapter,
  type WebPlaywrightAdapterOptions,
} from "./web-playwright/adapter.js";
import { WebStaticAdapter, type WebStaticTransportOverrides } from "./web-static/adapter.js";

export interface AdapterRegistryOptions {
  webStatic?: WebStaticTransportOverrides;
  webPlaywright?: WebPlaywrightAdapterOptions;
  github?: GithubAdapterTransportOverrides;
  appStores?: AppStoreTransportOverrides;
}

export function createAdapterRegistry(
  options: AdapterRegistryOptions = {},
): Record<SourceType, TrackerAdapter> {
  return {
    WEB_STATIC: new WebStaticAdapter(options.webStatic),
    WEB_PLAYWRIGHT: new WebPlaywrightAdapter(options.webPlaywright),
    APP_APPLE_STORE: new AppleAppStoreAdapter(options.appStores),
    APP_FDROID: new FDroidAdapter(options.appStores),
    APP_GOOGLE_PLAY_EXPERIMENTAL: new GooglePlayExperimentalAdapter(options.appStores),
    GITHUB_PROFILE: new GithubProfileAdapter(options.github),
    GITHUB_REPOSITORY: new GithubRepositoryAdapter(options.github),
  };
}
