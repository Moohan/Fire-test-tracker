export const AUTH_REQUIRED = "AUTH_REQUIRED: Sign in again as the original tester to sync this submission.";

export function classifySyncFailure(
  status: number,
  message: string | undefined,
  queuedOwnerId: string,
  refreshedOwnerId: string | undefined,
): string | undefined {
  if (status === 401 || (status === 403 && message?.startsWith("Sign in as the original tester"))) {
    // A successful refresh for the original tester is transient: retry the
    // same immutable submission once. Never change its owner.
    return refreshedOwnerId === queuedOwnerId ? undefined : AUTH_REQUIRED;
  }
  if ([400, 403, 404, 409].includes(status)) return message || "HTTP " + status;
  return undefined;
}
