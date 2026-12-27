import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { z } from "zod";
import { namedTestKeySchema } from "@/lib/equipment-import";

const LogSchema = z.object({
  equipmentId: z.string(),
  submissionId: z.string().uuid().optional(),
  ownerId: z.string().min(1).max(128).optional(),
  type: z.string().min(1),
  testCode: z.string().optional(),
  requirementKey: namedTestKeySchema.optional(),
  result: z.enum(["PASS", "FAIL"]),
  hoursUsed: z.string().optional(),
  notes: z.string().optional(),
  timestamp: z.string().datetime({ offset: true }).optional(),
});

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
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

    const {
      equipmentId,
      type,
      testCode,
      result,
      hoursUsed,
      notes,
      timestamp,
      requirementKey,
      submissionId,
      ownerId,
    } = validated.data;

    if (ownerId && ownerId !== session.user.id) {
      return NextResponse.json(
        { error: "Sign in as the original tester before syncing." },
        { status: 403 },
      );
    }
    const logId = submissionId ? "submission:" + submissionId : undefined;
    const result_log = await prisma.$transaction(async (tx) => {
      if (logId) {
        const existing = await tx.testLog.findUnique({ where: { id: logId } });
        if (existing) {
          if (
            existing.userId !== session.user.id ||
            existing.equipmentId !== equipmentId ||
            existing.type !== type ||
            existing.result !== result ||
            existing.requirementKey !== (requirementKey ?? null) ||
            existing.testCode !==
              (requirementKey ? "NAMED" : (testCode ?? null)) ||
            existing.hoursUsed !== (hoursUsed ?? null) ||
            existing.notes !== (notes ?? null) ||
            (timestamp &&
              existing.timestamp.getTime() !== Date.parse(timestamp))
          ) {
            throw new Error("SUBMISSION_ALREADY_USED");
          }
          return existing;
        }
      }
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

      const named = requirementKey
        ? await tx.testRequirement.findFirst({
            where: {
              equipmentId,
              testKey: requirementKey,
              name: { not: null },
            },
          })
        : null;
      if (
        requirementKey &&
        (!named ||
          named.type !== type ||
          !["VISUAL", "FUNCTIONAL"].includes(named.type))
      ) {
        throw new Error("NAMED_REQUIREMENT_CHANGED");
      }
      if (!requirementKey && testCode === "NAMED")
        throw new Error("NAMED_REQUIREMENT_CHANGED");
      if (testCode === "U" && (requirementKey || type !== "FUNCTIONAL")) {
        throw new Error("AFTER_USE_INVALID");
      }

      // 2. Create the log entry
      const log = await tx.testLog.create({
        data: {
          id: logId,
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
    if (error instanceof Error && error.message === "SUBMISSION_ALREADY_USED") {
      return NextResponse.json(
        { error: "Submission ID has already been used" },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === "EQUIPMENT_NOT_FOUND") {
      return NextResponse.json(
        { error: "Equipment not found" },
        { status: 404 },
      );
    }
    if (error instanceof Error && error.message === "EQUIPMENT_RETIRED") {
      return NextResponse.json(
        { error: "Equipment has been retired" },
        { status: 409 },
      );
    }
    if (
      error instanceof Error &&
      error.message === "NAMED_REQUIREMENT_CHANGED"
    ) {
      return NextResponse.json(
        {
          error:
            "Named test has changed or is not assigned to this equipment. Refresh and record the correct test.",
        },
        { status: 409 },
      );
    }
    if (error instanceof Error && error.message === "AFTER_USE_INVALID") {
      return NextResponse.json(
        {
          error:
            "After-use checks must be recorded as functional tests without a named requirement.",
        },
        { status: 400 },
      );
    }
    console.error("Failed to log test:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
