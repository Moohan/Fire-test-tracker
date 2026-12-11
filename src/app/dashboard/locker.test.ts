import { describe, expect, it } from "vitest";
import { effectiveLocker, lockerKey, lockerLabel } from "./locker";

describe("locker keys", () => {
  it("groups null and blank locations without crashing during sorting", () => {
    const keys = [...new Set(["Locker 1", null, "", "  "].map(lockerKey))].sort((a, b) => a.localeCompare(b));
    expect(keys.map(lockerLabel).sort()).toEqual(["Locker: Locker 1", "No locker assigned"]);
  });
  it("distinguishes unassigned from all lockers and literal names", () => {
    expect(lockerLabel(lockerKey(null))).not.toBe(lockerLabel(lockerKey("Unassigned")));
    expect(lockerLabel(lockerKey(null))).not.toBe(lockerLabel(lockerKey("No locker assigned")));
    expect(lockerKey(null)).not.toBe("");
    expect(lockerKey(null)).not.toBe(lockerKey("null"));
    expect(lockerKey(null)).not.toBe(lockerKey("Unassigned"));
    expect([null, "Locker 1"].filter(location => lockerKey(location) === lockerKey(null))).toEqual([null]);
  });
});

describe("locker selection", () => {
  it("falls back to all lockers when a selected locker disappears", () => {
    expect(effectiveLocker(lockerKey("A"), [lockerKey("B")])).toBe("");
  });
  it("preserves available selections, including missing locations", () => {
    const keys = [lockerKey("A"), lockerKey(null)];
    expect(effectiveLocker(keys[0], keys)).toBe(keys[0]);
    expect(effectiveLocker(keys[1], keys)).toBe(keys[1]);
    expect(effectiveLocker("", keys)).toBe("");
  });
});
