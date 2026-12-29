import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_IMPORT_BYTES } from "@/lib/equipment-import";
import { bulkUploadEquipment } from "./actions";

const { prisma, ensureAdmin, revalidatePath } = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn(),
    equipment: { findMany: vi.fn(), update: vi.fn(), create: vi.fn() },
    testRequirement: { findMany: vi.fn(), deleteMany: vi.fn() },
  },
  ensureAdmin: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/authorization", () => ({ ensureAdmin }));
vi.mock("next/cache", () => ({ revalidatePath }));

type Requirement = {
  id: string;
  frequency: string;
  type: string;
  name: string | null;
  instructions: string | null;
  testKey: string | null;
};

type InventoryItem = {
  id: string;
  externalId: string;
  name: string;
  location: string | null;
  sfrsId: string | null;
  mfrId: string | null;
  isGroup: boolean;
  requirementsProvisional: boolean;
  removedAt: Date | null;
  requirements: Requirement[];
  _count: { individualAssets: number };
};

function csvFile(csv: string) {
  return new File([csv], "equipment.csv", { type: "text/csv" });
}

function form(csv: string, mode: "preview" | "import", previewToken?: string) {
  const data = new FormData();
  data.set("file", csvFile(csv));
  data.set("mode", mode);
  if (previewToken) data.set("previewToken", previewToken);
  return data;
}

const existing: InventoryItem = {
  id: "eq-1",
  externalId: "DEMO-BA-01",
  name: "BA set",
  location: "Demo BA room",
  sfrsId: "SYN-1002",
  mfrId: "MFR-DEMO-02",
  isGroup: false,
  requirementsProvisional: false,
  removedAt: null,
  requirements: [
    {
      id: "generic-1",
      frequency: "WEEKLY",
      type: "VISUAL",
      name: null,
      instructions: null,
      testKey: null,
    },
    {
      id: "named-1",
      frequency: "WEEKLY",
      type: "VISUAL",
      name: "Visual inspection",
      instructions: "",
      testKey: "ba-visual",
    },
  ],
  _count: { individualAssets: 0 },
};

describe("bulkUploadEquipment file validation and preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureAdmin.mockResolvedValue({ user: { role: "ADMIN" } });
    prisma.$transaction.mockImplementation(
      async (callback: (db: typeof prisma) => unknown) => callback(prisma),
    );
  });

  it("rejects unsupported file extensions before starting an import", async () => {
    const data = form("Equipment_ID,Name\nDEMO-1,Demo", "preview");
    data.set("file", new File(["Equipment_ID,Name\nDEMO-1,Demo"], "equipment.txt", { type: "text/plain" }));
    const result = await bulkUploadEquipment(data);

    expect(result.error).toBe("Upload a CSV file (.csv).");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects oversized CSV files before parsing or opening a transaction", async () => {
    const result = await bulkUploadEquipment(
      form("x".repeat(MAX_IMPORT_BYTES + 1), "preview"),
    );

    expect(result.error).toBe("CSV files must be 256 KiB or smaller.");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns a useful error for malformed or unsupported CSV structure", async () => {
    const result = await bulkUploadEquipment(
      form("Not_An_Import,Column\njust,some text", "preview"),
    );

    expect(result.error).toContain("Equipment_ID");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("does not mutate equipment when generating an import preview", async () => {
    prisma.equipment.findMany.mockResolvedValue([]);
    const result = await bulkUploadEquipment(
      form(
        "Equipment_ID,Name,Weekly_Test_Type\nDEMO-NEW,New item,VISUAL",
        "preview",
      ),
    );

    expect(result.error).toBeNull();
    expect(prisma.equipment.create).not.toHaveBeenCalled();
    expect(prisma.equipment.update).not.toHaveBeenCalled();
  });
});

