// SPDX-License-Identifier: Apache-2.0
import Link from "next/link";
import { HeaderAuthControls } from "./header-auth-controls";
import { ThemeToggle } from "./theme-toggle";

interface AppHeaderProps {
  activePath: "/" | "/dashboard" | "/alerts" | "/settings" | "/demo" | "/status";
}

const NAV_ITEMS: Array<{
  href: "/" | "/dashboard" | "/alerts" | "/settings" | "/demo" | "/status";
  label: string;
}> = [
  { href: "/", label: "Overview" },
  { href: "/dashboard", label: "Monitors" },
  { href: "/alerts", label: "Alerts" },
  { href: "/demo", label: "Demo" },
  { href: "/settings", label: "Settings" },
  { href: "/status", label: "Status" },
];

export function AppHeader({ activePath }: AppHeaderProps) {
  return (
    <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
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

          <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const isCurrent = item.href === activePath;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isCurrent ? "page" : undefined}
                  className={
                    isCurrent
                      ? "rounded-[var(--radius-md)] bg-[var(--accent-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-primary)]"
                      : "rounded-[var(--radius-md)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <HeaderAuthControls />
        </div>
      </div>
    </header>
  );
}
