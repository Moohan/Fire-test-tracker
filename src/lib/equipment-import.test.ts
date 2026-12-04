import { describe, expect, it } from "vitest";
import { MAX_IMPORT_ROWS, importRequirements, matchImportEquipment, parseEquipmentCSV, suppliedRequirements } from "./equipment-import";

describe("equipment CSV", () => {
  it("keeps local IDs separate from SFRS IDs and accepts provisional groups", () => {
    const [row] = parseEquipmentCSV("Equipment_ID,Name,Is_Group,Requirements_Provisional,Weekly_Test_Type\nCAB-01,BA sets,true,true,visual");
    expect(row.SFRS_ID).toBeUndefined();
    expect(row.Is_Group).toBe(true);
    expect(row.Requirements_Provisional).toBe(true);
    expect(importRequirements(row)).toEqual([{ frequency: "WEEKLY", type: "VISUAL" }]);
  });
  it("rejects duplicate local or SFRS IDs", () => {
    expect(() => parseEquipmentCSV("Equipment_ID,Name\n1,A\n1,B")).toThrow("Duplicate Equipment_ID");
    expect(() => parseEquipmentCSV("Equipment_ID,Name,SFRS_ID\n1,A,123\n2,B,123")).toThrow("Duplicate SFRS_ID");
  });
  it("rejects a group with an individual ID", () => {
    expect(() => parseEquipmentCSV("Equipment_ID,Name,SFRS_ID,Is_Group\n1,A,123,true")).toThrow("Equipment groups");
  });
  it("distinguishes an absent frequency from an explicit blank", () => {
    const [row] = parseEquipmentCSV("Equipment_ID,Name,Weekly_Test_Type\n1,A,");
    expect(row.Weekly_Test_Type).toBe("NONE");
    expect(row.Monthly_Test_Type).toBeUndefined();
  });
  it("rejects unsupported types", () => {
    expect(() => parseEquipmentCSV("Equipment_ID,Name,Weekly_Test_Type\n1,A,unknown")).toThrow("Row 2");
  });
});


describe("import matching", () => {
  const item = { id: "asset", externalId: "LOCAL", sfrsId: "OFFICIAL", removedAt: null, isGroup: false, _count: { individualAssets: 0 } };
  it("honours an exact local ID despite an unrelated official ID collision", () => {
    expect(matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset" }, [item, { ...item, id: "other", externalId: "OTHER", sfrsId: "LOCAL" }])).toEqual(item);
  });
  it("matches an existing official ID for a visible local ID update", () => {
    expect(matchImportEquipment({ Equipment_ID: "NEW", Name: "Asset", SFRS_ID: "OFFICIAL" }, [item])).toEqual(item);
  });
  it("matches a legacy UUID-backed record when an official ID is supplied explicitly", () => {
    const legacy = { ...item, externalId: "123e4567-e89b-42d3-a456-426614174000", sfrsId: "LOCAL" };
    expect(matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset", SFRS_ID: "REAL" }, [legacy])).toEqual(legacy);
    expect(() => matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset" }, [legacy])).toThrow("legacy ID conflict");
  });
  it("rejects conflicting explicit identifiers", () => {
    expect(() => matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset", SFRS_ID: "OTHER" }, [item, { ...item, id: "other", externalId: "ANOTHER", sfrsId: "OTHER" }])).toThrow("Conflicting IDs");
  });
  it("rejects retired source groups and shows explicit schedule removals", () => {
    expect(() => matchImportEquipment({ Equipment_ID: "LOCAL", Name: "Asset" }, [{ ...item, removedAt: new Date() }])).toThrow("Retired equipment");
    expect(suppliedRequirements({ Equipment_ID: "LOCAL", Name: "Asset", Weekly_Test_Type: "NONE" })).toEqual([{ frequency: "WEEKLY", type: "NONE" }]);
  });
});

it("bounds imports to the supported station inventory size", () => {
  const csv = ["Equipment_ID,Name", ...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `${i},Asset`)].join("\n");
  expect(() => parseEquipmentCSV(csv)).toThrow("Import at most");
});
