export const AUTH_REQUIRED = "AUTH_REQUIRED: Sign in again as the original tester to sync this submission.";

export function classifySyncFailure(
  status: number,
  message: string | undefined,
  queuedOwnerId: string,
  refreshedOwnerId: string | undefined,
): string | undefined {
  if (status === 401) {
    // A successful refresh for the same tester is transient: leave the item
    // active so the next sync pass retries it. Never change its owner.
    return refreshedOwnerId === queuedOwnerId ? undefined : AUTH_REQUIRED;
  }
  if (status === 403 && message?.startsWith("Sign in as the original tester")) {
    return AUTH_REQUIRED;
  }
  if ([400, 403, 404, 409].includes(status)) return message || "HTTP " + status;
  return undefined;
}
