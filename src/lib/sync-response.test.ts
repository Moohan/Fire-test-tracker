import { describe, expect, it } from "vitest";
import { AUTH_REQUIRED, classifySyncFailure } from "./sync-response";

describe("queued sync response classification", () => {
  it("keeps a 401 retryable when revalidation confirms the original tester", () => {
    expect(classifySyncFailure(401, "Unauthorized", "tester-a", "tester-a")).toBeUndefined();
  });

  it("requires the original tester when revalidation has no matching identity", () => {
    expect(classifySyncFailure(401, "Unauthorized", "tester-a", undefined)).toBe(AUTH_REQUIRED);
    expect(classifySyncFailure(401, "Unauthorized", "tester-a", "tester-b")).toBe(AUTH_REQUIRED);
  });

  it("keeps an ownership mismatch retryable after the original tester is revalidated", () => {
    expect(classifySyncFailure(403, "Sign in as the original tester before syncing.", "tester-a", "tester-a")).toBeUndefined();
  });

  it("requires the original tester after an ownership mismatch for another account", () => {
    expect(classifySyncFailure(403, "Sign in as the original tester before syncing.", "tester-a", "tester-b")).toBe(AUTH_REQUIRED);
    expect(classifySyncFailure(403, "Sign in as the original tester before syncing.", "tester-a", undefined)).toBe(AUTH_REQUIRED);
  });

  it("keeps genuine validation and permission rejections distinct", () => {
    expect(classifySyncFailure(403, "Forbidden by policy", "tester-a", "tester-a")).toBe("Forbidden by policy");
    expect(classifySyncFailure(409, "Equipment is no longer eligible", "tester-a", "tester-a")).toBe("Equipment is no longer eligible");
  });
});
