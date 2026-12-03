"use server";

import { prisma } from "@/lib/prisma";
import { ensureAdmin } from "@/lib/authorization";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { importRequirements, parseEquipmentCSV } from "@/lib/equipment-import";

export async function bulkUploadEquipment(formData: FormData) {
  await ensureAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) throw new Error("No file uploaded");
  const rows = parseEquipmentCSV(await file.text());
  const preview = formData.get("mode") === "preview";

  const process = async (db: Prisma.TransactionClient) => {
    const items = [];
    const matched = new Set<string>();
    for (const row of rows) {
      const byExternal = await db.equipment.findUnique({ where: { externalId: row.Equipment_ID } });
      const bySfrs = await db.equipment.findUnique({ where: { sfrsId: row.SFRS_ID || row.Equipment_ID } });
      if (byExternal && bySfrs && byExternal.id !== bySfrs.id) {
        throw new Error(`Conflicting IDs for ${row.Equipment_ID}`);
      }
      // Old imports stored Equipment_ID in sfrsId. Require an explicit SFRS_ID
      // rather than treating a new local ID as an official identifier.
      if (!byExternal && bySfrs && !row.SFRS_ID) {
        throw new Error(`Legacy SFRS ID conflict for ${row.Equipment_ID}; supply SFRS_ID explicitly to update that item.`);
      }
      const existing = byExternal || (row.SFRS_ID ? bySfrs : null);
      if (existing && (existing.removedAt || matched.has(existing.id))) {
        throw new Error(`Retired or repeated equipment: ${row.Equipment_ID}`);
      }
      if (existing) matched.add(existing.id);
      const isGroup = row.Is_Group ?? existing?.isGroup ?? false;
      const sfrsId = row.SFRS_ID || existing?.sfrsId || null;
      if (isGroup && sfrsId) throw new Error(`Group cannot have an SFRS ID: ${row.Equipment_ID}`);
      const requirements = importRequirements(row);
      items.push({ id: row.Equipment_ID, name: row.Name, location: row.Location ?? existing?.location ?? null, action: existing ? "Update" : "Create", isGroup, provisional: row.Requirements_Provisional ?? existing?.requirementsProvisional ?? false, requirements: requirements.map((r) => r.frequency + ": " + r.type).join(", ") });
      if (preview) continue;

      const data = {
        name: row.Name,
        location: row.Location === undefined ? existing?.location : row.Location || null,
        sfrsId,
        mfrId: row.Manufacturer_ID === undefined ? existing?.mfrId : row.Manufacturer_ID || null,
        isGroup,
        requirementsProvisional: row.Requirements_Provisional ?? existing?.requirementsProvisional ?? false,
      };
      if (existing) {
        // Only frequencies included in the CSV are replaced.
        const frequencies = (["Weekly", "Monthly", "Quarterly", "Annual"] as const)
          .filter((f) => row[`${f}_Test_Type`] !== undefined)
          .map((f) => f.toUpperCase());
        await db.equipment.update({
          where: { id: existing.id },
          data: { ...data, requirements: { deleteMany: { frequency: { in: frequencies } }, create: requirements } },
        });
      } else {
        await db.equipment.create({
          data: { ...data, externalId: row.Equipment_ID, requirements: { create: requirements } },
        });
      }
    }
    return { success: preview ? 0 : items.length, errors: [] as string[], preview: items };
  };
  const result = await prisma.$transaction(process, { timeout: 30000 });
  if (!preview) {
    revalidatePath("/admin/equipment");
    revalidatePath("/dashboard");
  }
  return result;
}
