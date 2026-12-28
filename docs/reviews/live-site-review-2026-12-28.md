# Live site review and recommendations

**Review date:** 28 December 2026  
**Application:** [SFRS Equipment Testing Tracker](https://fire-test-tracker.onrender.com)  
**Repository:** [Moohan/Fire-test-tracker](https://github.com/Moohan/Fire-test-tracker)  
**Review type:** Authenticated, browser-based exploratory review  
**Account used:** Synthetic administrator account

## Executive summary

The Render deployment was available after its initial cold start and the authenticated application could be navigated. The main dashboard, equipment administration, test logging, after-use checks, audit history, user management, CSV import and reporting pages all rendered and exposed their expected controls.

This was a review of the live interface, not a complete acceptance test. I inspected page content and some reversible UI state such as filters and selections. I did not intentionally submit a test result, confirm an after-use check, import equipment, change a user or delete a record. Successful exports, file uploads, offline queueing and sync were not verified.

One unexpected data-state change needs investigation before further live testing: a weekly PASS record appeared in the audit history during the review, and the dashboard changed from 0/2 to 1/2 recurring requirements passed. The exact cause is unknown. Treat the demo dataset as potentially contaminated until the record and its origin have been checked.

The recommendations below are prioritised for a follow-up agent. No application code was changed as part of this review.

## Review method and limitations

- The live Render site initially returned HTTP 503 while the service was waking up. Retrying after startup succeeded.
- The credentials-based login was used to access the synthetic administrator account.
- The administrator dashboard and linked pages were inspected in a browser.
- Dashboard locker filtering and the needs-attention filter were exercised. Reports equipment selection was changed and cleared. The after-use form was taken as far as its review/confirmation step, but the final confirmation was not activated.
- Add/edit equipment forms and the log-test form were inspected without intentionally saving.
- The audit-history DELETE controls, user reset/delete controls, equipment update/delete controls and CSV import controls were not activated.
- This review did not inspect server logs, database rows, network request payloads or browser console output. It therefore cannot identify the cause of the unexpected PASS entry or establish whether a backend/API defect exists.
- The browser-based review did not verify actual offline operation or successful download/upload contents.

The repository README describes this as a prototype and says it is not an approved operational record or replacement for service procedures. Continue to use synthetic data only.

## Pages and behaviour inspected

| Area | What was visible | Review result |
| --- | --- | --- |
| Login and session | Credentials login; credentials provider advertised by the auth endpoint; unauthenticated session returned empty | Login worked with the supplied demo administrator credentials |
| Dashboard | Equipment grouped by locker; overdue indicator; recurring requirements; locker selector; needs-attention filter; bulk weekly sign-off disclosure; links to reports, management, after-use check and log test | Rendered and navigation worked. A later state showed one of two recurring requirements passed; see finding F-01 |
| Manage equipment | Equipment list; add/edit forms; status, location, IDs, group/provisional flags, expiry/removal dates, procedure file, recurring schedules and named tests | Forms rendered. No save/update/delete was intentionally submitted |
| Log test | Acceptance, after-use, monthly, quarterly, commencement-of-duty, weekly, annual and OIC test-code choices; PASS/FAIL; optional notes; confirm action; expired/removed action | Form rendered. Result was not intentionally confirmed |
| After-use check | Equipment search, locker filter, optional incident/drill reference, equipment selection, PASS/FAIL, notes and a review step | Form and review step rendered. Final “Confirm and record” action was not activated |
| Audit history | Filters for equipment, user and result; date, equipment, user, type, result and notes columns; per-row DELETE action | Existing entry and filters rendered. Delete was not activated |
| User management | Seeded administrator and user accounts; reset-password controls; delete controls for non-admin accounts | Page rendered. No account action was submitted |
| Bulk upload | CSV-only picker; stated limit of 200 rows / 256 KiB; preview action; synthetic example CSV; column/import semantics | Page and instructions rendered. No file was uploaded and no import was run |
| Reports | Date range, equipment search/selection, CSV download and PDF ZIP download | Controls rendered. Downloads were not exercised |

The PWA manifest was available and identified the application as an installable SFRS Equipment Testing Tracker. The `/offline` path returned 404 during the public endpoint check. That response alone does not establish that offline support is broken; the configured service-worker fallback may use a different route. Offline behaviour remains unverified.

## Findings and recommendations

### F-01 — Unexpected test record appeared during the review

**Priority: High — investigate before further live testing**

The dashboard initially displayed:

- 0 of 2 recurring requirements passed.
- 1 of 1 equipment records needing attention.
- Weekly visual: never tested.
- Monthly functional: never tested.

Later in the same review, the dashboard displayed:

- 1 of 2 recurring requirements passed.
- Weekly visual: PASS dated 28/12/2026, attributed to the administrator.
- Monthly functional: never tested.

The audit history showed a corresponding row:

- Date: 28/12/2026 16:33
- Equipment: Standard Hydrant Key
- User: admin
- Type: W
- Result: PASS
- Notes: none

This record was not an intended part of the review. Its origin is unknown: the browser interaction sequence, an earlier seeded/demo action, or another concurrent action could have contributed. The observation is a state change during the review, not proof of a particular code defect or a definitive attribution to the browser.

**Recommended work:**

1. Check the audit row against the database and server logs, including its creation timestamp and request path, if available.
2. Establish whether any navigation, page mount, keyboard interaction or form default can submit a result without an explicit user action.
3. Confirm that result-writing endpoints are only called from an explicit, deliberate confirmation action.
4. Add regression tests proving that opening pages, changing filters, selecting equipment and navigating between routes do not create test logs.
5. Restore the demo database to a known synthetic baseline after preserving enough evidence to investigate this record. Do not simply delete the row through the UI before understanding the cause.

### F-02 — Audit-history deletion is a high-consequence action

**Priority: High**

Each audit-history row exposes a DELETE button directly in the table. The project specification permits administrator deletion in exceptional circumstances, but also specifies secondary audit tracking of deletion events.

**Recommended work:**

- Require a confirmation step that identifies the equipment, date, test type and result being deleted.
- Require an explicit reason for the correction.
- Ensure deletion creates a durable, separately recorded audit event containing the actor, target, timestamp and reason.
- Verify that deleted entries are excluded from compliance calculations and ordinary history views, while the deletion event remains available to authorised reviewers.
- Add tests for authorisation, confirmation, deletion audit events and the resulting compliance calculation.

Do not remove the intended administrator correction capability without checking the project specification; the issue is the safeguard and auditability around it.

### F-03 — Make the relationship between requirement counts and overall status clear

**Priority: Medium — verify calculation and presentation**

The later dashboard showed 1 of 2 recurring requirements passed while the equipment still displayed OVERDUE. Given that the monthly functional requirement remained untested, this may be the correct outcome. The interface should make the reason immediately understandable.

**Recommended work:**

- Show the status of each requirement and the reason the overall equipment status is overdue.
- Make it clear that a passed weekly check does not satisfy an outstanding monthly check.
- Verify the specified rules for Functional satisfying Visual, Acceptance satisfying scheduled requirements, and the current/previous testing-window indicators.
- Test period boundaries, overdue transitions, failures, off-the-run equipment and acceptance tests that return equipment to the run.
- Ensure summary counts use the same underlying compliance calculation as the individual equipment cards.

This is a clarity and verification finding, not a confirmed compliance-calculation bug.

### F-04 — Make destructive CSV import semantics prominent in the preview

**Priority: Medium**

The bulk-upload page documents important partial-update behaviour:

- An absent frequency or named-test column preserves the existing schedule.
- A present but blank cell clears that schedule.
- Re-importing an existing `Equipment_ID` updates that record.

These semantics are useful, but blank cells can remove configured testing requirements.

**Recommended work:**

- Show a before/after preview for each matched record, including schedules that will be cleared.
- Highlight blank cells that will remove existing weekly, monthly, quarterly, annual or named-test requirements.
- Require a clear confirmation when an import clears schedules or otherwise removes existing configuration.
- Test absent columns, explicit blanks, duplicate IDs, matching by local ID/SFRS ID, and re-import idempotency.

Keep the current documented matching and partial-update behaviour unless a deliberate specification change is agreed.

### F-05 — Check the equipment form against the project specification

**Priority: Medium — resolve specification mismatch**

The project specification lists Category as an equipment field. The live add/edit forms inspected exposed name, SFRS ID, manufacturer ID, location and other operational fields, but no Category control was visible. The current equipment-import documentation/template also needs to be checked against the specification.

**Recommended work:**

- Determine whether Category is still a required field or has been intentionally superseded by named tests, equipment groups or another classification.
- If it remains required, add it consistently to the database model, create/edit forms, import/export paths and tests.
- If it is obsolete, update the specification and related documentation so the intended data model is unambiguous.

### F-06 — Verify role-based access and administrative permissions

**Priority: Medium**

The user-management page showed administrator and non-administrator accounts, with password-reset controls and delete controls. This review used only the administrator account; it did not test the permissions of firefighter or crew-commander accounts.

**Recommended work:**

- Verify access to admin pages and mutation APIs as a standard user.
- Verify the intended permissions for each role, including test logging, equipment management, user management and audit deletion.
- Check that hiding a link in the UI is not the only protection; server-side handlers must enforce authorisation.
- Add positive and negative permission tests for both pages and API routes.

### F-07 — Validate offline behaviour end to end

**Priority: Medium**

The app is described as an offline-capable PWA with locally queued test logs. The manifest was reachable, but offline operation was not tested. The `/offline` URL returned 404, which is inconclusive on its own.

**Recommended work:**

- Identify the actual service-worker fallback route and confirm that the required dashboard and test screens are cached.
- Test opening the app offline after a successful online visit.
- Queue a synthetic test while offline, reconnect, and verify it syncs exactly once.
- Test duplicate prevention, failed sync/retry, authentication expiry, app reload and conflict handling.
- Confirm that queued entries visibly distinguish pending, synced and failed states.
- Test procedure/EIC access offline if that remains a requirement.

### F-08 — Complete report and file workflow testing

**Priority: Low to Medium**

The report page exposed date-range and equipment selection with CSV and PDF ZIP actions. Bulk upload exposed file selection and preview. Neither download nor upload was exercised.

**Recommended work:**

- Verify CSV contents, date boundaries, selected-equipment filtering and empty-result behaviour.
- Verify PDF ZIP generation, filenames, record formatting and multi-record exports.
- Verify malformed, oversized and unsupported CSV files produce useful validation errors.
- Verify upload previews do not mutate data and that a confirmed import is atomic or reports partial failures clearly.

## Suggested follow-up test plan

Use a disposable database reset to a known synthetic fixture. Do not use genuine station inventory or operational test records.

1. **Baseline and navigation:** record the initial dashboard counts and audit rows; open every main route, switch filters and navigate back and forth; assert that no records or audit events are created.
2. **Recurring tests:** exercise PASS and FAIL for every configured frequency/type; test Functional/Visual implications, current and previous windows, boundary dates and overall status.
3. **Off-the-run lifecycle:** fail an item, confirm it becomes off the run, verify ordinary tests do not return it to service, then verify the required Acceptance workflow.
4. **After-use:** verify pass and fail, optional incident reference, notes, confirmation/back behaviour and the effect of failure on equipment status without changing recurring test history.
5. **Bulk weekly sign-off:** test eligible and ineligible items, mixed outcomes, confirmation, attribution and duplicate prevention.
6. **Equipment configuration/import:** test create/edit, provisional schedules, named tests, group records, procedure attachments, expiry/removal and the CSV cases in F-04/F-05.
7. **Audit and permissions:** test filters, authorised deletion with a reason and a secondary audit event, and denied actions for non-admin accounts.
8. **Reports:** verify CSV and PDF ZIP contents against known fixture records and date ranges.
9. **Offline:** test queue creation, persistence, reconnect/replay, retry and exactly-once behaviour.
10. **Deployment/data lifecycle:** confirm the demo reset process, backup/ephemeral-storage assumptions and safe rotation of shared demo credentials.

## Overall assessment

The live app is navigable and the major application areas are present. The review did not establish that the critical recording, compliance, administrative, export or offline workflows are correct. The unexplained PASS entry is the first issue to investigate; after that, the highest-value work is audit safeguards, compliance-rule verification, role enforcement and offline queue testing.

This document records observations and recommended follow-up work. It does not approve the application for operational use.
