import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { z } from "zod";

const LogSchema = z.object({
  equipmentId: z.string(),
  type: z.string().min(1),
  testCode: z.string().optional(),
  requirementKey: z.string().uuid().optional(),
  result: z.enum(["PASS", "FAIL"]),
  hoursUsed: z.string().optional(),
  notes: z.string().optional(),
  timestamp: z.string().datetime({ offset: true }).optional(),
});

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const validated = LogSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: "Invalid request body", details: validated.error.format() },
        { status: 400 },
      );
    }

    const { equipmentId, type, testCode, result, hoursUsed, notes, timestamp, requirementKey } =
      validated.data;

    const result_log = await prisma.$transaction(async (tx) => {
      // 1. Fetch equipment status inside the transaction to prevent race conditions
      const equipment = await tx.equipment.findUnique({
        where: { id: equipmentId },
      });

      if (!equipment) {
        throw new Error("EQUIPMENT_NOT_FOUND");
      }

      // A client timestamp cannot prove that an offline test predates retirement.
      if (equipment.removedAt) {
        throw new Error("EQUIPMENT_RETIRED");
      }

      const named = requirementKey ? await tx.testRequirement.findFirst({
        where: { equipmentId, testKey: requirementKey, name: { not: null } },
      }) : null;
      if (requirementKey && (!named || named.type !== type || !["VISUAL", "FUNCTIONAL"].includes(named.type))) {
        throw new Error("NAMED_REQUIREMENT_CHANGED");
      }
      if (!requirementKey && testCode === "NAMED") throw new Error("NAMED_REQUIREMENT_CHANGED");

      // 2. Create the log entry
      const log = await tx.testLog.create({
        data: {
          equipmentId,
          userId: session.user.id,
          type,
          testCode: named ? "NAMED" : testCode,
          requirementKey: named?.testKey,
          testName: named?.name,
          result,
          hoursUsed,
          notes,
          timestamp: timestamp ? new Date(timestamp) : undefined,
        },
      });

      // 3. Update the equipment status (OTR Workflow)
      let newStatus: "ON_RUN" | "OFF_RUN" | undefined;

      if (result === "FAIL") {
        newStatus = "OFF_RUN";
      } else if (result === "PASS" && type === "ACCEPTANCE") {
        newStatus = "ON_RUN";
      }

      if (newStatus && newStatus !== equipment.status) {
        await tx.equipment.update({
          where: { id: equipmentId },
          data: { status: newStatus },
        });
      }

      return log;
    });

    return NextResponse.json(result_log, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "EQUIPMENT_NOT_FOUND") {
      return NextResponse.json(
        { error: "Equipment not found" },
        { status: 404 },
      );
    }
    if (error instanceof Error && error.message === "EQUIPMENT_RETIRED") {
      return NextResponse.json({ error: "Equipment has been retired" }, { status: 409 });
    }
    if (error instanceof Error && error.message === "NAMED_REQUIREMENT_CHANGED") {
      return NextResponse.json({ error: "Named test has changed or is not assigned to this equipment. Refresh and record the correct test." }, { status: 409 });
    }
    console.error("Failed to log test:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
