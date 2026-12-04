"use server";

import { prisma } from "@/lib/prisma";
import { ensureAdmin } from "@/lib/authorization";
import { revalidatePath } from "next/cache";
import { createHash } from "crypto";
import { MAX_IMPORT_BYTES, ImportValidationError, importRequirements, matchImportEquipment, parseEquipmentCSV, suppliedRequirements } from "@/lib/equipment-import";

export async function bulkUploadEquipment(formData: FormData) {
  await ensureAdmin();
  const file = formData.get("file");
  const preview = formData.get("mode") === "preview";
  try {
    if (!(file instanceof File) || !file.size) throw new ImportValidationError("No file uploaded");
    if (file.size > MAX_IMPORT_BYTES) throw new ImportValidationError("CSV files must be 256 KiB or smaller.");
    const csv = await file.text();
    const rows = parseEquipmentCSV(csv);

    const result = await prisma.$transaction(async (db) => {
      const localIds = rows.map((row) => row.Equipment_ID);
      const officialIds = rows.flatMap((row) => row.SFRS_ID ? [row.SFRS_ID] : []);
      const inventory = await db.equipment.findMany({
        where: { OR: [{ externalId: { in: localIds } }, { sfrsId: { in: [...localIds, ...officialIds] } }] },
        include: { requirements: { orderBy: { id: "asc" } }, _count: { select: { individualAssets: true } } },
        orderBy: { id: "asc" },
      });
      const matched = new Set<string>();
      const plan = rows.map((row) => {
        const existing = matchImportEquipment(row, inventory);
        if (existing && matched.has(existing.id)) {
          throw new ImportValidationError(`Repeated equipment: ${row.Equipment_ID}`);
        }
        if (existing) matched.add(existing.id);
        const data = {
          externalId: row.Equipment_ID,
          name: row.Name,
          location: row.Location === undefined ? existing?.location ?? null : row.Location || null,
          sfrsId: row.SFRS_ID || existing?.sfrsId || null,
          mfrId: row.Manufacturer_ID === undefined ? existing?.mfrId ?? null : row.Manufacturer_ID || null,
          isGroup: row.Is_Group ?? existing?.isGroup ?? false,
          requirementsProvisional: row.Requirements_Provisional ?? existing?.requirementsProvisional ?? false,
        };
        return { existing, data, requirements: importRequirements(row), supplied: suppliedRequirements(row) };
      });
      // Resolve every row against the same snapshot before making any writes.
      const resultingOfficialIds = plan.flatMap(({ data }) => data.sfrsId ? [data.sfrsId] : []);
      if (new Set(resultingOfficialIds).size !== resultingOfficialIds.length) {
        throw new ImportValidationError("Multiple rows resolve to the same SFRS ID.");
      }
      const token = createHash("sha256").update(JSON.stringify({ csv, inventory })).digest("hex");
      const items = plan.map(({ existing, data, supplied }) => ({
        id: data.externalId,
        name: data.name,
        location: data.location,
        action: existing ? "Update" : "Create",
        previousName: existing?.name ?? null,
        previousLocalId: existing?.externalId ?? null,
        previousSfrsId: existing?.sfrsId ?? null,
        sfrsId: data.sfrsId,
        previousMfrId: existing?.mfrId ?? null,
        mfrId: data.mfrId,
        isGroup: data.isGroup,
        provisional: data.requirementsProvisional,
        requirements: supplied.map(({ frequency, type }) => frequency + ": " + (type === "NONE" ? "Clear / none" : type)).join(", "),
      }));
      if (!preview) {
        if (formData.get("mode") !== "import" || formData.get("previewToken") !== token) {
          throw new ImportValidationError("The file or equipment has changed. Preview the import again.");
        }
        for (const { existing, data, requirements, supplied } of plan) {
          if (existing) {
            await db.equipment.update({
              where: { id: existing.id },
              data: { ...data, requirements: { deleteMany: { testKey: null, frequency: { in: supplied.map((r) => r.frequency) } }, create: requirements } },
            });
          } else {
            await db.equipment.create({ data: { ...data, requirements: { create: requirements } } });
          }
        }
      }
      return { success: preview ? 0 : items.length, error: null, preview: items, token };
    }, { timeout: 30000 });
    let warning: string | null = null;
    if (!preview) {
      try {
        revalidatePath("/admin/equipment");
        revalidatePath("/dashboard");
      } catch (error) {
        console.error("Import committed but refresh failed", error);
        warning = "Import succeeded. Refresh the page to see the updated equipment.";
      }
    }
    return { ...result, warning };
  } catch (error) {
    if (!(error instanceof ImportValidationError)) console.error("Equipment import failed", error);
    return { success: 0, error: error instanceof ImportValidationError ? error.message : "Import failed; no changes were committed. Preview again or contact an administrator.", preview: null, token: null, warning: null };
  }
}
