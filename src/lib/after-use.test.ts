import { describe, expect, it } from "vitest";
import {
  afterUseNotes,
  afterUseSchema,
  eligibleAfterUseItem,
  isDeterministicAfterUseRejection,
  maxAfterUseItems,
} from "./after-use";

const item = { equipmentId: "eq-1", result: "PASS" as const };
const batch = {
  ownerId: "tester",
  submissionId: "d1c95d63-8ea4-428e-be25-630d56a13804",
  timestamp: "2026-12-27T12:00:00Z",
  items: [item],
};

describe("after-use submission validation", () => {
  it("requires a replay ID, owner and at least one unique item", () => {
    expect(afterUseSchema.safeParse(batch).success).toBe(true);
    expect(afterUseSchema.safeParse({ ...batch, items: [] }).success).toBe(
      false,
    );
    expect(
      afterUseSchema.safeParse({ ...batch, items: [item, item] }).success,
    ).toBe(false);
    expect(
      afterUseSchema.safeParse({
        ...batch,
        items: Array.from({ length: maxAfterUseItems + 1 }, (_, n) => ({
          ...item,
          equipmentId: String(n),
        })),
      }).success,
    ).toBe(false);
    expect(
      afterUseSchema.safeParse({
        ...batch,
        items: [{ ...item, result: "MAYBE" }],
      }).success,
    ).toBe(false);
    expect(
      afterUseSchema.safeParse({
        ...batch,
        incidentRef: "Drill 27/12/2026",
        items: [
          {
            equipmentId: "eq-1",
            result: "FAIL",
            hoursUsed: "0.25",
            notes: "Nozzle blocked",
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("joins an optional incident reference with per-item notes", () => {
    expect(afterUseNotes("Drill 27/12/2026", "Valve stiff")).toBe(
      "Drill 27/12/2026 — Valve stiff",
    );
    expect(afterUseNotes("  ", "  ")).toBeUndefined();
    expect(afterUseNotes(undefined, "Checked seals")).toBe("Checked seals");
  });

  it("rejects missing or retired equipment", () => {
    expect(eligibleAfterUseItem({ removedAt: null })).toBe(true);
    expect(eligibleAfterUseItem({ removedAt: new Date() })).toBe(false);
    expect(eligibleAfterUseItem(undefined)).toBe(false);
  });

  it("drops a queued online batch only for deterministic client rejections", () => {
    for (const status of [400, 403, 404, 409]) {
      expect(isDeterministicAfterUseRejection(status)).toBe(true);
    }
    for (const status of [401, 500, 502, 503]) {
      expect(isDeterministicAfterUseRejection(status)).toBe(false);
    }
  });
});
