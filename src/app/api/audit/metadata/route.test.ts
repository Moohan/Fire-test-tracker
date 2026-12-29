import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    equipment: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

describe("GET /api/audit/metadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", role: "ADMIN" },
      expires: "2027-01-01T00:00:00.000Z",
    });
    vi.mocked(prisma.equipment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.user.findMany).mockResolvedValue([]);
  });

  it.each(["ADMIN", "WC", "CC"])("allows %s to read audit metadata", async (role) => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "privileged-1", role },
      expires: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(prisma.equipment.findMany).toHaveBeenCalled();
    expect(prisma.user.findMany).toHaveBeenCalled();
  });

  it("rejects standard users before reading metadata", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "user-1", role: "FF" },
      expires: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(prisma.equipment.findMany).not.toHaveBeenCalled();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });
});
