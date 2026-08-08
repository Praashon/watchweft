// SPDX-License-Identifier: Apache-2.0
import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { isClerkPublishableKeyConfigured } from "@/lib/auth/config";

interface AuthShellProviderProps {
  children: ReactNode;
}

export function AuthShellProvider({ children }: AuthShellProviderProps) {
  if (!isClerkPublishableKeyConfigured()) {
    return <>{children}</>;
  }

  return (
    <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up" afterSignOutUrl="/">
      {children}
    </ClerkProvider>
  );
}
