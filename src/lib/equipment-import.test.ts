import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_IMPORT_ROWS,
  formatNamedTestsPreview,
  importRequirements,
  matchImportEquipment,
  parseEquipmentCSV,
  parseNamedTests,
  suppliedRequirements,
} from "./equipment-import";

describe("equipment CSV", () => {
  it("keeps local IDs separate from SFRS IDs and accepts provisional groups", () => {
    const [row] = parseEquipmentCSV(
      "Equipment_ID,Name,Is_Group,Requirements_Provisional,Weekly_Test_Type\nCAB-01,BA sets,true,true,visual",
    );
    expect(row.SFRS_ID).toBeUndefined();
    expect(row.Is_Group).toBe(true);
    expect(row.Requirements_Provisional).toBe(true);
    expect(importRequirements(row)).toEqual([
      { frequency: "WEEKLY", type: "VISUAL" },
    ]);
  });
  it("rejects duplicate local or SFRS IDs", () => {
    expect(() => parseEquipmentCSV("Equipment_ID,Name\n1,A\n1,B")).toThrow(
      "Duplicate Equipment_ID",
    );
    expect(() =>
      parseEquipmentCSV("Equipment_ID,Name,SFRS_ID\n1,A,123\n2,B,123"),
    ).toThrow("Duplicate SFRS_ID");
  });
  it("rejects a group with an individual ID", () => {
    expect(() =>
      parseEquipmentCSV("Equipment_ID,Name,SFRS_ID,Is_Group\n1,A,123,true"),
    ).toThrow("Equipment groups");
  });
  it("distinguishes an absent frequency from an explicit blank", () => {
    const [row] = parseEquipmentCSV("Equipment_ID,Name,Weekly_Test_Type\n1,A,");
    expect(row.Weekly_Test_Type).toBe("NONE");
    expect(row.Monthly_Test_Type).toBeUndefined();
  });
  it("rejects unsupported types", () => {
    expect(() =>
      parseEquipmentCSV("Equipment_ID,Name,Weekly_Test_Type\n1,A,unknown"),
    ).toThrow("Row 2");
  });
});

describe("named test CSV", () => {
  it("canonicalizes named test keys to lowercase", () => {
    const [row] = parseEquipmentCSV(
      'Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,"BA-Visual|Visual inspection|WEEKLY|VISUAL"',
    );
    expect(row.Named_Tests?.[0].testKey).toBe("ba-visual");
  });
  it("parses named tests and optional instructions", () => {
    const [row] = parseEquipmentCSV(
      'Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,"ba-visual|Visual inspection|weekly|visual;ba-seal|Cylinder seal check|MONTHLY|FUNCTIONAL|Check the seal"',
    );
    expect(row.Named_Tests).toEqual([
      {
        testKey: "ba-visual",
        name: "Visual inspection",
        instructions: "",
        frequency: "WEEKLY",
        type: "VISUAL",
      },
      {
        testKey: "ba-seal",
        name: "Cylinder seal check",
        instructions: "Check the seal",
        frequency: "MONTHLY",
        type: "FUNCTIONAL",
      },
    ]);
  });
  it("leaves named tests undefined when the column is absent and clears them when blank or NONE", () => {
    const [absent] = parseEquipmentCSV("Equipment_ID,Name\nDEMO-BA-01,BA set");
    expect(absent.Named_Tests).toBeUndefined();
    const [blank] = parseEquipmentCSV(
      "Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,",
    );
    expect(blank.Named_Tests).toEqual([]);
    const [none] = parseEquipmentCSV(
      "Equipment_ID,Name,Named_Tests\nDEMO-BA-01,BA set,NONE",
    );
    expect(none.Named_Tests).toEqual([]);
  });
  it("rejects malformed entries, empty keys or names, invalid frequencies or types, and duplicate keys", () => {
    expect(() =>
      parseNamedTests("ba-visual|Visual inspection|WEEKLY", 2),
    ).toThrow("testKey|Test Name|FREQUENCY|TYPE");
    expect(() =>
      parseNamedTests("|Visual inspection|WEEKLY|VISUAL", 2),
    ).toThrow("empty test key");
    expect(() => parseNamedTests("ba-visual||WEEKLY|VISUAL", 2)).toThrow(
      "empty test name",
    );
    expect(() =>
      parseNamedTests("ba-visual|Visual inspection|DAILY|VISUAL", 2),
    ).toThrow("frequency");
    expect(() =>
      parseNamedTests("ba-visual|Visual inspection|WEEKLY|ACCEPTANCE", 2),
    ).toThrow("type");
    expect(() =>
      parseNamedTests(
        "ba-visual|Visual inspection|WEEKLY|VISUAL;ba-visual|Seal check|MONTHLY|FUNCTIONAL",
        2,
      ),
    ).toThrow("Duplicate named test key");
    expect(() =>
      parseEquipmentCSV(
        'Equipment_ID,Name,Named_Tests\nA,One,"shared|Check|WEEKLY|VISUAL"\nB,Two,"shared|Check|WEEKLY|VISUAL"',
      ),
    ).toThrow("Duplicate named test key");
  });
  it("rejects duplicate names at the same frequency and more than 40 named tests", () => {
    expect(() =>
      parseNamedTests(
        "one|Seal check|WEEKLY|VISUAL;two|seal CHECK|WEEKLY|FUNCTIONAL",
        2,
      ),
    ).toThrow("Duplicate named test");
    const tooMany = Array.from(
      { length: 41 },
      (_, i) => `key-${i}|Test ${i}|WEEKLY|VISUAL`,
    ).join(";");
    expect(() => parseNamedTests(tooMany, 2)).toThrow("at most 40");
  });
  it("describes named-test preview actions clearly", () => {
    expect(formatNamedTestsPreview(undefined, 2, false)).toBe(
      "Named tests unchanged",
    );
    expect(formatNamedTestsPreview([], 2, false)).toBe("Clear named tests");
    expect(
      formatNamedTestsPreview(
        [
          {
            testKey: "ba-visual",
            name: "Visual inspection",
            instructions: "",
            frequency: "WEEKLY",
            type: "VISUAL",
          },
        ],
        0,
        true,
      ),
    ).toContain(
      "Create named tests: Visual inspection (ba-visual, WEEKLY VISUAL)",
    );
  });
  it("parses the committed synthetic example template", () => {
    const csv = readFileSync(
      path.join(process.cwd(), "docs/examples/equipment-import-template.csv"),
      "utf8",
    );
    const publicCsv = readFileSync(
      path.join(process.cwd(), "public/examples/equipment-import-template.csv"),
      "utf8",
    );
    expect(publicCsv).toBe(csv);
    const rows = parseEquipmentCSV(csv);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({
      Equipment_ID: "DEMO-HYDRANT-01",
      Weekly_Test_Type: "VISUAL",
      Monthly_Test_Type: "FUNCTIONAL",
    });
    expect(rows[0].Named_Tests).toEqual([]);
    expect(rows[1].Named_Tests).toHaveLength(2);
    expect(rows[2].Named_Tests?.map((test) => test.testKey)).toEqual([
      "pump-prime",
      "pump-hose",
    ]);
    expect(rows[3].Named_Tests?.map((test) => test.name)).toEqual([
      "Rung and stile check",
      "Hook and lock check",
    ]);
    expect(rows[4]).toMatchObject({
      Equipment_ID: "DEMO-BA-GROUP",
      Is_Group: true,
      Requirements_Provisional: true,
    });
    expect(rows[4].SFRS_ID || undefined).toBeUndefined();
    expect(csv).not.toMatch(/Dunkeld|Perth|station/i);
  });
});

