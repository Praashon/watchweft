// SPDX-License-Identifier: Apache-2.0
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  CaptureFailureError,
  GithubProfileAdapter,
  GithubRepositoryAdapter,
  extractGithubRepoSlug,
  extractGithubUsername,
} from "../index.js";

describe("GitHub adapters", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
    servers.length = 0;
  });

  async function startJsonServer(
    handler: http.RequestListener,
  ): Promise<{ port: number; origin: string }> {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    return { port: address.port, origin: `http://127.0.0.1:${address.port}` };
  }

  it("validates and normalizes GitHub profile usernames and repository slugs", async () => {
    expect(extractGithubUsername("octocat")).toBe("octocat");
    expect(extractGithubUsername("https://github.com/octocat")).toBe("octocat");
    expect(extractGithubUsername("https://github.com/octocat/Spoon-Knife")).toBeNull();
    expect(extractGithubUsername("https://evil.example.com/octocat")).toBeNull();

    expect(extractGithubRepoSlug("acme/widget")).toEqual({ owner: "acme", repo: "widget" });
    expect(extractGithubRepoSlug("https://github.com/acme/widget.git")).toEqual({
      owner: "acme",
      repo: "widget",
    });
    expect(extractGithubRepoSlug("https://gitlab.com/acme/widget")).toBeNull();

    const profileAdapter = new GithubProfileAdapter();
    await expect(profileAdapter.validateTarget("octocat")).resolves.toMatchObject({
      href: "https://github.com/octocat",
    });
    await expect(profileAdapter.validateTarget("https://example.com/octocat")).rejects.toThrow(
      CaptureFailureError,
    );

    const repoAdapter = new GithubRepositoryAdapter();
    await expect(repoAdapter.validateTarget("acme/widget")).resolves.toMatchObject({
      href: "https://github.com/acme/widget",
    });
    await expect(repoAdapter.validateTarget("not-a-repo")).rejects.toThrow(CaptureFailureError);
  });

  it("captures GitHub profile, recent repos, ETag, and explicit public events warning", async () => {
    const server = await startJsonServer((req, res) => {
      if (req.url === "/users/octocat") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          ETag: '"gh-profile-v1"',
        });
        res.end(
          JSON.stringify({
            login: "octocat",
            name: "The Octocat",
            bio: "GitHub mascot",
            company: "@github",
            location: "San Francisco",
            blog: "https://github.blog",
            public_repos: 8,
            followers: 12000,
          }),
        );
        return;
      }
      if (req.url === "/users/octocat/repos?sort=created&per_page=10") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([{ name: "Spoon-Knife" }, { name: "Hello-World" }]));
        return;
      }
      if (req.url === "/users/octocat/events/public?per_page=10") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify([{ id: "9001", type: "WatchEvent" }]));
        return;
      }
      res.writeHead(404).end();
    });

    const adapter = new GithubProfileAdapter({
      apiBaseUrl: server.origin,
      allowLoopbackForTests: true,
    });

    const capture = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000001",
      target: new URL("https://github.com/octocat"),
      config: { includeRecentRepos: true, includePublicEvents: true },
      signal: new AbortController().signal,
    });

    expect(capture.sourceType).toBe("GITHUB_PROFILE");
    expect(capture.sourceRevision).toBe('"gh-profile-v1"');
    expect(capture.structuredData.publicRepos).toBe(8);
    expect(capture.structuredData.recentRepoNames).toEqual(["Spoon-Knife", "Hello-World"]);
    expect(capture.structuredData.recentEventIds).toEqual(["9001:WatchEvent"]);
    expect(capture.warnings.some((w) => w.startsWith("GITHUB_PUBLIC_EVENTS_LIMITED:"))).toBe(true);
    expect(capture.numericObservation).toEqual({ value: "8", semanticType: "count" });
  });

  it("handles 304 Not Modified and classifies 403/429 rate-limit responses", async () => {
    let mode: "304" | "403_RL" | "429" | "404" = "304";
    const server = await startJsonServer((req, res) => {
      if (req.url === "/users/octocat") {
        if (mode === "304") {
          expect(req.headers["if-none-match"]).toBe('"prev-etag"');
          res.writeHead(304);
          res.end();
          return;
        }
        if (mode === "403_RL") {
          res.writeHead(403, {
            "Content-Type": "application/json",
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 90),
          });
          res.end(JSON.stringify({ message: "API rate limit exceeded" }));
          return;
        }
        if (mode === "429") {
          res.writeHead(429, {
            "Content-Type": "application/json",
            "Retry-After": "45",
          });
          res.end(JSON.stringify({ message: "Too Many Requests" }));
          return;
        }
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "Not Found" }));
        return;
      }
      res.writeHead(404).end();
    });

    const adapter = new GithubProfileAdapter({
      apiBaseUrl: server.origin,
      allowLoopbackForTests: true,
    });

    const prevHash = "a".repeat(64);
    const notMod = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000002",
      target: new URL("https://github.com/octocat"),
      config: {},
      previousEtag: '"prev-etag"',
      previousContentHash: prevHash,
      signal: new AbortController().signal,
    });
    expect(notMod.notModified).toBe(true);
    expect(notMod.contentHash).toBe(prevHash);
    expect(notMod.sourceRevision).toBe('"prev-etag"');

    mode = "403_RL";
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000002",
        target: new URL("https://github.com/octocat"),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryable: true });

    mode = "429";
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000002",
        target: new URL("https://github.com/octocat"),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryable: true, retryAfterSeconds: 45 });

    mode = "404";
    await expect(
      adapter.capture({
        monitorId: "00000000-0000-4000-8000-000000000002",
        target: new URL("https://github.com/octocat"),
        config: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", retryable: false });
  });

  it("captures GitHub repository metadata, latest release, missing releases, and 304", async () => {
    let hasRelease = true;
    let returnNotModified = false;

    const server = await startJsonServer((req, res) => {
      if (req.url === "/repos/acme/widget") {
        if (returnNotModified) {
          res.writeHead(304);
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json",
          ETag: '"repo-etag-1"',
        });
        res.end(
          JSON.stringify({
            full_name: "acme/widget",
            description: "Monitoring toolkit",
            stargazers_count: 512,
            archived: false,
            default_branch: "main",
          }),
        );
        return;
      }
      if (req.url === "/repos/acme/widget/releases/latest") {
        if (!hasRelease) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ message: "Not Found" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: 445566,
            tag_name: "v2.4.1",
            name: "Version 2.4.1",
            prerelease: false,
            published_at: "2026-10-01T12:00:00Z",
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const adapter = new GithubRepositoryAdapter({
      apiBaseUrl: server.origin,
      allowLoopbackForTests: true,
    });

    const withRelease = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000003",
      target: new URL("https://github.com/acme/widget"),
      config: {},
      signal: new AbortController().signal,
    });
    expect(withRelease.sourceType).toBe("GITHUB_REPOSITORY");
    expect(withRelease.structuredData.latestReleaseTag).toBe("v2.4.1");
    expect(withRelease.structuredData.latestReleaseId).toBe("445566");
    expect(withRelease.structuredData.stars).toBe(512);
    expect(withRelease.numericObservation).toEqual({ value: "2.4", semanticType: "version" });

    hasRelease = false;
    const withoutRelease = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000003",
      target: new URL("https://github.com/acme/widget"),
      config: {},
      signal: new AbortController().signal,
    });
    expect(withoutRelease.structuredData.latestReleaseTag).toBeNull();
    expect(withoutRelease.numericObservation).toBeNull();

    returnNotModified = true;
    const prevHash = "b".repeat(64);
    const notMod = await adapter.capture({
      monitorId: "00000000-0000-4000-8000-000000000003",
      target: new URL("https://github.com/acme/widget"),
      config: {},
      previousEtag: '"repo-etag-1"',
      previousContentHash: prevHash,
      signal: new AbortController().signal,
    });
    expect(notMod.notModified).toBe(true);
    expect(notMod.contentHash).toBe(prevHash);
  });
});
