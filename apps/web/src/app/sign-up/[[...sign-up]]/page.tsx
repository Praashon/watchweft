// SPDX-License-Identifier: Apache-2.0
import { SignUp } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { isClerkFullyConfigured } from "@/lib/auth/config";

export default function SignUpPage() {
  const configured = isClerkFullyConfigured();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] text-xs font-bold tracking-tight text-[var(--accent-text-on)]"
              aria-hidden="true"
            >
              W
            </span>
            <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              WatchWeft
            </span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 items-center justify-center px-4 py-12">
        {configured ? (
          <Suspense
            fallback={
              <div className="w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-xs text-[var(--text-secondary)]">
                Loading sign-up form...
              </div>
            }
          >
            <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
          </Suspense>
        ) : (
          <section className="w-full space-y-4 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
            <div className="space-y-1.5">
              <span className="inline-block rounded-[var(--radius-sm)] border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-warn-text)]">
                Authentication not configured
              </span>
              <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                Configure Clerk keys to enable sign-up
              </h1>
              <p className="text-xs leading-5 text-[var(--text-secondary)]">
                Add your Clerk keys to the root{" "}
                <code className="rounded bg-[var(--bg-recessed)] px-1 py-0.5">.env</code> file and
                restart{" "}
                <code className="rounded bg-[var(--bg-recessed)] px-1 py-0.5">pnpm dev</code>.
              </p>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-3 font-mono text-[11px] leading-5 text-[var(--text-primary)]">
              <div>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...</div>
              <div>CLERK_SECRET_KEY=sk_test_...</div>
              <div>CLERK_WEBHOOK_SIGNING_SECRET=whsec_...</div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <Link
                href="/"
                className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                Back to overview
              </Link>
              <Link
                href="/sign-in"
                className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
              >
                Sign-in setup details
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
