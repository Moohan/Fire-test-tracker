import Papa from "papaparse";
import { z } from "zod";
import { namedRequirementSchema, namedRequirementsSchema } from "./named-tests";

const testType = z.enum(["NONE", "VISUAL", "FUNCTIONAL"]);
const flag = z.enum(["TRUE", "FALSE"]).transform((value) => value === "TRUE");
const rowSchema = z
  .object({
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
  })
  .refine((row) => !row.Is_Group || !row.SFRS_ID, {
    message: "Equipment groups cannot have individual SFRS IDs",
  });

export const namedTestKeySchema = z
  .string()
  .trim()
  .min(1, "test key is required")
  .max(80)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    "test key must start with a letter or number and use letters, numbers, dots, underscores or hyphens",
  )
  .transform((value) => value.toLowerCase());

export const namedImportTestSchema = namedRequirementSchema.extend({
  testKey: namedTestKeySchema,
});

export type NamedImportTest = z.infer<typeof namedImportTestSchema>;
export type ImportRow = z.infer<typeof rowSchema> & {
  Named_Tests?: NamedImportTest[];
};
const frequencies = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;
const columns = [
  "Weekly_Test_Type",
  "Monthly_Test_Type",
  "Quarterly_Test_Type",
  "Annual_Test_Type",
] as const;

export class ImportValidationError extends Error {}

export const MAX_IMPORT_ROWS = 200;
export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_NAMED_TESTS = 40;
export const NAMED_TESTS_HEADER = "Named_Tests";

export function suppliedRequirements(row: ImportRow) {
  return frequencies.flatMap((frequency, i) => {
    const type = row[columns[i]];
    return type === undefined ? [] : [{ frequency, type }];
  });
}

export function importRequirements(row: ImportRow) {
  return suppliedRequirements(row).flatMap(({ frequency, type }) =>
    type === "NONE" ? [] : [{ frequency, type }],
  );
}

export function namedRequirementCreates(tests: NamedImportTest[]) {
  return tests.map(({ testKey, name, instructions, frequency, type }) => ({
    testKey,
    name,
    instructions,
    frequency,
    type,
  }));
}

export function formatNamedTestsPreview(
  named: NamedImportTest[] | undefined,
  existingNamedCount: number,
  creating: boolean,
) {
  if (named === undefined) {
    return creating ? "No named tests supplied" : "Named tests unchanged";
  }
  if (!named.length) {
    return existingNamedCount ? "Clear named tests" : "No named tests";
  }
  const action = existingNamedCount
    ? "Replace named tests"
    : "Create named tests";
  return `${action}: ${named.map((test) => `${test.name} (${test.testKey}, ${test.frequency} ${test.type})`).join("; ")}`;
}

type ImportIdentity = {
  id: string;
  externalId: string;
  sfrsId: string | null;
  removedAt: Date | null;
  isGroup: boolean;
  _count: { individualAssets: number };
};

export function matchImportEquipment<T extends ImportIdentity>(
  row: ImportRow,
  inventory: T[],
): T | undefined {
  const local = inventory.find((item) => item.externalId === row.Equipment_ID);
  const official = row.SFRS_ID
    ? inventory.find((item) => item.sfrsId === row.SFRS_ID)
    : undefined;
  // The legacy importer generated a UUID and stored Equipment_ID in sfrsId.
  // A local match takes precedence over an unrelated official ID.
  const legacy = !local
    ? inventory.find((item) => item.sfrsId === row.Equipment_ID)
    : undefined;
  if (legacy && !row.SFRS_ID) {
    throw new ImportValidationError(
      `Possible legacy ID conflict for ${row.Equipment_ID}; provide the SFRS_ID explicitly.`,
    );
  }
  const legacyMatch =
    legacy &&
    row.SFRS_ID &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      legacy.externalId,
    )
      ? legacy
      : undefined;
  const candidates = [local, official, legacyMatch].filter(
    (item) => item !== undefined,
  );
  if (new Set(candidates.map((item) => item.id)).size > 1) {
    throw new ImportValidationError(`Conflicting IDs for ${row.Equipment_ID}`);
  }
  if (legacy && !legacyMatch && !official) {
    throw new ImportValidationError(
      `Ambiguous official ID for ${row.Equipment_ID}; use a different local ID.`,
    );
  }
  const existing = candidates[0];
  if (existing?.removedAt)
    throw new ImportValidationError(`Retired equipment: ${row.Equipment_ID}`);
  if (existing?._count.individualAssets) {
    throw new ImportValidationError(
      `Cannot import a source group with replacement assets: ${row.Equipment_ID}`,
    );
  }
  if (
    (row.Is_Group ?? existing?.isGroup) &&
    (row.SFRS_ID || existing?.sfrsId)
  ) {
    throw new ImportValidationError(
      `Group cannot have an individual SFRS ID: ${row.Equipment_ID}`,
    );
  }
  return existing;
}

