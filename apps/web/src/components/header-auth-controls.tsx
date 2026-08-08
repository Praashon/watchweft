// SPDX-License-Identifier: Apache-2.0
import { Show, UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { Suspense } from "react";
import { isClerkPublishableKeyConfigured } from "@/lib/auth/config";

export function HeaderAuthControls() {
  if (!isClerkPublishableKeyConfigured()) {
    return (
      <div className="flex items-center gap-2">
        <Link
          href="/sign-in"
          className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div
          aria-hidden="true"
          className="h-8 w-24 rounded-[var(--radius-md)] bg-[var(--bg-recessed)]"
        />
      }
    >
      <Show when="signed-out">
        <div className="flex items-center gap-2">
          <Link
            href="/sign-in"
            className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="inline-flex h-8 items-center rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-text-on)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            Create account
          </Link>
        </div>
      </Show>
      <Show when="signed-in">
        <div className="flex items-center gap-2.5">
          <Link
            href="/dashboard"
            className="inline-flex h-8 items-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            Dashboard
          </Link>
          <UserButton />
        </div>
      </Show>
    </Suspense>
  );
}
