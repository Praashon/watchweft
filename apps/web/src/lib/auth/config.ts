// SPDX-License-Identifier: Apache-2.0
function hasRealCredential(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed.includes("replace_with")) {
    return false;
  }
  return true;
}

export function isClerkPublishableKeyConfigured(): boolean {
  return hasRealCredential(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
}

export function isClerkServerConfigured(): boolean {
  return hasRealCredential(process.env.CLERK_SECRET_KEY);
}

export function isClerkFullyConfigured(): boolean {
  return isClerkPublishableKeyConfigured() && isClerkServerConfigured();
}

export function getClerkWebhookSigningSecret(): string | null {
  const candidate =
    process.env.CLERK_WEBHOOK_SIGNING_SECRET ?? process.env.CLERK_WEBHOOK_SECRET ?? "";
  return hasRealCredential(candidate) ? candidate.trim() : null;
}
