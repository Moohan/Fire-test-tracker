import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { PRIVILEGED_ROLES } from "@/lib/roles";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || !(PRIVILEGED_ROLES as readonly string[]).includes(session.user.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [equipment, users] = await Promise.all([
    prisma.equipment.findMany({
      select: { id: true,  name: true },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      select: { id: true, username: true },
      orderBy: { username: "asc" },
    }),
  ]);

  return NextResponse.json({ equipment, users });
}
