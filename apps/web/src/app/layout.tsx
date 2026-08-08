// SPDX-License-Identifier: Apache-2.0
import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { AuthShellProvider } from "@/components/auth-shell-provider";
import "./globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "WatchWeft",
  description:
    "Open-source, self-hostable monitoring platform for supported public web pages, app listings, and GitHub resources.",
};

interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="en"
      data-theme="light"
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[var(--radius-md)] focus:bg-[var(--accent-primary)] focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-[var(--accent-text-on)]"
        >
          Skip to main content
        </a>
        <AuthShellProvider>{children}</AuthShellProvider>
      </body>
    </html>
  );
}