describe("import matching", () => {
  const item = {
    id: "asset",
    externalId: "LOCAL",
    sfrsId: "OFFICIAL",
    removedAt: null,
    isGroup: false,
    _count: { individualAssets: 0 },
  };
  it("honours an exact local ID despite an unrelated official ID collision", () => {
    expect(
      matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset" }, [
        item,
        { ...item, id: "other", externalId: "OTHER", sfrsId: "LOCAL" },
      ]),
    ).toEqual(item);
  });
  it("matches an existing official ID for a visible local ID update", () => {
    expect(
      matchImportEquipment(
        { Equipment_ID: "NEW", Name: "Asset", SFRS_ID: "OFFICIAL" },
        [item],
      ),
    ).toEqual(item);
  });
  it("matches a legacy UUID-backed record when an official ID is supplied explicitly", () => {
    const legacy = {
      ...item,
      externalId: "123e4567-e89b-42d3-a456-426614174000",
      sfrsId: "LOCAL",
    };
    expect(
      matchImportEquipment(
        { Equipment_ID: "LOCAL", Name: "Asset", SFRS_ID: "REAL" },
        [legacy],
      ),
    ).toEqual(legacy);
    expect(() =>
      matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset" }, [legacy]),
    ).toThrow("legacy ID conflict");
  });
  it("rejects conflicting explicit identifiers", () => {
    expect(() =>
      matchImportEquipment(
        { Equipment_ID: "LOCAL", Name: "Asset", SFRS_ID: "OTHER" },
        [
          item,
          { ...item, id: "other", externalId: "ANOTHER", sfrsId: "OTHER" },
        ],
      ),
    ).toThrow("Conflicting IDs");
  });
  it("rejects retired source groups and shows explicit schedule removals", () => {
    expect(() =>
      matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset" }, [
        { ...item, removedAt: new Date() },
      ]),
    ).toThrow("Retired equipment");
    expect(
      suppliedRequirements({
        Equipment_ID: "LOCAL",
        Name: "Asset",
        Weekly_Test_Type: "NONE",
      }),
    ).toEqual([{ frequency: "WEEKLY", type: "NONE" }]);
  });
});

it("bounds imports to the supported station inventory size", () => {
  const csv = [
    "Equipment_ID,Name",
    ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `${i},Asset`),
  ].join("\n");
  expect(() => parseEquipmentCSV(csv)).toThrow("Import at most");
});
