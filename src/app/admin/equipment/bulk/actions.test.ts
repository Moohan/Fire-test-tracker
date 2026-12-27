import { beforeEach, describe, expect, it, vi } from "vitest";
import { bulkUploadEquipment } from "./actions";

const { prisma, ensureAdmin, revalidatePath } = vi.hoisted(() => ({
  prisma: {
    $transaction: vi.fn(),
    equipment: { findMany: vi.fn(), update: vi.fn(), create: vi.fn() },
    testRequirement: { findMany: vi.fn() },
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

describe("bulkUploadEquipment named tests", () => {
  let inventory: InventoryItem[];

  beforeEach(() => {
    vi.clearAllMocks();
    inventory = [structuredClone(existing)];
    ensureAdmin.mockResolvedValue({ user: { role: "ADMIN" } });
    prisma.equipment.findMany.mockImplementation(async () => inventory);
    prisma.testRequirement.findMany.mockResolvedValue([]);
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
    expect(replaced.preview?.[0].namedRequirements).toContain(
      "Replace named tests",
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
    expect(prisma.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: expect.objectContaining({
        requirements: {
          deleteMany: [{ testKey: { not: null } }],
          create: [],
        },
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
    expect(prisma.equipment.update).toHaveBeenCalledWith({
      where: { id: "eq-1" },
      data: expect.objectContaining({
        requirements: {
          deleteMany: [{ testKey: { not: null } }],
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
});
