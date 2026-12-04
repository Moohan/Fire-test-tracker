"use server";

import { prisma } from "@/lib/prisma";
import { ensureAdmin } from "@/lib/authorization";
import { revalidatePath } from "next/cache";
import { writeFile, mkdir, unlink } from "fs/promises";
import path from "path";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { procedureExtension } from "@/lib/procedure-file";
import { namedRequirementsSchema, namedRequirementData } from "@/lib/named-tests";

const EquipmentSchema = z.object({
  name: z.string().min(1, "Name is required"),
  location: z.string().trim().nullable().optional(),
  isGroup: z.boolean().default(false),
  requirementsProvisional: z.boolean().default(false),
  status: z.enum(["ON_RUN", "OFF_RUN"]),
  sfrsId: z.string().optional().nullable(),
  mfrId: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
  statutoryExamination: z.boolean().default(false),
  removedAt: z.string().optional().nullable(),
  trackHours: z.boolean().default(false),
});

const RequirementSchema = z.object({
  frequency: z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"]),
  type: z.enum(["VISUAL", "FUNCTIONAL"]),
});

function getNormalizedProcedurePath(procedurePath: string): string {
  const normalized = procedurePath.startsWith("/")
    ? procedurePath.slice(1)
    : procedurePath;
  return normalized;
}

export async function saveEquipment(formData: FormData, id?: string) {
  await ensureAdmin();

  const validatedFields = EquipmentSchema.safeParse({
    name: formData.get("name"),
    location: (formData.get("location") as string) || null,
    status: formData.get("status") || "ON_RUN",
    sfrsId: (formData.get("sfrsId") as string) || null,
    mfrId: (formData.get("mfrId") as string) || null,
    expiryDate: (formData.get("expiryDate") as string) || null,
    statutoryExamination: formData.get("statutoryExamination") === "true",
    removedAt: (formData.get("removedAt") as string) || null,
    trackHours: formData.get("trackHours") === "true",
    isGroup: formData.get("isGroup") === "true",
    requirementsProvisional: formData.get("requirementsProvisional") === "true",
  });

  if (!validatedFields.success) {
    throw new Error(validatedFields.error.issues[0].message);
  }

  const {
    name,
    location,
    status,
    sfrsId,
    mfrId,
    expiryDate,
    statutoryExamination,
    removedAt,
    trackHours,
    isGroup,
    requirementsProvisional,
  } = validatedFields.data;
  if (isGroup && sfrsId) throw new Error("An equipment group cannot have an individual SFRS ID.");
  const procedureFile = formData.get("procedureFile") as File;

  let procedurePath: string | null = null;
  let previousProcedurePath: string | null = null;

  const frequencies = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;
  const requirementsData = frequencies
    .map((f) => {
      const type = formData.get(`req_${f}`) as string;
      if (!type || type === "NONE") return null;

      const validatedReq = RequirementSchema.safeParse({ frequency: f, type });
      if (!validatedReq.success) {
        throw new Error(
          `Invalid requirement for ${f}: ${validatedReq.error.issues[0].message}`,
        );
      }
      return validatedReq.data;
    })
    .filter(
      (
        r,
      ): r is {
        frequency: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "ANNUAL";
        type: "VISUAL" | "FUNCTIONAL";
      } => r !== null,
    );

  const rawNamed = formData.get("namedRequirements");
  const named = rawNamed === null ? null : namedRequirementsSchema.parse(JSON.parse(String(rawNamed)));

  if (procedureFile && procedureFile.size > 0) {
    const bytes = Buffer.from(await procedureFile.arrayBuffer());
    const extension = procedureExtension(bytes);
    const uploadDir = path.join(process.cwd(), "public", "procedures");
    await mkdir(uploadDir, { recursive: true });
    const filename = `${randomUUID()}${extension}`;
    await writeFile(path.join(uploadDir, filename), bytes);
    procedurePath = `/procedures/${filename}`;
  }

  const commonData = {
    name,
    location,
    status,
    procedurePath,
    sfrsId,
    mfrId,
    expiryDate: expiryDate ? new Date(expiryDate) : null,
    statutoryExamination,
    removedAt: removedAt ? new Date(removedAt) : null,
    trackHours,
    isGroup,
    requirementsProvisional,
  };

  try {
    if (id) {
      const updateData: Prisma.EquipmentUpdateInput = {
        ...commonData,
        requirements: {
          deleteMany: { testKey: null },
          create: requirementsData,
        },
      };
      await prisma.$transaction(async (tx) => {
        const existing = await tx.equipment.findUniqueOrThrow({
          where: { id },
          select: { removedAt: true, procedurePath: true, requirements: true, _count: { select: { individualAssets: true } } },
        });
        const snapshot = formData.get("requirementSnapshot");
        if (named !== null && snapshot !== JSON.stringify(existing.requirements.map((r) => r.id).sort())) {
          throw new Error("Testing requirements changed since this form was opened. Reload before saving.");
        }
        if (existing._count.individualAssets) {
          if (!isGroup || !removedAt) {
            throw new Error("A split group must remain a retired group.");
          }
          // Preserve the exact timestamp when the calendar date is unchanged.
          if (existing.removedAt?.toISOString().slice(0, 10) === removedAt) {
            updateData.removedAt = existing.removedAt;
          }
        }
        if (named !== null) {
          // Remove old rows before recreating unchanged identities, within the same transaction.
          await tx.testRequirement.deleteMany({ where: { equipmentId: id } });
          updateData.requirements = {
            create: [...requirementsData, ...namedRequirementData(named, existing.requirements, randomUUID)],
          };
        }
        previousProcedurePath = existing.procedurePath;
        updateData.procedurePath = procedurePath ?? existing.procedurePath;
        await tx.equipment.update({ where: { id }, data: updateData });
      });
    } else {
      const createData: Prisma.EquipmentCreateInput = {
        ...commonData,
        externalId: randomUUID(),
        requirements: {
          create: [...requirementsData, ...namedRequirementData(named ?? [], [], randomUUID)],
        },
      };
      await prisma.equipment.create({
        data: createData,
      });
    }
  } catch (error: unknown) {
    if (procedurePath) {
      await unlink(path.join(process.cwd(), "public", getNormalizedProcedurePath(procedurePath))).catch(console.warn);
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const target = (error.meta?.target as string[]) || [];
      if (target.includes("sfrsId")) {
        throw new Error("SFRS ID already exists.");
      }
      throw new Error("A unique constraint violation occurred.");
    }
    throw error;
  }

  if (procedurePath && previousProcedurePath) {
    await unlink(path.join(process.cwd(), "public", getNormalizedProcedurePath(previousProcedurePath))).catch(console.warn);
  }
  revalidatePath("/admin/equipment");
  return { success: true };
}

