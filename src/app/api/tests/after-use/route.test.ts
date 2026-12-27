import { describe, it, beforeEach, expect, vi } from "vitest";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { POST } from "./route";

const tx = vi.hoisted(() => ({
  equipment: { findMany: vi.fn(), updateMany: vi.fn() },
  testLog: { createMany: vi.fn(), findFirst: vi.fn() },
  auditEvent: { findUnique: vi.fn(), create: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { $transaction: vi.fn(), auditEvent: { findUnique: vi.fn() } },
}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const now = new Date();
const payload = {
  ownerId: "tester",
  submissionId: "ce6e590c-a669-4b9d-a942-ca405bb113d2",
  timestamp: now.toISOString(),
  incidentRef: "Drill 27/12/2026",
  items: [
    { equipmentId: "one", result: "PASS", notes: "Clean" },
    { equipmentId: "two", result: "FAIL", hoursUsed: "0.5" },
  ],
};
const request = (body: unknown) =>
  new Request("http://localhost/api/tests/after-use", {
    method: "POST",
    body: JSON.stringify(body),
  });
const equipment = (id: string, extras: Record<string, unknown> = {}) => ({
  id,
  status: "ON_RUN",
  removedAt: null,
  trackHours: id === "two",
  ...extras,
});

describe("after-use batch submission", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "tester", username: "tester", role: "USER" },
      expires: now.toISOString(),
    });
    vi.mocked(prisma.$transaction).mockImplementation(async (work) =>
      (
        work as unknown as (
          mock: typeof tx,
        ) => Promise<{ count: number; failed: number } | null>
      )(tx),
    );
    tx.auditEvent.findUnique.mockResolvedValue(null);
    tx.equipment.findMany.mockResolvedValue([
      equipment("one"),
      equipment("two"),
    ]);
    tx.testLog.createMany.mockResolvedValue({ count: 2 });
    tx.testLog.findFirst.mockResolvedValue(null);
  });

  it("returns 401 when the tester is not signed in", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await POST(request(payload))).status).toBe(401);
  });

  it("rejects invalid payloads before writing", async () => {
    expect((await POST(request({ ...payload, items: [] }))).status).toBe(400);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("records mixed PASS/FAIL after-use logs, marks failures off the run, and acknowledges replay", async () => {
    expect((await POST(request(payload))).status).toBe(201);
    expect(tx.testLog.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          equipmentId: "one",
          userId: "tester",
          type: "FUNCTIONAL",
          testCode: "U",
          result: "PASS",
          notes: "Drill 27/12/2026 — Clean",
        }),
        expect.objectContaining({
          equipmentId: "two",
          type: "FUNCTIONAL",
          testCode: "U",
          result: "FAIL",
          hoursUsed: "0.5",
          notes: "Drill 27/12/2026",
        }),
      ],
    });
    expect(tx.equipment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["two"] } },
      data: { status: "OFF_RUN" },
    });
    tx.auditEvent.findUnique.mockResolvedValue(
      tx.auditEvent.create.mock.calls[0][0].data,
    );
    const replay = await POST(request(payload));
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual({ count: 2, failed: 1 });
    expect(tx.testLog.createMany).toHaveBeenCalledTimes(1);
    const reused = await POST(
      request({ ...payload, items: payload.items.slice(0, 1) }),
    );
    expect(reused.status).toBe(409);
    expect(await reused.json()).toEqual({
      error: "Submission ID has already been used",
    });
  });

  it("rejects a reused submission ID owned by another tester", async () => {
    tx.auditEvent.findUnique.mockResolvedValue({
      actorId: "someone-else",
      metadata: "other",
    });
    const response = await POST(request(payload));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Submission ID has already been used",
    });
    expect(tx.testLog.createMany).not.toHaveBeenCalled();
  });

  it("does not clear off-the-run status when every after-use result is PASS", async () => {
    tx.equipment.findMany.mockResolvedValue([
      equipment("one", { status: "OFF_RUN" }),
      equipment("two", { status: "OFF_RUN" }),
    ]);
    expect(
      (
        await POST(
          request({
            ...payload,
            items: [
              { equipmentId: "one", result: "PASS" },
              { equipmentId: "two", result: "PASS" },
            ],
          }),
        )
      ).status,
    ).toBe(201);
    expect(tx.equipment.updateMany).not.toHaveBeenCalled();
  });

  it("leaves every row untouched if any item is retired", async () => {
    tx.equipment.findMany.mockResolvedValue([
      equipment("one"),
      equipment("two", { removedAt: now }),
    ]);
    const retired = await POST(request(payload));
    expect(retired.status).toBe(409);
    expect(await retired.json()).toEqual({
      error:
        "One or more selected items are missing or retired. Nothing was recorded. Refresh and review the selection.",
    });
    expect(tx.testLog.createMany).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
    expect(tx.equipment.updateMany).not.toHaveBeenCalled();
  });

  it("does not let an older after-use FAIL override a later acceptance PASS", async () => {
    tx.testLog.findFirst.mockResolvedValue({ id: "acceptance-1" });
    expect((await POST(request(payload))).status).toBe(201);
    expect(tx.testLog.createMany).toHaveBeenCalled();
    expect(tx.equipment.updateMany).not.toHaveBeenCalled();
  });

  it("acknowledges a concurrent exact replay after a receipt conflict", async () => {
    const { createHash } = await import("node:crypto");
    const { afterUseSchema } = await import("@/lib/after-use");
    const metadata = JSON.stringify({
      fingerprint: createHash("sha256")
        .update(JSON.stringify(afterUseSchema.parse(payload)))
        .digest("hex"),
    });
    vi.mocked(prisma.$transaction).mockRejectedValue({ code: "P2002" });
    vi.mocked(prisma.auditEvent.findUnique).mockResolvedValue({
      actorId: "tester",
      metadata,
    } as never);
    const response = await POST(request(payload));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ count: 2, failed: 1 });
  });

  it("rejects a different signed-in tester before loading equipment", async () => {
    expect(
      (await POST(request({ ...payload, ownerId: "someone-else" }))).status,
    ).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
