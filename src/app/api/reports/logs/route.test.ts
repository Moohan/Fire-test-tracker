import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    testLog: { findMany: vi.fn() },
  },
}));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

describe("GET /api/reports/logs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", role: "ADMIN" },
      expires: "2027-01-01T00:00:00.000Z",
    });
    vi.mocked(prisma.testLog.findMany).mockResolvedValue([]);
  });

  it("rejects unauthenticated requests", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    const response = await GET(
      new Request("http://localhost/api/reports/logs?start=2026-01-01&end=2026-01-31"),
    );
    expect(response.status).toBe(401);
    expect(prisma.testLog.findMany).not.toHaveBeenCalled();
  });

  it("requires both date boundaries", async () => {
    const response = await GET(
      new Request("http://localhost/api/reports/logs?start=2026-01-01"),
    );
    expect(response.status).toBe(400);
    expect(prisma.testLog.findMany).not.toHaveBeenCalled();
  });

  it("rejects invalid date boundaries", async () => {
    const response = await GET(
      new Request("http://localhost/api/reports/logs?start=not-a-date&end=2026-01-31"),
    );
    expect(response.status).toBe(400);
    expect(prisma.testLog.findMany).not.toHaveBeenCalled();
  });

  it("applies the selected equipment and includes the entire end date", async () => {
    const rows = [{ id: "log-1" }];
    vi.mocked(prisma.testLog.findMany).mockResolvedValue(rows as never);
    const response = await GET(
      new Request(
        "http://localhost/api/reports/logs?start=2026-01-01&end=2026-01-31&ids=eq-1,eq-2",
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rows);
    expect(prisma.testLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          timestamp: {
            gte: new Date("2026-01-01"),
            lte: new Date("2026-01-31T23:59:59.999Z"),
          },
          equipmentId: { in: ["eq-1", "eq-2"] },
        },
        orderBy: { timestamp: "asc" },
      }),
    );
  });

  it("includes all equipment when no ID filter is supplied", async () => {
    const response = await GET(
      new Request(
        "http://localhost/api/reports/logs?start=2026-01-01&end=2026-01-31",
      ),
    );
    expect(response.status).toBe(200);
    expect(prisma.testLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          timestamp: {
            gte: new Date("2026-01-01"),
            lte: new Date("2026-01-31T23:59:59.999Z"),
          },
          equipmentId: undefined,
        },
      }),
    );
  });

  it.each(["ADMIN", "WC", "CC"])("allows %s to access report records", async (role) => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "privileged-1", role },
      expires: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET(
      new Request(
        "http://localhost/api/reports/logs?start=2026-01-01&end=2026-01-31",
      ),
    );
    expect(response.status).toBe(200);
  });

  it("does not expose reports to standard users", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "user-1", role: "FF" },
      expires: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET(
      new Request(
        "http://localhost/api/reports/logs?start=2026-01-01&end=2026-01-31",
      ),
    );
    expect(response.status).toBe(401);
    expect(prisma.testLog.findMany).not.toHaveBeenCalled();
  });
});
