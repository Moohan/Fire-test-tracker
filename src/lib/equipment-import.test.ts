import { describe, expect, it } from "vitest";
import { importRequirements, parseEquipmentCSV } from "./equipment-import";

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
