import { z } from "zod";
import { AFTER_USE_TEST_CODE } from "@/lib/named-tests";

export const maxAfterUseItems = 30;
export const afterUseType = "FUNCTIONAL";
export { AFTER_USE_TEST_CODE };

export const afterUseSchema = z
  .object({
    submissionId: z.string().uuid(),
    ownerId: z.string().min(1).max(128),
    timestamp: z.string().datetime({ offset: true }),
    incidentRef: z.string().trim().max(200).optional(),
    items: z
      .array(
        z.object({
          equipmentId: z.string().min(1).max(128),
          result: z.enum(["PASS", "FAIL"]),
          hoursUsed: z.string().trim().max(120).optional(),
          notes: z.string().trim().max(2000).optional(),
        }),
      )
      .min(1)
      .max(maxAfterUseItems),
  })
  .refine(
    ({ items }) =>
      new Set(items.map((item) => item.equipmentId)).size === items.length,
    { message: "Choose each equipment record only once." },
  );

export type AfterUseSubmission = z.infer<typeof afterUseSchema>;

export function afterUseNotes(
  incidentRef?: string,
  notes?: string,
): string | undefined {
  const parts = [incidentRef?.trim(), notes?.trim()].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length ? parts.join(" — ") : undefined;
}

export function eligibleAfterUseItem(
  item: { removedAt: Date | null } | undefined,
): boolean {
  return Boolean(item && !item.removedAt);
}

export function isDeterministicAfterUseRejection(status: number): boolean {
  return [400, 403, 404, 409].includes(status);
}
