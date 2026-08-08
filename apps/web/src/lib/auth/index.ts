// SPDX-License-Identifier: Apache-2.0
import { clerkAuthProvider } from "./clerk-provider";
import { UnauthenticatedError, type AuthProvider, type AuthenticatedActor } from "./types";

export {
  getClerkWebhookSigningSecret,
  isClerkFullyConfigured,
  isClerkPublishableKeyConfigured,
  isClerkServerConfigured,
} from "./config";
export { UnauthenticatedError, type AuthProvider, type AuthenticatedActor } from "./types";

let activeAuthProvider: AuthProvider = clerkAuthProvider;

export function setAuthProviderForTesting(provider: AuthProvider | null): void {
  activeAuthProvider = provider ?? clerkAuthProvider;
}

export function isAuthConfigured(): boolean {
  return activeAuthProvider.isConfigured();
}

export async function getSessionActor(): Promise<AuthenticatedActor | null> {
  return activeAuthProvider.getSessionActor();
}

export async function requireSessionActor(): Promise<AuthenticatedActor> {
  const actor = await getSessionActor();
  if (!actor) {
    throw new UnauthenticatedError();
  }
  return actor;
}
