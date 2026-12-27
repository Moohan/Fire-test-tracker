import { describe, it, beforeEach, expect, vi } from "vitest";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { GET } from "./route";

vi.mock("@/lib/prisma", () => ({
  prisma: { equipment: { findMany: vi.fn() } },
}));
vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

const now = new Date();
const user = { username: "ff_hayes", fullName: "FF Hayes", role: "FF" };
const weeklyVisual = {
  id: "weekly",
  frequency: "WEEKLY",
  type: "VISUAL",
  name: null,
  testKey: null,
};
const monthlyFunctional = {
  id: "monthly",
  frequency: "MONTHLY",
  type: "FUNCTIONAL",
  name: null,
  testKey: null,
};
const quarterlyVisual = {
  id: "quarterly",
  frequency: "QUARTERLY",
  type: "VISUAL",
  name: null,
  testKey: null,
};
const annualNamed = {
  id: "annual",
  frequency: "ANNUAL",
  type: "FUNCTIONAL",
  name: "Pressure test",
  testKey: "pressure",
};

function log(overrides: Record<string, unknown>) {
  return {
    id: "log",
    timestamp: now,
    type: "FUNCTIONAL",
    result: "PASS",
    testCode: "U",
    requirementKey: null,
    user,
    ...overrides,
  };
}

function equipment(overrides: Record<string, unknown> = {}) {
  return {
    id: "eq-1",
    name: "Synthetic Branch",
    removedAt: null,
    status: "ON_RUN",
    requirements: [
      weeklyVisual,
      monthlyFunctional,
      quarterlyVisual,
      annualNamed,
    ],
    testLogs: [],
    ...overrides,
  };
}

describe("GET /api/dashboard after-use separation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      user: { id: "tester", username: "tester", role: "USER" },
      expires: now.toISOString(),
    });
  });

  it("returns 401 when unsigned", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it("does not let an after-use PASS satisfy weekly, monthly, quarterly or named annual requirements", async () => {
    vi.mocked(prisma.equipment.findMany).mockResolvedValue([
      equipment({ testLogs: [log({ result: "PASS" })] }),
    ] as never);
    const body = await (await GET()).json();
    expect(
      body[0].compliance.map((row: { status: string; satisfied: boolean }) => [
        row.status,
        row.satisfied,
      ]),
    ).toEqual([
      ["OVERDUE", false],
      ["OVERDUE", false],
      ["OVERDUE", false],
      ["OVERDUE", false],
    ]);
  });

  it("still satisfies generic weekly visual from a weekly functional PASS", async () => {
    vi.mocked(prisma.equipment.findMany).mockResolvedValue([
      equipment({
        requirements: [weeklyVisual],
        testLogs: [log({ testCode: "W", type: "FUNCTIONAL", result: "PASS" })],
      }),
    ] as never);
    const body = await (await GET()).json();
    expect(body[0].compliance[0]).toMatchObject({
      status: "PASSED",
      satisfied: true,
    });
  });

  it("marks equipment failed after an after-use FAIL because the item is off the run", async () => {
    vi.mocked(prisma.equipment.findMany).mockResolvedValue([
      equipment({
        status: "OFF_RUN",
        testLogs: [log({ result: "FAIL" })],
      }),
    ] as never);
    const body = await (await GET()).json();
    expect(body[0].status).toBe("OFF_RUN");
    expect(
      body[0].compliance.every(
        (row: { status: string }) => row.status === "FAILED",
      ),
    ).toBe(true);
  });

  it("does not treat an after-use PASS as clearing off-the-run status", async () => {
    vi.mocked(prisma.equipment.findMany).mockResolvedValue([
      equipment({
        status: "OFF_RUN",
        testLogs: [log({ result: "PASS" })],
      }),
    ] as never);
    const body = await (await GET()).json();
    expect(
      body[0].compliance.every(
        (row: { status: string; satisfied: boolean }) =>
          row.status === "FAILED" && row.satisfied === false,
      ),
    ).toBe(true);
  });

  it("clears recurring failure only after an acceptance PASS restores on-the-run status", async () => {
    vi.mocked(prisma.equipment.findMany).mockResolvedValue([
      equipment({
        status: "ON_RUN",
        requirements: [weeklyVisual],
        testLogs: [
          log({ testCode: "A", type: "ACCEPTANCE", result: "PASS" }),
          log({ result: "FAIL" }),
        ],
      }),
    ] as never);
    const body = await (await GET()).json();
    expect(body[0].compliance[0]).toMatchObject({
      status: "PASSED",
      satisfied: true,
    });
  });
});
