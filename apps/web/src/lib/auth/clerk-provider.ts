// SPDX-License-Identifier: Apache-2.0
import { auth, currentUser } from "@clerk/nextjs/server";
import { isClerkFullyConfigured } from "./config";
import type { AuthProvider, AuthenticatedActor } from "./types";

export const clerkAuthProvider: AuthProvider = {
  isConfigured() {
    return isClerkFullyConfigured();
  },

  async getSessionActor(): Promise<AuthenticatedActor | null> {
    if (!isClerkFullyConfigured()) {
      return null;
    }

    const session = await auth();
    if (!session.isAuthenticated || !session.userId) {
      return null;
    }

    let email: string | null = null;
    let displayName: string | null = null;

    try {
      const user = await currentUser();
      if (user) {
        email =
          user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? null;
        const fullName = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
        displayName = fullName.length > 0 ? fullName : (user.username ?? null);
      }
    } catch {
      // Session claims remain authoritative even if profile enrichment fails temporarily.
    }

    return {
      userId: session.userId,
      email,
      displayName,
    };
  },
};
