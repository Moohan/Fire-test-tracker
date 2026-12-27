import { z } from "zod";

export const namedRequirementSchema = z.object({
  name: z.string().trim().min(1).max(120),
  instructions: z.string().trim().max(2000),
  frequency: z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"]),
  type: z.enum(["VISUAL", "FUNCTIONAL"]),
});

export type NamedRequirement = z.infer<typeof namedRequirementSchema>;

export const namedRequirementsSchema = z
  .array(namedRequirementSchema)
  .max(40)
  .superRefine((rows, ctx) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      const key = row.frequency + ":" + row.name.toLowerCase();
      if (seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [index, "name"],
          message: "Duplicate named test for this frequency",
        });
      seen.add(key);
    });
  });

type StoredRequirement = {
  name?: string | null;
  instructions?: string | null;
  frequency: string;
  type: string;
  testKey?: string | null;
};

// Keep identity for unchanged tests; an edited procedure is a different requirement.
export function namedRequirementData(
  rows: NamedRequirement[],
  existing: StoredRequirement[],
  newKey: () => string,
) {
  return rows.map((row) => ({
    ...row,
    testKey:
      existing.find(
        (previous) =>
          previous.testKey &&
          previous.name === row.name &&
          (previous.instructions || "") === row.instructions &&
          previous.frequency === row.frequency &&
          previous.type === row.type,
      )?.testKey || newKey(),
  }));
}

type RequirementLog = {
  type: string;
  requirementKey?: string | null;
  result: string;
  testCode?: string | null;
};

export const AFTER_USE_TEST_CODE = "U";

export function isAfterUseLog(log: { testCode?: string | null }): boolean {
  return log.testCode === AFTER_USE_TEST_CODE;
}

export function matchesRequirement(
  requirement: StoredRequirement,
  log: RequirementLog,
): boolean {
  // After-use checks are recorded separately and never satisfy recurring windows.
  if (isAfterUseLog(log)) return false;
  // Named tests never inherit evidence from other tests, including acceptance.
  if (requirement.testKey)
    return (
      log.requirementKey === requirement.testKey &&
      log.type === requirement.type
    );
  // Named checks do not implicitly satisfy generic requirements either.
  if (log.requirementKey) return false;
  return requirement.type === "VISUAL"
    ? ["VISUAL", "FUNCTIONAL", "ACCEPTANCE"].includes(log.type)
    : requirement.type === "FUNCTIONAL" &&
        ["FUNCTIONAL", "ACCEPTANCE"].includes(log.type);
}

export function satisfiesRequirement(
  requirement: StoredRequirement,
  log: RequirementLog,
): boolean {
  return log.result === "PASS" && matchesRequirement(requirement, log);
}