describe("bulkUploadEquipment named tests", () => {
  let inventory: InventoryItem[];

  beforeEach(() => {
    vi.clearAllMocks();
    inventory = [structuredClone(existing)];
    ensureAdmin.mockResolvedValue({ user: { role: "ADMIN" } });
    prisma.equipment.findMany.mockImplementation(async () => inventory);
    prisma.testRequirement.findMany.mockResolvedValue([]);
    prisma.testRequirement.deleteMany.mockResolvedValue({ count: 0 });
    prisma.equipment.update.mockResolvedValue({});
    prisma.equipment.create.mockResolvedValue({});
    prisma.$transaction.mockImplementation(
      async (callback: (db: typeof prisma) => unknown) => callback(prisma),
    );
  });

  it("previews named-test creates, replacements and clears", async () => {
    const created = await bulkUploadEquipment(
      form(
        'Equipment_ID,Name,Named_Tests\nDEMO-NEW,New set,"new-visual|Visual inspection|WEEKLY|VISUAL"',
        "preview",
      ),
    );
    expect(created.error).toBeNull();
    expect(created.preview?.[0].namedRequirements).toContain(
      "Create named tests",
    );

    const replaced = await bulkUploadEquipment(
      form(
        'Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,"ba-visual|Visual inspection|WEEKLY|VISUAL;ba-seal|Cylinder seal check|MONTHLY|FUNCTIONAL"',
        "preview",
      ),
    );
    expect(replaced.preview?.[0].namedRequirements).toBe(
      "Replace named tests: Visual inspection (ba-visual, WEEKLY VISUAL); Cylinder seal check (ba-seal, MONTHLY FUNCTIONAL)",
    );

    const cleared = await bulkUploadEquipment(
      form("Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,NONE", "preview"),
    );
    expect(cleared.preview?.[0].namedRequirements).toBe("Clear named tests");

    const unchanged = await bulkUploadEquipment(
      form(
        "Equipment_ID,Name,Weekly_Test_Type\nDEMO-BA-01,BA set,VISUAL",
        "preview",
      ),
    );
    expect(unchanged.preview?.[0].namedRequirements).toBe(
      "Named tests unchanged",
    );
  });

  it("leaves named requirements untouched when Named_Tests is absent", async () => {
    const preview = await bulkUploadEquipment(
      form(
        "Equipment_ID,Name,Weekly_Test_Type\nDEMO-BA-01,BA set,FUNCTIONAL",
        "preview",
      ),
    );
    const imported = await bulkUploadEquipment(
      form(
        "Equipment_ID,Name,Weekly_Test_Type\nDEMO-BA-01,BA set,FUNCTIONAL",
        "import",
        preview.token ?? undefined,
      ),
    );
    expect(imported.error).toBeNull();
    expect(prisma.testRequirement.deleteMany).not.toHaveBeenCalled();
    expect(prisma.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: expect.objectContaining({
        requirements: {
          deleteMany: [{ testKey: null, frequency: { in: ["WEEKLY"] } }],
          create: [{ frequency: "WEEKLY", type: "FUNCTIONAL" }],
        },
      }),
    });
  });

  it("clears named requirements without deleting generic requirements or test logs", async () => {
    const preview = await bulkUploadEquipment(
      form("Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,", "preview"),
    );
    const imported = await bulkUploadEquipment(
      form(
        "Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,",
        "import",
        preview.token ?? undefined,
      ),
    );
    expect(imported.error).toBeNull();
    expect(prisma.testRequirement.deleteMany).toHaveBeenCalledWith({
      where: { equipmentId: { in: ["eq-1"] }, testKey: { not: null } },
    });
    expect(prisma.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: expect.not.objectContaining({
        requirements: expect.anything(),
      }),
    });
    expect(prisma).not.toHaveProperty("testLog");
  });

  it("replaces named requirements atomically and keeps generic requirements unless those columns were supplied", async () => {
    const csv =
      'Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,"ba-seal|Cylinder seal check|MONTHLY|FUNCTIONAL"';
    const preview = await bulkUploadEquipment(form(csv, "preview"));
    const imported = await bulkUploadEquipment(
      form(csv, "import", preview.token ?? undefined),
    );
    expect(imported.error).toBeNull();
    expect(prisma.testRequirement.deleteMany).toHaveBeenCalledWith({
      where: { equipmentId: { in: ["eq-1"] }, testKey: { not: null } },
    });
    expect(prisma.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: expect.objectContaining({
        requirements: {
          create: [
            {
              testKey: "ba-seal",
              name: "Cylinder seal check",
              instructions: "",
              frequency: "MONTHLY",
              type: "FUNCTIONAL",
            },
          ],
        },
      }),
    });
  });

  it("invalidates the preview token when named requirements change", async () => {
    const csv =
      'Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,"ba-visual|Visual inspection|WEEKLY|VISUAL"';
    const preview = await bulkUploadEquipment(form(csv, "preview"));
    inventory[0].requirements.push({
      id: "named-2",
      frequency: "MONTHLY",
      type: "FUNCTIONAL",
      name: "Cylinder seal check",
      instructions: "",
      testKey: "ba-seal",
    });
    const imported = await bulkUploadEquipment(
      form(csv, "import", preview.token ?? undefined),
    );
    expect(imported.error).toBe(
      "The file or equipment has changed. Preview the import again.",
    );
    expect(prisma.equipment.update).not.toHaveBeenCalled();
  });

  it("rejects reusing a named test key after the procedure definition changes", async () => {
    const result = await bulkUploadEquipment(
      form(
        'Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,"ba-visual|Updated visual inspection|WEEKLY|VISUAL"',
        "preview",
      ),
    );
    expect(result.error).toContain("use a new test key");
  });

  it("rejects a named test key already used by equipment outside the replacement set", async () => {
    prisma.testRequirement.findMany.mockResolvedValue([
      { testKey: "ba-visual", equipmentId: "other-eq" },
    ]);
    const result = await bulkUploadEquipment(
      form(
        'Equipment_ID,Name,Named_Tests\nDEMO-NEW,New set,"ba-visual|Visual inspection|WEEKLY|VISUAL"',
        "preview",
      ),
    );
    expect(result.error).toContain("already used by other equipment");
  });

  it("clears existing named requirements before moving or swapping a testKey between rows", async () => {
    const pump: InventoryItem = {
      ...structuredClone(existing),
      id: "eq-2",
      externalId: "DEMO-PUMP-01",
      name: "Portable pump",
      location: "Demo pump bay",
      sfrsId: "SYN-1003",
      mfrId: "MFR-DEMO-03",
      requirements: [
        {
          id: "named-2",
          frequency: "WEEKLY",
          type: "FUNCTIONAL",
          name: "Pump prime check",
          instructions: "",
          testKey: "pump-prime",
        },
      ],
    };
    inventory = [structuredClone(existing), pump];
    prisma.testRequirement.findMany.mockResolvedValue([
      { testKey: "ba-visual", equipmentId: "eq-1" },
      { testKey: "pump-prime", equipmentId: "eq-2" },
    ]);
    const callOrder: string[] = [];
    prisma.testRequirement.deleteMany.mockImplementation(async () => {
      callOrder.push("deleteNamed");
      return { count: 2 };
    });
    prisma.equipment.update.mockImplementation(async ({ where }) => {
      callOrder.push(`update:${where.id}`);
      return {};
    });

    const csv =
      'Equipment_ID,Name,Named_Tests\nDEMO-PUMP-01,Portable pump,"ba-visual|Visual inspection|WEEKLY|VISUAL"\nDEMO-BA-01,BA set,"pump-prime|Pump prime check|WEEKLY|FUNCTIONAL"';
    const preview = await bulkUploadEquipment(form(csv, "preview"));
    expect(preview.error).toBeNull();
    const imported = await bulkUploadEquipment(
      form(csv, "import", preview.token ?? undefined),
    );
    expect(imported.error).toBeNull();
    expect(prisma.testRequirement.deleteMany).toHaveBeenCalledWith({
      where: {
        equipmentId: { in: ["eq-2", "eq-1"] },
        testKey: { not: null },
      },
    });
    expect(callOrder[0]).toBe("deleteNamed");
    expect(callOrder.slice(1)).toEqual(["update:eq-2", "update:eq-1"]);
    expect(prisma.equipment.update).toHaveBeenNthCalledWith(1, {
      where: { id: "eq-2" },
      data: expect.objectContaining({
        requirements: {
          create: [
            {
              testKey: "ba-visual",
              name: "Visual inspection",
              instructions: "",
              frequency: "WEEKLY",
              type: "VISUAL",
            },
          ],
        },
      }),
    });
    expect(prisma.equipment.update).toHaveBeenNthCalledWith(2, {
      where: { id: "eq-1" },
      data: expect.objectContaining({
        requirements: {
          create: [
            {
              testKey: "pump-prime",
              name: "Pump prime check",
              instructions: "",
              frequency: "WEEKLY",
              type: "FUNCTIONAL",
            },
          ],
        },
      }),
    });
  });
});
