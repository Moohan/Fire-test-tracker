import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTestingWindow } from "@/lib/testing-windows";
import { bulkWeeklySchema, eligibleWeeklyRequirement } from "@/lib/bulk-weekly";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bulkWeeklySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Select and confirm a valid weekly batch." }, { status: 400 });

  const { items, windowId } = parsed.data;
  const userId = session.user.id;
  const now = new Date();
  const window = getTestingWindow("WEEKLY", now);
  if (windowId !== window.id) {
    return NextResponse.json({ error: "The testing week has changed. Refresh and review your selections." }, { status: 409 });
  }

  try {
    const count = await prisma.$transaction(async (tx) => {
      const records = await tx.equipment.findMany({
        where: { id: { in: items.map((item) => item.equipmentId) } },
        include: {
          requirements: true,
          testLogs: {
            where: { timestamp: { gte: window.start, lte: window.end } },
            select: { type: true, requirementKey: true, result: true },
          },
        },
      });
      const byId = new Map(records.map((record) => [record.id, record]));
      const logs = [];
      for (const item of items) {
        const requirement = eligibleWeeklyRequirement(byId.get(item.equipmentId), item.requirementId, now);
        if (!requirement) return null;
        logs.push({
          equipmentId: item.equipmentId,
          userId,
          timestamp: now,
          type: requirement.type,
          result: "PASS",
          testCode: requirement.testKey ? "NAMED" : null,
          requirementKey: requirement.testKey,
          testName: requirement.name,
        });
      }
      return (await tx.testLog.createMany({ data: logs })).count;
    });
    if (count === null) {
      return NextResponse.json({ error: "One or more selected checks changed or need individual logging. Nothing was recorded. Refresh and review the selection." }, { status: 409 });
    }
    return NextResponse.json({ count }, { status: 201 });
  } catch (error) {
    console.error("Bulk weekly sign-off could not be confirmed:", error);
    return NextResponse.json({ error: "Could not confirm the batch. Refresh the dashboard before trying again." }, { status: 500 });
  }
}
