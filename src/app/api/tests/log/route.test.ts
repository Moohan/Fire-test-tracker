import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { Equipment, TestLog } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    equipment: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    testLog: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("next-auth", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

type MockTx = {
  testLog: {
    create: ReturnType<typeof vi.fn>;
    findUnique?: ReturnType<typeof vi.fn>;
  };
  equipment: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  testRequirement?: { findFirst: ReturnType<typeof vi.fn> };
};

describe("POST /api/tests/log", () => {
  const mockUser = { id: "user-1", username: "testuser", role: "USER" };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: mockUser,
      expires: "2026-04-06T13:16:19.075Z",
    });
  });

  it("should return 401 if not authenticated", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "VISUAL",
        result: "PASS",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("should return 404 if equipment not found", async () => {
    const mockTx: MockTx = {
      testLog: { create: vi.fn() },
      equipment: {
        findUnique: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) => {
      return (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx);
    });

    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "VISUAL",
        result: "PASS",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(404);
  });

  it("rejects tests against retired equipment even if backdated", async () => {
    const mockTx: MockTx = {
      testLog: { create: vi.fn() },
      equipment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ removedAt: new Date("2026-12-01T12:00:00Z") }),
        update: vi.fn(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) => {
      return (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx);
    });
    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "ACCEPTANCE",
        result: "PASS",
        timestamp: "2026-11-30T12:00:00Z",
      }),
    });
    expect((await POST(req)).status).toBe(409);
    expect(mockTx.testLog.create).not.toHaveBeenCalled();
    expect(mockTx.equipment.update).not.toHaveBeenCalled();
  });

  it("rejects a named test for a different equipment or outdated requirement", async () => {
    const mockTx: MockTx = {
      testLog: { create: vi.fn() },
      equipment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ status: "ON_RUN", removedAt: null }),
        update: vi.fn(),
      },
      testRequirement: { findFirst: vi.fn().mockResolvedValue(null) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) => {
      return (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx);
    });
    const requirementKey = "b4a412cf-260f-4b6d-aed7-1bf9ecf37ee5";
    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "FUNCTIONAL",
        testCode: "NAMED",
        result: "PASS",
        requirementKey,
      }),
    });
    expect((await POST(req)).status).toBe(409);
    expect(mockTx.testRequirement?.findFirst).toHaveBeenCalledWith({
      where: {
        equipmentId: "eq-1",
        testKey: requirementKey,
        name: { not: null },
      },
    });
    expect(mockTx.testLog.create).not.toHaveBeenCalled();
  });

  it("should set status to OFF_RUN if result is FAIL", async () => {
    const mockEquipment: Partial<Equipment> = {
      id: "eq-1",
      externalId: "EXT-1",
      name: "Eq 1",
      location: "Loc 1",
      procedurePath: null,
      status: "ON_RUN",
    };

    const mockLog: Partial<TestLog> = {
      id: "log-1",
      equipmentId: "eq-1",
      userId: "user-1",
      timestamp: new Date(),
      type: "VISUAL",
      result: "FAIL",
      notes: null,
    };

    const mockTx: MockTx = {
      testLog: { create: vi.fn().mockResolvedValue(mockLog as TestLog) },
      equipment: {
        findUnique: vi.fn().mockResolvedValue(mockEquipment as Equipment),
        update: vi.fn().mockResolvedValue({} as Equipment),
      },
    };

    vi.mocked(prisma.$transaction).mockImplementation(async (cb) => {
      return (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx);
    });

    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "VISUAL",
        result: "FAIL",
      }),
    });
    await POST(req);

    expect(mockTx.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: { status: "OFF_RUN" },
    });
  });

  it("should set status to ON_RUN if type is ACCEPTANCE and result is PASS", async () => {
    const mockEquipment: Partial<Equipment> = {
      id: "eq-1",
      externalId: "EXT-1",
      name: "Eq 1",
      location: "Loc 1",
      procedurePath: null,
      status: "OFF_RUN",
    };

    const mockLog: Partial<TestLog> = {
      id: "log-1",
      equipmentId: "eq-1",
      userId: "user-1",
      timestamp: new Date(),
      type: "ACCEPTANCE",
      result: "PASS",
      notes: null,
    };

    const mockTx: MockTx = {
      testLog: { create: vi.fn().mockResolvedValue(mockLog as TestLog) },
      equipment: {
        findUnique: vi.fn().mockResolvedValue(mockEquipment as Equipment),
        update: vi.fn().mockResolvedValue({} as Equipment),
      },
    };

    vi.mocked(prisma.$transaction).mockImplementation(async (cb) => {
      return (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx);
    });

    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "ACCEPTANCE",
        result: "PASS",
      }),
    });
    await POST(req);

    expect(mockTx.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: { status: "ON_RUN" },
    });
  });

  it("should NOT clear OFF_RUN status if result is PASS but type is NOT ACCEPTANCE", async () => {
    const mockEquipment: Partial<Equipment> = {
      id: "eq-1",
      externalId: "EXT-1",
      name: "Eq 1",
      location: "Loc 1",
      procedurePath: null,
      status: "OFF_RUN",
    };

    const mockLog: Partial<TestLog> = {
      id: "log-1",
      equipmentId: "eq-1",
      userId: "user-1",
      timestamp: new Date(),
      type: "FUNCTIONAL",
      result: "PASS",
      notes: null,
    };

    const mockTx: MockTx = {
      testLog: { create: vi.fn().mockResolvedValue(mockLog as TestLog) },
      equipment: {
        findUnique: vi.fn().mockResolvedValue(mockEquipment as Equipment),
        update: vi.fn().mockResolvedValue({} as Equipment),
      },
    };

    vi.mocked(prisma.$transaction).mockImplementation(async (cb) => {
      return (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx);
    });

    const req = new Request("http://localhost/api/tests/log", {
      method: "POST",
      body: JSON.stringify({
        equipmentId: "eq-1",
        type: "FUNCTIONAL",
        result: "PASS",
      }),
    });
    await POST(req);

    expect(mockTx.equipment.update).not.toHaveBeenCalled();
  });

  it("acknowledges an exact individual replay and refuses to reuse its identifier", async () => {
    const submissionId = "d312a5bf-6d2d-496b-851c-90b73c9a5394";
    const timestamp = "2026-12-11T09:00:00Z";
    const request = (result: string) =>
      new Request("http://localhost/api/tests/log", {
        method: "POST",
        body: JSON.stringify({
          submissionId,
          ownerId: mockUser.id,
          timestamp,
          equipmentId: "eq-1",
          type: "VISUAL",
          result,
        }),
      });
    const stored = {
      id: "submission:" + submissionId,
      userId: mockUser.id,
      equipmentId: "eq-1",
      type: "VISUAL",
      result: "PASS",
      timestamp: new Date(timestamp),
      testCode: null,
      requirementKey: null,
      hoursUsed: null,
      notes: null,
    };
    const mockTx: MockTx = {
      testLog: {
        create: vi.fn().mockResolvedValue(stored),
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValue(stored),
      },
      equipment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ status: "ON_RUN", removedAt: null }),
        update: vi.fn(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) =>
      (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx),
    );
    expect((await POST(request("PASS"))).status).toBe(201);
    expect((await POST(request("PASS"))).status).toBe(201);
    expect((await POST(request("FAIL"))).status).toBe(409);
    expect(mockTx.testLog.create).toHaveBeenCalledTimes(1);
    expect(mockTx.testLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: stored.id }),
    });
    expect(mockTx.equipment.update).not.toHaveBeenCalled();
  });

  it("marks equipment off the run after an after-use FAIL and does not clear OTR on after-use PASS", async () => {
    const failTx: MockTx = {
      testLog: { create: vi.fn().mockResolvedValue({ id: "log-u-fail" }) },
      equipment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ status: "ON_RUN", removedAt: null }),
        update: vi.fn(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) =>
      (cb as unknown as (tx: MockTx) => Promise<TestLog>)(failTx),
    );
    expect(
      (
        await POST(
          new Request("http://localhost/api/tests/log", {
            method: "POST",
            body: JSON.stringify({
              equipmentId: "eq-1",
              type: "FUNCTIONAL",
              testCode: "U",
              result: "FAIL",
            }),
          }),
        )
      ).status,
    ).toBe(201);
    expect(failTx.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: { status: "OFF_RUN" },
    });

    const passTx: MockTx = {
      testLog: { create: vi.fn().mockResolvedValue({ id: "log-u-pass" }) },
      equipment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ status: "OFF_RUN", removedAt: null }),
        update: vi.fn(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) =>
      (cb as unknown as (tx: MockTx) => Promise<TestLog>)(passTx),
    );
    expect(
      (
        await POST(
          new Request("http://localhost/api/tests/log", {
            method: "POST",
            body: JSON.stringify({
              equipmentId: "eq-1",
              type: "FUNCTIONAL",
              testCode: "U",
              result: "PASS",
            }),
          }),
        )
      ).status,
    ).toBe(201);
    expect(passTx.equipment.update).not.toHaveBeenCalled();
  });

  it("rejects after-use submissions that are not functional checks", async () => {
    const mockTx: MockTx = {
      testLog: { create: vi.fn() },
      equipment: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ status: "ON_RUN", removedAt: null }),
        update: vi.fn(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (cb) =>
      (cb as unknown as (tx: MockTx) => Promise<TestLog>)(mockTx),
    );
    expect(
      (
        await POST(
          new Request("http://localhost/api/tests/log", {
            method: "POST",
            body: JSON.stringify({
              equipmentId: "eq-1",
              type: "ACCEPTANCE",
              testCode: "U",
              result: "PASS",
            }),
          }),
        )
      ).status,
    ).toBe(400);
    expect(mockTx.testLog.create).not.toHaveBeenCalled();
  });
});
