# Equipment CSV import

Administrators can preview and import equipment from `/admin/equipment/bulk`. Use only synthetic data in this repository. The committed example is [`docs/examples/equipment-import-template.csv`](examples/equipment-import-template.csv); the same file is downloadable from the bulk upload page.

Imports are limited to **200 equipment rows** and **256 KiB**. Preview the file, then confirm. Confirmation is rejected if the file or the matched equipment records change after preview.

## Columns

| Column | Required | Notes |
| --- | --- | --- |
| `Equipment_ID` | Yes | Stable local import ID. Used first when matching existing equipment. |
| `Name` | Yes | Display name. |
| `Location` | No | Locker or storage label. |
| `SFRS_ID` | No | Official ID, stored separately from `Equipment_ID`. Leave blank for groups. |
| `Manufacturer_ID` | No | Optional manufacturer reference. |
| `Is_Group` | No | `TRUE` or `FALSE`. Groups cannot have an individual `SFRS_ID`. |
| `Requirements_Provisional` | No | `TRUE` or `FALSE`. Marks schedules that still need checking against current instructions. |
| `Weekly_Test_Type` | No | Generic weekly check: `VISUAL`, `FUNCTIONAL`, or `NONE`. |
| `Monthly_Test_Type` | No | Generic monthly check. |
| `Quarterly_Test_Type` | No | Generic quarterly check. |
| `Annual_Test_Type` | No | Generic annual check. |
| `Named_Tests` | No | Named recurring tests. See below. |

## Matching and idempotency

- A row matches existing equipment by `Equipment_ID` first.
- If there is no local match, the importer can match `SFRS_ID`.
- Re-importing the same `Equipment_ID` updates that record instead of creating a duplicate.
- Duplicate `Equipment_ID` or `SFRS_ID` values in one file are rejected.
- Retired equipment and split source groups cannot be imported.

## Absent columns and explicit blanks

Frequency columns and `Named_Tests` use the same partial-update rule:

- **Column absent:** existing values for that schedule stay unchanged.
- **Column present and blank:** that schedule is cleared. For generic frequencies, a blank cell is treated as `NONE`. For `Named_Tests`, a blank cell or the value `NONE` clears named tests.
- **Column present with values:** those values replace the matching schedule.

Generic frequency updates only replace unnamed requirements (`testKey` empty) for the frequencies supplied in the file. Named-test updates only replace named requirements (`testKey` set). Test history is retained.

## Named_Tests syntax

Each named test is:

```text
testKey|Test Name|FREQUENCY|TYPE
```

or, with optional instructions:

```text
testKey|Test Name|FREQUENCY|TYPE|Instructions
```

Separate multiple tests with `;`. Quote the CSV cell.

Example:

```text
ba-visual|Visual inspection|WEEKLY|VISUAL;ba-seal|Cylinder seal check|MONTHLY|FUNCTIONAL
```

Rules:

- `testKey` is required, unique, at most 80 characters, and must start with a letter or number. It may then use letters, numbers, dots, underscores or hyphens. Keys are stored in lowercase.
- `Test Name` is required and limited to 120 characters.
- `FREQUENCY` must be `WEEKLY`, `MONTHLY`, `QUARTERLY` or `ANNUAL`.
- `TYPE` must be `VISUAL` or `FUNCTIONAL`.
- Instructions are optional and limited to 2000 characters.
- A row may contain at most 40 named tests.
- Duplicate `testKey` values in a row or file are rejected.
- Duplicate names at the same frequency are rejected.
- `|` and `;` cannot appear inside a field.

Keep the same `testKey` when re-importing an unchanged named test so later imports stay aligned with that identity. If the name, instructions, frequency or type changes, use a new `testKey` so earlier passes do not count towards the revised check.

## Example rows in the synthetic template

The example file covers:

- Individual equipment with generic weekly and monthly frequencies.
- Individual BA, pump and ladder records with more than one named recurring test.
- A provisional equipment group (`Is_Group=TRUE`, `Requirements_Provisional=TRUE`, blank `SFRS_ID`).