export async function deleteEquipment(id: string) {
  await ensureAdmin();

  const equipment = await prisma.$transaction(async (tx) => {
    const item = await tx.equipment.findUniqueOrThrow({
      where: { id },
      select: { procedurePath: true, sourceGroupId: true, _count: { select: { individualAssets: true } } },
    });
    if (item._count.individualAssets || item.sourceGroupId) {
      throw new Error("Split groups and their replacement assets must be retired rather than deleted.");
    }
    await tx.equipment.delete({ where: { id } });
    return item;
  });

  if (equipment?.procedurePath) {
    try {
      const normalizedPath = getNormalizedProcedurePath(
        equipment.procedurePath,
      );
      await unlink(path.join(process.cwd(), "public", normalizedPath));
    } catch (e) {
      console.warn("Failed to delete procedure file:", e);
    }
  }


  revalidatePath("/admin/equipment");
  return { success: true };
}


// A split represents replacement of the entire group. Do not transfer test logs.
export async function splitEquipmentGroup(id: string, input: string) {
  await ensureAdmin();
  const ids = input.split(/[,\n]/).map((value) => value.trim()).filter(Boolean);
  if (ids.length < 1 || new Set(ids).size !== ids.length) {
    throw new Error("Enter distinct SFRS IDs for every asset replacing the group.");
  }

  await prisma.$transaction(async (tx) => {
    const group = await tx.equipment.findUnique({
      where: { id },
      include: { requirements: true },
    });
    if (!group?.isGroup || group.removedAt || group.status !== "ON_RUN") {
      throw new Error("Only active, on-the-run groups can be split.");
    }
    const existing = await tx.equipment.findMany({
      where: { sfrsId: { in: ids } },
      select: { sfrsId: true },
    });
    if (existing.length) throw new Error("SFRS IDs already exist: " + existing.map((item) => item.sfrsId).join(", "));

    for (const sfrsId of ids) {
      await tx.equipment.create({
        data: {
          externalId: randomUUID(),
          name: group.name,
          location: group.location,
          sfrsId,
          sourceGroupId: group.id,
          requirementsProvisional: group.requirementsProvisional,
          trackHours: group.trackHours,
          statutoryExamination: group.statutoryExamination,
          requirements: {
            create: group.requirements.map(({ frequency, type, name, instructions, testKey }) => ({ frequency, type, name, instructions, testKey: testKey ? randomUUID() : null })),
          },
        },
      });
    }
    await tx.equipment.update({ where: { id }, data: { removedAt: new Date() } });
  });
  revalidatePath("/admin/equipment");
  revalidatePath("/dashboard");
  return { success: true };
}
