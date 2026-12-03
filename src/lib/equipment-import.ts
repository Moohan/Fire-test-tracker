import Papa from "papaparse";
import { z } from "zod";

const testType = z.enum(["NONE", "VISUAL", "FUNCTIONAL"]);
const flag = z.enum(["TRUE", "FALSE"]).transform((value) => value === "TRUE");
const rowSchema = z.object({
  Equipment_ID: z.string().min(1),
  Name: z.string().min(1),
  Location: z.string().optional(),
  SFRS_ID: z.string().optional(),
  Manufacturer_ID: z.string().optional(),
  Is_Group: flag.optional(),
  Requirements_Provisional: flag.optional(),
  Weekly_Test_Type: testType.optional(),
  Monthly_Test_Type: testType.optional(),
  Quarterly_Test_Type: testType.optional(),
  Annual_Test_Type: testType.optional(),
}).refine((row) => !row.Is_Group || !row.SFRS_ID, {
  message: "Equipment groups cannot have individual SFRS IDs",
});

export type ImportRow = z.infer<typeof rowSchema>;
const frequencies = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;
const columns = ["Weekly_Test_Type", "Monthly_Test_Type", "Quarterly_Test_Type", "Annual_Test_Type"] as const;

export function importRequirements(row: ImportRow) {
  return frequencies.flatMap((frequency, i) => {
    const type = row[columns[i]];
    return type && type !== "NONE" ? [{ frequency, type }] : [];
  });
}

export function parseEquipmentCSV(csv: string): ImportRow[] {
  const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.trim() });
  if (parsed.errors.length) throw new Error("CSV parsing error: " + parsed.errors[0].message);
  if (!parsed.data.length) throw new Error("No equipment rows found.");
  const externalIds = new Set<string>();
  const sfrsIds = new Set<string>();
  return parsed.data.map((raw, i) => {
    const normalized = Object.fromEntries(Object.entries(raw).map(([key, value]) => {
      const trimmed = value?.trim();
      return [key, key.endsWith("_Test_Type") ? (trimmed || "NONE").toUpperCase() : key === "Is_Group" || key === "Requirements_Provisional" ? trimmed?.toUpperCase() || undefined : trimmed];
    }));
    const result = rowSchema.safeParse(normalized);
    if (!result.success) throw new Error(`Row ${i + 2}: ${result.error.issues.map((issue) => issue.path.join(".") + " " + issue.message).join("; ")}`);
    const row = result.data;
    if (externalIds.has(row.Equipment_ID)) throw new Error(`Duplicate Equipment_ID: ${row.Equipment_ID}`);
    if (row.SFRS_ID && sfrsIds.has(row.SFRS_ID)) throw new Error(`Duplicate SFRS_ID: ${row.SFRS_ID}`);
    externalIds.add(row.Equipment_ID);
    if (row.SFRS_ID) sfrsIds.add(row.SFRS_ID);
    return row;
  });
}
