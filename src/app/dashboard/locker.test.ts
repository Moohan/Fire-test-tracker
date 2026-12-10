import { describe, expect, it } from "vitest";
import { lockerKey, lockerLabel } from "./locker";

describe("locker keys", () => {
  it("groups null and blank locations without crashing during sorting", () => {
    const keys = [...new Set(["Locker 1", null, "", "  "].map(lockerKey))].sort((a, b) => a.localeCompare(b));
    expect(keys.map(lockerLabel).sort()).toEqual(["Locker 1", "Unassigned"]);
  });
  it("distinguishes unassigned from all lockers and literal names", () => {
    expect(lockerKey(null)).not.toBe("");
    expect(lockerKey(null)).not.toBe(lockerKey("null"));
    expect(lockerKey(null)).not.toBe(lockerKey("Unassigned"));
    expect([null, "Locker 1"].filter(location => lockerKey(location) === lockerKey(null))).toEqual([null]);
  });
});
