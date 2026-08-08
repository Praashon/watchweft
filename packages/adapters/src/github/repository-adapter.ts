// SPDX-License-Identifier: Apache-2.0
import {
  computeCaptureContentHash,
  NormalizedCaptureSchema,
  normalizeText,
  parseComparableVersion,
  type CaptureContext,
  type NormalizedCapture,
  type TrackerAdapter,
} from "@watchweft/core";
import { safeFetch, SsrfTransportError } from "@watchweft/security";
import { z } from "zod";
import { CaptureFailureError } from "../errors.js";
import {
  computeGithubRateLimitRetrySeconds,
  type GithubAdapterTransportOverrides,
} from "./profile-adapter.js";

export const GithubRepositoryConfigSchema = z.object({
  includePrereleases: z.boolean().default(false),
});

export type GithubRepositoryConfig = z.infer<typeof GithubRepositoryConfigSchema>;

const GithubRepoApiSchema = z.object({
  full_name: z.string(),
  description: z.string().nullable().optional(),
  stargazers_count: z.number().int().min(0).default(0),
  archived: z.boolean().default(false),
  default_branch: z.string().default("main"),
});

const GithubReleaseApiSchema = z.object({
  id: z.number().int(),
  tag_name: z.string(),
  name: z.string().nullable().optional(),
  prerelease: z.boolean().default(false),
  published_at: z.string().nullable().optional(),
});

const REPO_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;

export function extractGithubRepoSlug(input: string): { owner: string; repo: string } | null {
  const trimmed = input.trim().replace(/\.git$/i, "");
  if (!trimmed.includes("://")) {
    const parts = trimmed.split("/").filter(Boolean);
    if (
      parts.length === 2 &&
      parts[0] &&
      parts[1] &&
      REPO_SEGMENT_RE.test(parts[0]) &&
      REPO_SEGMENT_RE.test(parts[1])
    ) {
      return { owner: parts[0], repo: parts[1] };
    }
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== "github.com") {
      return null;
    }
    const segs = parsed.pathname.split("/").filter(Boolean);
    if (segs.length < 2 || !segs[0] || !segs[1]) {
      return null;
    }
    if (!REPO_SEGMENT_RE.test(segs[0]) || !REPO_SEGMENT_RE.test(segs[1])) {
      return null;
    }
    return { owner: segs[0], repo: segs[1].replace(/\.git$/i, "") };
  } catch {
    return null;
  }
}

export class GithubRepositoryAdapter implements TrackerAdapter<GithubRepositoryConfig> {
  readonly sourceType = "GITHUB_REPOSITORY" as const;
  private readonly overrides: GithubAdapterTransportOverrides;

  constructor(overrides: GithubAdapterTransportOverrides = {}) {
    this.overrides = overrides;
  }

  validateConfig(config: unknown): GithubRepositoryConfig {
    return GithubRepositoryConfigSchema.parse(config ?? {});
  }

  async validateTarget(input: string): Promise<URL> {
    const slug = extractGithubRepoSlug(input);
    if (!slug) {
      throw new CaptureFailureError({
        code: "SSRF_BLOCKED",
        message: "Enter owner/repo or https://github.com/owner/repo",
        retryable: false,
      });
    }
    return new URL(`https://github.com/${slug.owner}/${slug.repo}`);
  }

