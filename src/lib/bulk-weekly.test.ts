import { describe, expect, it } from "vitest";
import {
  bulkWeeklySchema,
  eligibleWeeklyRequirement,
  maxBulkWeeklyItems,
} from "./bulk-weekly";

const now = new Date("2026-12-11T12:00:00Z");
const visual = {
  id: "visual",
  frequency: "WEEKLY",
  type: "VISUAL",
  name: null,
  testKey: null,
};
const named = {
  id: "named",
  frequency: "WEEKLY",
  type: "VISUAL",
  name: "Check seal",
  testKey: "seal",
};
const equipment = {
  status: "ON_RUN",
  removedAt: null,
  expiryDate: null,
  requirementsProvisional: false,
  trackHours: false,
  requirements: [visual, named],
  testLogs: [],
};
const item = { equipmentId: "equipment", requirementId: visual.id };

describe("bulk weekly sign-off request", () => {
  it("requires confirmation and a week, rejecting duplicate equipment and oversized batches", () => {
    const batch = {
      confirmed: true,
      ownerId: "user",
      timestamp: "2026-12-11T12:00:00Z",
      submissionId: "d1c95d63-8ea4-428e-be25-630d56a13804",
      windowId: "2026-W50",
      items: [item],
    };
    expect(bulkWeeklySchema.safeParse(batch).success).toBe(true);
    expect(
      bulkWeeklySchema.safeParse({ ...batch, confirmed: false }).success,
    ).toBe(false);
    expect(
      bulkWeeklySchema.safeParse({ ...batch, windowId: "current" }).success,
    ).toBe(false);
    expect(bulkWeeklySchema.safeParse({ ...batch, items: [] }).success).toBe(
      false,
    );
    expect(
      bulkWeeklySchema.safeParse({
        ...batch,
        items: [item, { ...item, requirementId: "other" }],
      }).success,
    ).toBe(false);
    expect(
      bulkWeeklySchema.safeParse({
        ...batch,
        items: Array.from({ length: maxBulkWeeklyItems + 1 }, (_, n) => ({
          ...item,
          equipmentId: String(n),
        })),
      }).success,
    ).toBe(false);
  });
});

describe("server-side weekly eligibility", () => {
  it("rejects stale, off-the-run, retired, expired, provisional and hours-tracked records", () => {
    expect(eligibleWeeklyRequirement(equipment, visual.id, now)).toEqual(
      visual,
    );
    expect(eligibleWeeklyRequirement(equipment, "stale", now)).toBeUndefined();
    expect(
      eligibleWeeklyRequirement(undefined, visual.id, now),
    ).toBeUndefined();
    for (const change of [
      { status: "OFF_RUN" },
      { removedAt: now },
      { expiryDate: new Date("2026-12-10T12:00:00Z") },
      { requirementsProvisional: true },
      { trackHours: true },
      { requirements: [{ ...visual, frequency: "MONTHLY" }] },
      { requirements: [{ ...visual, type: "ACCEPTANCE" }] },
      { requirements: [{ ...visual, name: "Missing identity" }] },
    ])
      expect(
        eligibleWeeklyRequirement({ ...equipment, ...change }, visual.id, now),
      ).toBeUndefined();
  });

  it("rejects existing evidence without counting unrelated named checks", () => {
    const signed = {
      ...equipment,
      testLogs: [{ type: "FUNCTIONAL", requirementKey: null, result: "PASS" }],
    };
    expect(eligibleWeeklyRequirement(signed, visual.id, now)).toBeUndefined();
    expect(eligibleWeeklyRequirement(signed, named.id, now)).toEqual(named);
    const failed = {
      ...equipment,
      testLogs: [{ type: "VISUAL", requirementKey: "seal", result: "FAIL" }],
    };
    expect(eligibleWeeklyRequirement(failed, named.id, now)).toBeUndefined();
    expect(eligibleWeeklyRequirement(failed, visual.id, now)).toEqual(visual);
  });

  it("does not treat after-use logs as weekly evidence", () => {
    const afterUse = {
      ...equipment,
      testLogs: [
        {
          type: "FUNCTIONAL",
          requirementKey: null,
          result: "PASS",
          testCode: "U",
        },
      ],
    };
    expect(eligibleWeeklyRequirement(afterUse, visual.id, now)).toEqual(visual);
    expect(eligibleWeeklyRequirement(afterUse, named.id, now)).toEqual(named);
  });
});
