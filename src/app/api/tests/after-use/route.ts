import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  AFTER_USE_TEST_CODE,
  afterUseNotes,
  afterUseSchema,
  afterUseType,
  eligibleAfterUseItem,
} from "@/lib/after-use";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = afterUseSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return NextResponse.json(
      {
        error:
          "Select at least one active item and record PASS or FAIL for each.",
      },
      { status: 400 },
    );

  const { items, submissionId, ownerId, timestamp, incidentRef } = parsed.data;
  const userId = session.user.id;
  if (ownerId !== userId)
    return NextResponse.json(
      { error: "Sign in as the original tester before syncing." },
      { status: 403 },
    );

  const now = new Date();
  const recordedAt = new Date(timestamp);
  if (recordedAt.getTime() > now.getTime() + 60_000) {
    return NextResponse.json(
      { error: "The recorded time is in the future. Refresh and try again." },
      { status: 409 },
    );
  }

  const receiptId = "after-use:" + submissionId;
  const metadata = JSON.stringify({
    fingerprint: createHash("sha256")
      .update(JSON.stringify(parsed.data))
      .digest("hex"),
  });

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const previous = await tx.auditEvent.findUnique({
        where: { id: receiptId },
      });
      if (previous) {
        if (previous.actorId === userId && previous.metadata === metadata) {
          return {
            count: items.length,
            failed: items.filter((item) => item.result === "FAIL").length,
          };
        }
        throw new Error("SUBMISSION_ALREADY_USED");
      }

      const records = await tx.equipment.findMany({
        where: { id: { in: items.map((item) => item.equipmentId) } },
      });
      const byId = new Map(records.map((record) => [record.id, record]));
      const logs = [];
      const failedIds: string[] = [];

      for (const item of items) {
        const equipment = byId.get(item.equipmentId);
        if (!equipment || !eligibleAfterUseItem(equipment)) return null;
        const hoursUsed = equipment.trackHours
          ? item.hoursUsed || undefined
          : undefined;
        logs.push({
          equipmentId: item.equipmentId,
          userId,
          timestamp: recordedAt,
          type: afterUseType,
          result: item.result,
          testCode: AFTER_USE_TEST_CODE,
          hoursUsed,
          notes: afterUseNotes(incidentRef, item.notes),
        });
        if (item.result === "FAIL") {
          const laterAcceptance = await tx.testLog.findFirst({
            where: {
              equipmentId: item.equipmentId,
              type: "ACCEPTANCE",
              result: "PASS",
              timestamp: { gt: recordedAt },
            },
            select: { id: true },
          });
          if (!laterAcceptance) failedIds.push(item.equipmentId);
        }
      }

      const { count } = await tx.testLog.createMany({ data: logs });
      if (failedIds.length) {
        await tx.equipment.updateMany({
          where: { id: { in: failedIds } },
          data: { status: "OFF_RUN" },
        });
      }
      await tx.auditEvent.create({
        data: {
          id: receiptId,
          actorId: userId,
          action: "AFTER_USE_BATCH",
          targetId: submissionId,
          metadata,
        },
      });
      return { count, failed: failedIds.length };
    });

    if (outcome === null) {
      return NextResponse.json(
        {
          error:
            "One or more selected items are missing or retired. Nothing was recorded. Refresh and review the selection.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json(outcome, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "SUBMISSION_ALREADY_USED") {
      return NextResponse.json(
        { error: "Submission ID has already been used" },
        { status: 409 },
      );
    }
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      const previous = await prisma.auditEvent.findUnique({
        where: { id: receiptId },
      });
      if (previous?.actorId === userId && previous.metadata === metadata) {
        return NextResponse.json(
          {
            count: items.length,
            failed: items.filter((item) => item.result === "FAIL").length,
          },
          { status: 201 },
        );
      }
      return NextResponse.json(
        { error: "Submission ID has already been used" },
        { status: 409 },
      );
    }
    console.error("After-use checks could not be recorded:", error);
    return NextResponse.json(
      {
        error:
          "Could not record the after-use checks. Refresh the dashboard before trying again.",
      },
      { status: 500 },
    );
  }
}
