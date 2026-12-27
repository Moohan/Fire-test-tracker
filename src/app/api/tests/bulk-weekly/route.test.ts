import { describe, it, beforeEach, expect, vi } from "vitest";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { getTestingWindow } from "@/lib/testing-windows";
import { POST } from "./route";

const tx = vi.hoisted(() => ({
  equipment: { findMany: vi.fn() },
  testLog: { createMany: vi.fn() },
  auditEvent: { findUnique: vi.fn(), create: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: vi.fn() } }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const now = new Date();
const payload = {
  ownerId: "tester",
  submissionId: "ce6e590c-a669-4b9d-a942-ca405bb113d2",
  timestamp: now.toISOString(),
  windowId: getTestingWindow("WEEKLY", now).id,
  confirmed: true,
  items: [
    { equipmentId: "one", requirementId: "r1" },
    { equipmentId: "two", requirementId: "r2" },
  ],
};
const request = (body: typeof payload) =>
  new Request("http://localhost/api/tests/bulk-weekly", {
    method: "POST",
    body: JSON.stringify(body),
  });
const equipment = (id: string, requirement: string) => ({
  id,
  status: "ON_RUN",
  removedAt: null,
  expiryDate: null,
  requirementsProvisional: false,
  trackHours: false,
  requirements: [
    {
      id: requirement,
      type: "VISUAL",
      frequency: "WEEKLY",
      name: null,
      testKey: null,
    },
  ],
  testLogs: [],
});

describe("weekly bulk submission", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "tester", username: "tester", role: "USER" },
      expires: now.toISOString(),
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (work) =>
      (work as unknown as (mock: typeof tx) => Promise<number | null>)(tx),
    );
    tx.auditEvent.findUnique.mockResolvedValue(null);
    tx.equipment.findMany.mockResolvedValue([
      equipment("one", "r1"),
      equipment("two", "r2"),
    ]);
    tx.testLog.createMany.mockResolvedValue({ count: 2 });
  });

  it("records individual logs and acknowledges replay without creating duplicates", async () => {
    expect((await POST(request(payload))).status).toBe(201);
    expect(tx.testLog.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: "tester",
          equipmentId: "one",
          timestamp: now,
          result: "PASS",
          testCode: "W",
        }),
        expect.objectContaining({
          userId: "tester",
          equipmentId: "two",
          timestamp: now,
          result: "PASS",
          testCode: "W",
        }),
      ],
    });
    tx.auditEvent.findUnique.mockResolvedValue(
      tx.auditEvent.create.mock.calls[0][0].data,
    );
    expect((await POST(request(payload))).status).toBe(201);
    expect(tx.testLog.createMany).toHaveBeenCalledTimes(1);
    expect(
      (await POST(request({ ...payload, items: payload.items.slice(0, 1) })))
        .status,
    ).toBe(409);
  });

  it("leaves every row untouched if any item became off the run", async () => {
    tx.equipment.findMany.mockResolvedValue([
      equipment("one", "r1"),
      { ...equipment("two", "r2"), status: "OFF_RUN" },
    ]);
    expect((await POST(request(payload))).status).toBe(409);
    expect(tx.testLog.createMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it("rejects a different signed-in tester before loading equipment", async () => {
    expect(
      (await POST(request({ ...payload, ownerId: "someone-else" }))).status,
    ).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
