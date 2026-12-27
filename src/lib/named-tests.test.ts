import { describe, expect, it } from "vitest";
import {
  matchesRequirement,
  namedRequirementData,
  namedRequirementsSchema,
  satisfiesRequirement,
} from "./named-tests";
import { isWithinWindow } from "./testing-windows";

const pressure = {
  frequency: "ANNUAL" as const,
  type: "FUNCTIONAL" as const,
  name: "Pressure test",
  instructions: "Follow EIC",
  testKey: "pressure",
};
const weekly = { frequency: "WEEKLY", type: "VISUAL" };
describe("named test satisfaction", () => {
  it("only accepts a passing log with the exact named identity", () => {
    expect(
      satisfiesRequirement(pressure, { type: "FUNCTIONAL", result: "PASS" }),
    ).toBe(false);
    expect(
      satisfiesRequirement(pressure, { type: "ACCEPTANCE", result: "PASS" }),
    ).toBe(false);
    expect(
      satisfiesRequirement(pressure, {
        type: "FUNCTIONAL",
        requirementKey: "other",
        result: "PASS",
      }),
    ).toBe(false);
    expect(
      satisfiesRequirement(pressure, {
        type: "FUNCTIONAL",
        requirementKey: "pressure",
        result: "FAIL",
      }),
    ).toBe(false);
    expect(
      satisfiesRequirement(pressure, {
        type: "FUNCTIONAL",
        requirementKey: "pressure",
        result: "PASS",
      }),
    ).toBe(true);
  });
  it("preserves legacy functional-to-visual satisfaction without implicit named credit", () => {
    expect(
      satisfiesRequirement(weekly, { type: "FUNCTIONAL", result: "PASS" }),
    ).toBe(true);
    expect(
      satisfiesRequirement(weekly, { type: "ACCEPTANCE", result: "PASS" }),
    ).toBe(true);
    expect(
      matchesRequirement(weekly, {
        type: "FUNCTIONAL",
        result: "PASS",
        requirementKey: "pressure",
      }),
    ).toBe(false);
    expect(
      satisfiesRequirement(
        { type: "FUNCTIONAL", frequency: "WEEKLY" },
        { type: "VISUAL", result: "PASS" },
      ),
    ).toBe(false);
  });
  it("never lets after-use logs satisfy generic or named recurring requirements", () => {
    const afterUsePass = { type: "FUNCTIONAL", testCode: "U", result: "PASS" };
    const afterUseFail = { type: "FUNCTIONAL", testCode: "U", result: "FAIL" };
    for (const frequency of [
      "WEEKLY",
      "MONTHLY",
      "QUARTERLY",
      "ANNUAL",
    ] as const) {
      expect(
        matchesRequirement({ frequency, type: "VISUAL" }, afterUsePass),
      ).toBe(false);
      expect(
        satisfiesRequirement({ frequency, type: "VISUAL" }, afterUsePass),
      ).toBe(false);
      expect(
        satisfiesRequirement({ frequency, type: "FUNCTIONAL" }, afterUsePass),
      ).toBe(false);
      expect(
        matchesRequirement({ frequency, type: "FUNCTIONAL" }, afterUseFail),
      ).toBe(false);
      expect(
        satisfiesRequirement(
          { ...pressure, frequency },
          { ...afterUsePass, requirementKey: "pressure" },
        ),
      ).toBe(false);
    }
    expect(
      satisfiesRequirement(weekly, {
        type: "FUNCTIONAL",
        testCode: "W",
        result: "PASS",
      }),
    ).toBe(true);
  });
  it("retains identity only for unchanged requirements", () => {
    expect(
      namedRequirementData([pressure], [pressure], () => "new")[0].testKey,
    ).toBe("pressure");
    expect(
      namedRequirementData(
        [{ ...pressure, instructions: "Updated" }],
        [pressure],
        () => "new",
      )[0].testKey,
    ).toBe("new");
    expect(namedRequirementData([pressure], [], () => "child")[0].testKey).toBe(
      "child",
    );
  });
  it("rejects duplicate names within the same frequency", () => {
    expect(
      namedRequirementsSchema.safeParse([
        pressure,
        { ...pressure, name: "pressure TEST" },
      ]).success,
    ).toBe(false);
    expect(
      namedRequirementsSchema.safeParse([
        pressure,
        { ...pressure, frequency: "MONTHLY" },
      ]).success,
    ).toBe(true);
  });
  it("retains calendar-year boundaries", () => {
    expect(
      isWithinWindow(new Date(2026, 0, 1), "ANNUAL", new Date(2026, 11, 31)),
    ).toBe(true);
    expect(
      isWithinWindow(new Date(2025, 11, 31), "ANNUAL", new Date(2026, 0, 1)),
    ).toBe(false);
  });
});
