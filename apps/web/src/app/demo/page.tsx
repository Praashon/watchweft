// SPDX-License-Identifier: Apache-2.0
import { AppHeader } from "@/components/app-header";
import { DemoClient } from "@/components/demo-client";
import { DEMO_FIXTURES } from "@/lib/demo-fixtures";

export const dynamic = "force-dynamic";

export default function DemoPage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <AppHeader activePath="/demo" />
      <DemoClient fixtures={DEMO_FIXTURES} />
    </div>
  );
}
