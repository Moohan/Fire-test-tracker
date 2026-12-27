import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTestingWindow } from "@/lib/testing-windows";
import { bulkWeeklySchema, eligibleWeeklyRequirement } from "@/lib/bulk-weekly";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bulkWeeklySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: "Select and confirm a valid weekly batch." },
      { status: 400 },
    );

  const { items, windowId, submissionId, ownerId, timestamp } = parsed.data;
  const userId = session.user.id;
  if (ownerId !== userId)
    return NextResponse.json(
      { error: "Sign in as the original tester before syncing." },
      { status: 403 },
    );
  const now = new Date();
  const recordedAt = new Date(timestamp);
  const window = getTestingWindow("WEEKLY", recordedAt);
  if (windowId !== window.id || recordedAt.getTime() > now.getTime() + 60_000) {
    return NextResponse.json(
      {
        error:
          "The testing week has changed. Refresh and review your selections.",
      },
      { status: 409 },
    );
  }

  // Deterministic receipt lives in the same transaction as the individual audit records.
  const receiptId = "weekly-bulk:" + submissionId;
  const metadata = JSON.stringify({
    fingerprint: createHash("sha256")
      .update(JSON.stringify(parsed.data))
      .digest("hex"),
  });

  try {
    const count = await prisma.$transaction(async (tx) => {
      const previous = await tx.auditEvent.findUnique({
        where: { id: receiptId },
      });
      if (previous)
        return previous.actorId === userId && previous.metadata === metadata
          ? items.length
          : null;
      const records = await tx.equipment.findMany({
        where: { id: { in: items.map((item) => item.equipmentId) } },
        include: {
          requirements: true,
          testLogs: {
            where: { timestamp: { gte: window.start, lte: window.end } },
            select: {
              type: true,
              requirementKey: true,
              result: true,
              testCode: true,
            },
          },
        },
      });
      const byId = new Map(records.map((record) => [record.id, record]));
      const logs = [];
      for (const item of items) {
        const requirement = eligibleWeeklyRequirement(
          byId.get(item.equipmentId),
          item.requirementId,
          now,
        );
        if (!requirement) return null;
        logs.push({
          equipmentId: item.equipmentId,
          userId,
          timestamp: recordedAt,
          type: requirement.type,
          result: "PASS",
          testCode: requirement.testKey ? "NAMED" : "W",
          requirementKey: requirement.testKey,
          testName: requirement.name,
        });
      }
      const { count } = await tx.testLog.createMany({ data: logs });
      await tx.auditEvent.create({
        data: {
          id: receiptId,
          actorId: userId,
          action: "WEEKLY_BULK_SIGN_OFF",
          targetId: submissionId,
          metadata,
        },
      });
      return count;
    });
    if (count === null) {
      return NextResponse.json(
        {
          error:
            "One or more selected checks changed or need individual logging. Nothing was recorded. Refresh and review the selection.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ count }, { status: 201 });
  } catch (error) {
    console.error("Bulk weekly sign-off could not be confirmed:", error);
    return NextResponse.json(
      {
        error:
          "Could not confirm the batch. Refresh the dashboard before trying again.",
      },
      { status: 500 },
    );
  }
}
