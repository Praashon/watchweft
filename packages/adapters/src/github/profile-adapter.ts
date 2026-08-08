// SPDX-License-Identifier: Apache-2.0
import {
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
  type CaptureContext,
  type NormalizedCapture,
  type TrackerAdapter,
} from "@watchweft/core";
import { safeFetch, SsrfTransportError, type DnsResolver } from "@watchweft/security";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";

export const GithubProfileConfigSchema = z.object({
  includePublicEvents: z.boolean().default(false),
  includeRecentRepos: z.boolean().default(true),
});

export type GithubProfileConfig = z.infer<typeof GithubProfileConfigSchema>;

const GithubUserApiSchema = z.object({
  login: z.string(),
  name: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  company: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  blog: z.string().nullable().optional(),
  public_repos: z.number().int().min(0).default(0),
  followers: z.number().int().min(0).default(0),
});

const GithubRepoListItemSchema = z.object({
  name: z.string(),
  full_name: z.string().optional(),
});

const GithubPublicEventSchema = z.object({
  id: z.string(),
  type: z.string(),
  created_at: z.string().optional(),
});

const USERNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

export interface GithubAdapterTransportOverrides {
  apiBaseUrl?: string;
  maxResponseBytes?: number;
  maxDurationMs?: number;
  dnsResolver?: DnsResolver;
  allowLoopbackForTests?: boolean;
}

export function extractGithubUsername(input: string): string | null {
  const trimmed = input.trim();
  if (USERNAME_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== "github.com") {
      return null;
    }
    const segs = parsed.pathname.split("/").filter(Boolean);
    if (segs.length !== 1 || !segs[0] || !USERNAME_RE.test(segs[0])) {
      return null;
    }
    return segs[0];
  } catch {
    return null;
  }
}

export function computeGithubRateLimitRetrySeconds(headers: Record<string, string>): number | null {
  const retryAfter = headers["retry-after"];
  if (retryAfter && /^\d+$/.test(retryAfter.trim())) {
    return Math.min(86400, Number.parseInt(retryAfter.trim(), 10));
  }
  if (headers["x-ratelimit-remaining"] === "0" && headers["x-ratelimit-reset"]) {
    const resetEpoch = Number.parseInt(headers["x-ratelimit-reset"], 10);
    if (Number.isFinite(resetEpoch)) {
      return Math.max(10, Math.min(86400, resetEpoch - Math.floor(Date.now() / 1000)));
    }
  }
  return null;
}

export class GithubProfileAdapter implements TrackerAdapter<GithubProfileConfig> {
  readonly sourceType = "GITHUB_PROFILE" as const;
  private readonly overrides: GithubAdapterTransportOverrides;

  constructor(overrides: GithubAdapterTransportOverrides = {}) {
    this.overrides = overrides;
  }

