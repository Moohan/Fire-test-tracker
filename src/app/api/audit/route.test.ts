import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "./route";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: vi.fn() },
}));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

describe("DELETE /api/audit", () => {
  const log = {
    id: "log-1",
    equipmentId: "equipment-1",
    type: "FUNCTIONAL",
    requirementKey: null,
    testName: null,
    result: "PASS",
    timestamp: new Date("2026-12-28T10:30:00.000Z"),
    equipment: { status: "ON_RUN" },
  };

  const tx = {
    testLog: {
      findUnique: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    auditEvent: { create: vi.fn() },
    equipment: { update: vi.fn() },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "admin-1", role: "ADMIN" },
      expires: "2027-01-01T00:00:00.000Z",
    });
    tx.testLog.findUnique.mockResolvedValue(log);
    tx.testLog.delete.mockResolvedValue(log);
    tx.testLog.count.mockResolvedValue(0);
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) =>
      callback(tx as never),
    );
  });

  it.each(["ADMIN", "WC", "CC"])("allows %s to delete with a reason", async (role) => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "actor-1", role },
      expires: "2027-01-01T00:00:00.000Z",
    });
    const response = await DELETE(
      new Request("http://localhost/api/audit?id=log-1", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Duplicate entry recorded in error" }),
      }),
    );

    expect(response.status).toBe(200);
    expect(tx.testLog.delete).toHaveBeenCalledWith({ where: { id: "log-1" } });
    const auditCall = tx.auditEvent.create.mock.calls[0][0];
    expect(auditCall.data.actorId).toBe("actor-1");
    expect(JSON.parse(auditCall.data.metadata)).toMatchObject({
      equipmentId: "equipment-1",
      result: "PASS",
      reason: "Duplicate entry recorded in error",
    });
  });

  it("rejects standard users", async () => {
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "user-1", role: "FF" },
      expires: "2027-01-01T00:00:00.000Z",
    });
    const response = await DELETE(
      new Request("http://localhost/api/audit?id=log-1", {
        method: "DELETE",
        body: JSON.stringify({ reason: "Duplicate entry recorded in error" }),
      }),
    );
    expect(response.status).toBe(401);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "wrong"])("requires a meaningful reason (%s)", async (reason) => {
    const response = await DELETE(
      new Request("http://localhost/api/audit?id=log-1", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      }),
    );
    expect(response.status).toBe(400);
    expect(tx.testLog.delete).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
});
