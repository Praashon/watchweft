// SPDX-License-Identifier: Apache-2.0
import {
  Activity,
  BellRing,
  CheckCircle2,
  Eye,
  GitBranch,
  Globe,
  PlayCircle,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import Link from "next/link";
import { AppHeader } from "@/components/app-header";

const HOW_IT_WORKS_STEPS = [
  {
    step: "Step 1",
    title: "Pick what you want to watch",
    description:
      "Add a supported public web page, GitHub repository or profile, Apple App Store listing, or F-Droid app. Optionally click right on the part of a web page you care about.",
    icon: Eye,
  },
  {
    step: "Step 2",
    title: "Choose when to get notified",
    description:
      "Get alerted on any change, price drop, keyword, back-in-stock change, new GitHub release, or version bump. The first check only saves your starting baseline.",
    icon: BellRing,
  },
  {
    step: "Step 3",
    title: "Inspect exact before-and-after changes",
    description:
      "View side-by-side line changes and delivery history in your WatchWeft inbox, Discord, Telegram, Email, Browser Push, or custom Webhook.",
    icon: CheckCircle2,
  },
];

const SUPPORTED_SOURCES = [
  {
    title: "Public Web Pages",
    badge: "Fast & Standard",
    description:
      "Tracks whole pages or a specific clicked section. Flags broken selections for review instead of guessing a different element.",
    icon: Globe,
  },
  {
    title: "Rendered Dynamic Pages",
    badge: "Requires Browser Worker",
    description:
      "Captures pages loaded by client scripts inside an isolated headless browser container blocked from private networks.",
    icon: Activity,
  },
  {
    title: "GitHub Repositories & Profiles",
    badge: "Public API",
    description:
      "Monitors latest releases, tags, and public profile fields. Honors ETag caching and rate limits automatically.",
    icon: GitBranch,
  },
  {
    title: "Apple App Store, F-Droid & Google Play",
    badge: "Google Play: Experimental",
    description:
      "Tracks iOS and F-Droid app versions and pricing cleanly. Google Play public page parsing is best-effort and never guesses missing fields.",
    icon: Smartphone,
  },
];

const SAFETY_GUARANTEES = [
  "Every web page check and custom webhook passes strict public-network safety rules that block private network addresses.",
  "Your first snapshot always sets a baseline without firing an alert by mistake.",
  "You only receive an alert when a condition changes state, protected by cooldown timers to prevent repeat noise.",
  "If a website moves the element you selected, WatchWeft pauses alerts and lets you re-select it clearly.",
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/" />

      <main id="main-content" className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
        <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-10">
          <div className="max-w-3xl space-y-4">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              Know the moment a public web page, GitHub release, or app listing changes
            </h1>

            <p className="text-sm leading-6 text-[var(--text-secondary)] sm:text-base">
              WatchWeft checks supported public sources on a schedule you control, shows exact
              before-and-after differences, and notifies you only when your alert rules are met.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/dashboard"
                className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-text-on)] transition-colors hover:bg-[var(--accent-hover)]"
              >
                <span>Open Monitors</span>
              </Link>
              <Link
                href="/demo"
                className="inline-flex h-10 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <PlayCircle className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>Try Interactive Demo</span>
              </Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="how-it-works-heading" className="space-y-4">
          <h2
            id="how-it-works-heading"
            className="text-base font-semibold tracking-tight text-[var(--text-primary)]"
          >
            How WatchWeft Works
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--accent-primary)]">
                      {item.step}
                    </span>
                    <Icon className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="sources-heading" className="space-y-4">
          <h2
            id="sources-heading"
            className="text-base font-semibold tracking-tight text-[var(--text-primary)]"
          >
            Supported Sources
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {SUPPORTED_SOURCES.map((source) => {
              const Icon = source.icon;
              return (
                <div
                  key={source.title}
                  className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {source.title}
                      </h3>
                    </div>
                    <span className="shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-recessed)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      {source.badge}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                    {source.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="safety-guarantees-heading"
          className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2
              id="safety-guarantees-heading"
              className="text-sm font-semibold text-[var(--text-primary)]"
            >
              Built for Accuracy and Safety
            </h2>
          </div>
          <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {SAFETY_GUARANTEES.map((line) => (
              <li
                key={line}
                className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs leading-5 text-[var(--text-secondary)]"
              >
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
                  aria-hidden="true"
                />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