  validateConfig(config: unknown): GithubProfileConfig {
    return GithubProfileConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    const username = extractGithubUsername(input);
    if (!username) {
      throw new CaptureFailureError({
        code: "SSRF_BLOCKED",
        message: "Enter a GitHub username or https://github.com/<username> profile link",
        retryable: false,
      });
    }
    return new URL(`https://github.com/${username}`);
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    const config = this.validateConfig(context.config);
    const username = extractGithubUsername(context.target.toString());
    if (!username) {
      throw new CaptureFailureError({
        code: "PARSE_UNSUPPORTED",
        message: "Target is not a valid GitHub profile",
        retryable: false,
      });
    }

    const baseUrl = (this.overrides.apiBaseUrl ?? "https://api.github.com").replace(/\/$/, "");
    const headers: Record<string, string> = {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
    };
    if (context.previousEtag) {
      headers["if-none-match"] = context.previousEtag;
    }

    const res = await safeFetch(`${baseUrl}/users/${encodeURIComponent(username)}`, {
      method: "GET",
      headers,
      allowedMimeTypes: ["application/json"],
      maxResponseBytes: this.overrides.maxResponseBytes ?? 512 * 1024,
      maxDurationMs: this.overrides.maxDurationMs ?? 10000,
      allowedPorts: this.overrides.allowLoopbackForTests
        ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
        : undefined,
      dnsResolver: this.overrides.dnsResolver,
      allowLoopbackForTests: this.overrides.allowLoopbackForTests,
      signal: context.signal,
    }).catch((error: unknown) => {
      if (error instanceof SsrfTransportError) {
        throw new CaptureFailureError({
          code:
            error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR"
              ? "TRANSPORT_ERROR"
              : "SSRF_BLOCKED",
          message: error.message,
          retryable: error.code === "REQUEST_TIMEOUT" || error.code === "NETWORK_ERROR",
        });
      }
      throw error;
    });

    if (res.status === 304) {
      const preservedHash =
        context.previousContentHash ??
        computeCaptureContentHash({
          contentText: `GitHub profile @${username}`,
          structuredData: {},
        });
      return NormalizedCaptureSchema.parse({
        sourceType: "GITHUB_PROFILE",
        capturedAt: new Date().toISOString(),
        contentText: "",
        structuredData: { httpStatus: 304, notModified: true },
        numericObservation: null,
        contentHash: preservedHash,
        sourceRevision: context.previousEtag ?? null,
        notModified: true,
        warnings: [],
      });
    }

    const rateRetry = computeGithubRateLimitRetrySeconds(res.headers);
    if (res.status === 429 || (res.status === 403 && rateRetry !== null)) {
      throw new CaptureFailureError({
        code: "RATE_LIMITED",
        message: "GitHub API rate limit reached; retry scheduled after reset window",
        retryable: true,
        httpStatus: res.status,
        retryAfterSeconds: rateRetry ?? 120,
      });
    }

    if (res.status === 404) {
      throw new CaptureFailureError({
        code: "NOT_FOUND",
        message: `GitHub user "${username}" was not found`,
        retryable: false,
        httpStatus: 404,
      });
    }

    if (res.status >= 400) {
      throw new CaptureFailureError({
        code: res.status >= 500 ? "UPSTREAM_SERVER_ERROR" : "ACCESS_DENIED",
        message: `GitHub API returned HTTP ${res.status}`,
        retryable: res.status >= 500,
        httpStatus: res.status,
      });
    }

    const user = GithubUserApiSchema.parse(JSON.parse(res.bodyText));
    const warnings: string[] = [];

    let recentRepoNames: string[] = [];
    if (config.includeRecentRepos) {
      const reposRes = await safeFetch(
        `${baseUrl}/users/${encodeURIComponent(username)}/repos?sort=created&per_page=10`,
        {
          method: "GET",
          headers: { accept: "application/vnd.github+json" },
          allowedMimeTypes: ["application/json"],
          maxResponseBytes: this.overrides.maxResponseBytes ?? 512 * 1024,
          maxDurationMs: this.overrides.maxDurationMs ?? 10000,
          allowedPorts: this.overrides.allowLoopbackForTests
            ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
            : undefined,
          dnsResolver: this.overrides.dnsResolver,
          allowLoopbackForTests: this.overrides.allowLoopbackForTests,
          signal: context.signal,
        },
      ).catch(() => null);

      if (reposRes && reposRes.status === 200) {
        const parsedRepos = z
          .array(GithubRepoListItemSchema)
          .safeParse(JSON.parse(reposRes.bodyText));
        if (parsedRepos.success) {
          recentRepoNames = parsedRepos.data.map((r) => r.name);
        }
      }
    }

    let recentEventIds: string[] = [];
    if (config.includePublicEvents) {
      warnings.push(
        "GITHUB_PUBLIC_EVENTS_LIMITED: GitHub Public Events API covers only recent events (up to 30 days / 300 events) and may have delivery delay.",
      );
      const eventsRes = await safeFetch(
        `${baseUrl}/users/${encodeURIComponent(username)}/events/public?per_page=10`,
        {
          method: "GET",
          headers: { accept: "application/vnd.github+json" },
          allowedMimeTypes: ["application/json"],
          maxResponseBytes: this.overrides.maxResponseBytes ?? 512 * 1024,
          maxDurationMs: this.overrides.maxDurationMs ?? 10000,
          allowedPorts: this.overrides.allowLoopbackForTests
            ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
            : undefined,
          dnsResolver: this.overrides.dnsResolver,
          allowLoopbackForTests: this.overrides.allowLoopbackForTests,
          signal: context.signal,
        },
      ).catch(() => null);

      if (eventsRes && eventsRes.status === 200) {
        const parsedEvents = z
          .array(GithubPublicEventSchema)
          .safeParse(JSON.parse(eventsRes.bodyText));
        if (parsedEvents.success) {
          recentEventIds = parsedEvents.data.map((e) => `${e.id}:${e.type}`);
        }
      }
    }

    const profile = {
      name: user.name ?? null,
      bio: user.bio ?? null,
      company: user.company ?? null,
      location: user.location ?? null,
      blog: user.blog || null,
      publicRepos: user.public_repos,
      followers: user.followers,
    };

    const summaryLines = [
      `GitHub User: @${user.login}`,
      `Name: ${profile.name ?? "none"}`,
      `Bio: ${profile.bio ?? "none"}`,
      `Company: ${profile.company ?? "none"}`,
      `Location: ${profile.location ?? "none"}`,
      `Blog: ${profile.blog ?? "none"}`,
      `Public repos: ${profile.publicRepos}`,
      `Followers: ${profile.followers}`,
      ...(recentRepoNames.length > 0 ? [`Recent repos: ${recentRepoNames.join(", ")}`] : []),
    ];

    const contentText = normalizeText(summaryLines.join("\n"));
    const structuredData: Record<string, unknown> = {
      httpStatus: res.status,
      login: user.login,
      profile,
      publicRepos: user.public_repos,
      recentRepoNames,
      recentEventIds,
    };

    return NormalizedCaptureSchema.parse({
      sourceType: "GITHUB_PROFILE",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation: {
        value: String(user.public_repos),
        semanticType: "count",
      },
      contentHash: computeCaptureContentHash({ contentText, structuredData }),
      sourceRevision: res.headers.etag ?? null,
      warnings,
    });
  }
}
