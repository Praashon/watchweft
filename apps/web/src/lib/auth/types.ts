// SPDX-License-Identifier: Apache-2.0
export interface AuthenticatedActor {
  userId: string;
  email: string | null;
  displayName: string | null;
}

export interface AuthProvider {
  isConfigured(): boolean;
  getSessionActor(): Promise<AuthenticatedActor | null>;
}

export class UnauthenticatedError extends Error {
  readonly code = "UNAUTHENTICATED";

  constructor(message = "Authentication required") {
    super(message);
    this.name = "UnauthenticatedError";
  }
}