  async capture(context: CaptureContext): Promise<NormalizedCapture> {
    this.validateConfig(context.config);
    const slug = extractGithubRepoSlug(context.target.toString());
    if (!slug) {
      throw new CaptureFailureError({
        code: "PARSE_UNSUPPORTED",
        message: "Target is not a valid GitHub repository",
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

    const repoEndpoint = `${baseUrl}/repos/${encodeURIComponent(slug.owner)}/${encodeURIComponent(slug.repo)}`;
    const allowedPorts = this.overrides.allowLoopbackForTests
      ? [80, 443, new URL(baseUrl).port ? Number(new URL(baseUrl).port) : 80]
      : undefined;

    const repoRes = await safeFetch(repoEndpoint, {
      method: "GET",
      headers,
      allowedMimeTypes: ["application/json"],
      maxResponseBytes: this.overrides.maxResponseBytes ?? 512 * 1024,
      maxDurationMs: this.overrides.maxDurationMs ?? 10000,
      allowedPorts,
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

    if (repoRes.status === 304) {
      const preservedHash =
        context.previousContentHash ??
        computeCaptureContentHash({
          contentText: `GitHub repo ${slug.owner}/${slug.repo}`,
          structuredData: {},
        });
      return NormalizedCaptureSchema.parse({
        sourceType: "GITHUB_REPOSITORY",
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

    const rateRetry = computeGithubRateLimitRetrySeconds(repoRes.headers);
    if (repoRes.status === 429 || (repoRes.status === 403 && rateRetry !== null)) {
      throw new CaptureFailureError({
        code: "RATE_LIMITED",
        message: "GitHub API rate limit reached; retry scheduled after reset window",
        retryable: true,
        httpStatus: repoRes.status,
        retryAfterSeconds: rateRetry ?? 120,
      });
    }

    if (repoRes.status === 404) {
      throw new CaptureFailureError({
        code: "NOT_FOUND",
        message: `GitHub repository "${slug.owner}/${slug.repo}" was not found`,
        retryable: false,
        httpStatus: 404,
      });
    }

    if (repoRes.status >= 400) {
      throw new CaptureFailureError({
        code: repoRes.status >= 500 ? "UPSTREAM_SERVER_ERROR" : "ACCESS_DENIED",
        message: `GitHub API returned HTTP ${repoRes.status}`,
        retryable: repoRes.status >= 500,
        httpStatus: repoRes.status,
      });
    }

    const repoData = GithubRepoApiSchema.parse(JSON.parse(repoRes.bodyText));

    let latestRelease: z.infer<typeof GithubReleaseApiSchema> | null = null;
    const releaseRes = await safeFetch(`${repoEndpoint}/releases/latest`, {
      method: "GET",
      headers: { accept: "application/vnd.github+json" },
      allowedMimeTypes: ["application/json"],
      maxResponseBytes: this.overrides.maxResponseBytes ?? 512 * 1024,
      maxDurationMs: this.overrides.maxDurationMs ?? 10000,
      allowedPorts,
      dnsResolver: this.overrides.dnsResolver,
      allowLoopbackForTests: this.overrides.allowLoopbackForTests,
      signal: context.signal,
    }).catch(() => null);

    if (releaseRes && releaseRes.status === 200) {
      const parsedRelease = GithubReleaseApiSchema.safeParse(JSON.parse(releaseRes.bodyText));
      if (parsedRelease.success) {
        latestRelease = parsedRelease.data;
      }
    }

    const releaseTag = latestRelease?.tag_name ?? null;
    const summaryLines = [
      `Repository: ${repoData.full_name}`,
      `Description: ${repoData.description ?? "none"}`,
      `Latest release: ${releaseTag ?? "none published"}`,
      ...(latestRelease?.name ? [`Release title: ${latestRelease.name}`] : []),
      ...(latestRelease?.published_at ? [`Published: ${latestRelease.published_at}`] : []),
      `Stars: ${repoData.stargazers_count}`,
      `Archived: ${repoData.archived ? "yes" : "no"}`,
    ];

    const contentText = normalizeText(summaryLines.join("\n"));
    const structuredData: Record<string, unknown> = {
      httpStatus: repoRes.status,
      fullName: repoData.full_name,
      description: repoData.description ?? null,
      stars: repoData.stargazers_count,
      archived: repoData.archived,
      defaultBranch: repoData.default_branch,
      latestReleaseId: latestRelease ? String(latestRelease.id) : null,
      latestReleaseTag: releaseTag,
      latestReleaseName: latestRelease?.name ?? null,
      latestReleasePrerelease: latestRelease?.prerelease ?? false,
      publishedAt: latestRelease?.published_at ?? null,
      version: releaseTag,
    };

    const parsedSemver = releaseTag ? parseComparableVersion(releaseTag, "semver") : null;
    const numericVersion =
      parsedSemver && /^\d+\.\d+/.test(parsedSemver)
        ? parsedSemver.split("-")[0]?.split(".").slice(0, 2).join(".")
        : null;

    return NormalizedCaptureSchema.parse({
      sourceType: "GITHUB_REPOSITORY",
      capturedAt: new Date().toISOString(),
      contentText,
      structuredData,
      numericObservation: numericVersion
        ? { value: numericVersion, semanticType: "version" }
        : null,
      contentHash: computeCaptureContentHash({ contentText, structuredData }),
      sourceRevision: repoRes.headers.etag ?? null,
      warnings: [],
    });
  }
}
