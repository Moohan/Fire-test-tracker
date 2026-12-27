import { matchesRequirement } from "@/lib/named-tests";
import { z } from "zod";

export const maxBulkWeeklyItems = 30;
export const bulkWeeklySchema = z
  .object({
    confirmed: z.literal(true),
    submissionId: z.string().uuid(),
    ownerId: z.string().min(1).max(128),
    timestamp: z.string().datetime({ offset: true }),
    windowId: z.string().regex(/^\d{4}-W\d{2}$/),
    items: z
      .array(
        z.object({
          equipmentId: z.string().min(1).max(128),
          requirementId: z.string().min(1).max(128),
        }),
      )
      .min(1)
      .max(maxBulkWeeklyItems),
  })
  .refine(
    ({ items }) =>
      new Set(items.map((item) => item.equipmentId)).size === items.length,
    { message: "Choose one requirement per equipment record." },
  );

type Requirement = {
  id: string;
  frequency: string;
  type: string;
  name: string | null;
  testKey: string | null;
};
type Equipment = {
  status: string;
  removedAt: Date | null;
  expiryDate: Date | null;
  requirementsProvisional: boolean;
  trackHours: boolean;
  requirements: Requirement[];
  testLogs: {
    type: string;
    requirementKey: string | null;
    result: string;
    testCode?: string | null;
  }[];
};

export function eligibleWeeklyRequirement(
  item: Equipment | undefined,
  requirementId: string,
  now: Date,
) {
  if (
    !item ||
    item.status !== "ON_RUN" ||
    item.removedAt ||
    (item.expiryDate && item.expiryDate < now) ||
    item.requirementsProvisional ||
    item.trackHours
  )
    return undefined;
  const requirement = item.requirements.find(
    (candidate) => candidate.id === requirementId,
  );
  if (
    !requirement ||
    requirement.frequency !== "WEEKLY" ||
    !["VISUAL", "FUNCTIONAL"].includes(requirement.type) ||
    Boolean(requirement.name) !== Boolean(requirement.testKey)
  )
    return undefined;
  if (item.testLogs.some((log) => matchesRequirement(requirement, log)))
    return undefined;
  return requirement;
}