function issueText(error: z.ZodError) {
  return error.issues
    .map((issue) => `${issue.path.join(".")} ${issue.message}`.trim())
    .join("; ");
}

export function parseNamedTests(
  value: string,
  rowNumber: number,
): NamedImportTest[] {
  const trimmed = value.trim();
  if (!trimmed || trimmed.toUpperCase() === "NONE") return [];
  const entries = trimmed.split(";").map((entry) => entry.trim());
  if (entries.some((entry) => !entry)) {
    throw new ImportValidationError(
      `Row ${rowNumber}: Named_Tests contains an empty entry`,
    );
  }
  if (entries.length > MAX_NAMED_TESTS) {
    throw new ImportValidationError(
      `Row ${rowNumber}: Named_Tests supports at most ${MAX_NAMED_TESTS} named tests`,
    );
  }
  const parsed = entries.map((entry, index) => {
    const parts = entry.split("|").map((part) => part.trim());
    if (parts.length !== 4 && parts.length !== 5) {
      throw new ImportValidationError(
        `Row ${rowNumber}: Named_Tests entry ${index + 1} must use testKey|Test Name|FREQUENCY|TYPE`,
      );
    }
    const [testKey, name, frequency, type, instructions = ""] = parts;
    if (!testKey)
      throw new ImportValidationError(
        `Row ${rowNumber}: Named_Tests entry ${index + 1} has an empty test key`,
      );
    if (!name)
      throw new ImportValidationError(
        `Row ${rowNumber}: Named_Tests entry ${index + 1} has an empty test name`,
      );
    const result = namedImportTestSchema.safeParse({
      testKey,
      name,
      frequency: frequency.toUpperCase(),
      type: type.toUpperCase(),
      instructions,
    });
    if (!result.success) {
      throw new ImportValidationError(
        `Row ${rowNumber}: Named_Tests entry ${index + 1}: ${issueText(result.error)}`,
      );
    }
    return result.data;
  });
  const keys = new Set<string>();
  parsed.forEach((test) => {
    const key = test.testKey.toLowerCase();
    if (keys.has(key)) {
      throw new ImportValidationError(
        `Row ${rowNumber}: Duplicate named test key ${test.testKey}`,
      );
    }
    keys.add(key);
  });
  const namedCheck = namedRequirementsSchema.safeParse(parsed);
  if (!namedCheck.success) {
    throw new ImportValidationError(
      `Row ${rowNumber}: ${namedCheck.error.issues[0]?.message || "Invalid named tests"}`,
    );
  }
  return parsed;
}

export function parseEquipmentCSV(csv: string): ImportRow[] {
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
  });
  if (parsed.errors.length)
    throw new ImportValidationError(
      "CSV parsing error: " + parsed.errors[0].message,
    );
  if (!parsed.data.length)
    throw new ImportValidationError("No equipment rows found.");
  if (parsed.data.length > MAX_IMPORT_ROWS)
    throw new ImportValidationError(
      `Import at most ${MAX_IMPORT_ROWS} equipment rows at a time.`,
    );
  const hasNamedTests = (parsed.meta.fields ?? []).includes(NAMED_TESTS_HEADER);
  const externalIds = new Set<string>();
  const sfrsIds = new Set<string>();
  const namedKeys = new Map<string, string>();
  return parsed.data.map((raw, i) => {
    const normalized = Object.fromEntries(
      Object.entries(raw).map(([key, value]) => {
        const trimmed = value?.trim();
        return [
          key,
          key.endsWith("_Test_Type")
            ? (trimmed || "NONE").toUpperCase()
            : key === "Is_Group" || key === "Requirements_Provisional"
              ? trimmed?.toUpperCase() || undefined
              : trimmed,
        ];
      }),
    );
    const result = rowSchema.safeParse(normalized);
    if (!result.success)
      throw new ImportValidationError(
        `Row ${i + 2}: ${issueText(result.error)}`,
      );
    const row: ImportRow = result.data;
    if (hasNamedTests) {
      row.Named_Tests = parseNamedTests(
        String(normalized[NAMED_TESTS_HEADER] ?? ""),
        i + 2,
      );
    }
    if (externalIds.has(row.Equipment_ID))
      throw new ImportValidationError(
        `Duplicate Equipment_ID: ${row.Equipment_ID}`,
      );
    if (row.SFRS_ID && sfrsIds.has(row.SFRS_ID))
      throw new ImportValidationError(`Duplicate SFRS_ID: ${row.SFRS_ID}`);
    for (const test of row.Named_Tests ?? []) {
      const previous = namedKeys.get(test.testKey.toLowerCase());
      if (previous) {
        throw new ImportValidationError(
          `Duplicate named test key ${test.testKey} for ${previous} and ${row.Equipment_ID}`,
        );
      }
      namedKeys.set(test.testKey.toLowerCase(), row.Equipment_ID);
    }
    externalIds.add(row.Equipment_ID);
    if (row.SFRS_ID) sfrsIds.add(row.SFRS_ID);
    return row;
  });
}
