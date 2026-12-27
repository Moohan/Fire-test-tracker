import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import BulkUploadForm from "./BulkUploadForm";

export default async function BulkUploadPage() {
  const session = await getServerSession(authOptions);

  if (!session || !["ADMIN", "WC", "CC"].includes(session.user.role)) {
    redirect("/");
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <header className="mb-6">
        <Link
          href="/admin/equipment"
          className="text-sm text-sfrs-red hover:underline mb-1 inline-flex items-center min-h-[44px] min-w-[44px]"
        >
          ← Back to Admin
        </Link>
        <h1 className="text-3xl font-bold text-slate-900 leading-tight">
          Bulk Upload Equipment
        </h1>
        <p className="text-slate-500 mt-1">
          Preview a CSV file before adding or updating equipment. SFRS IDs are
          optional and separate from local IDs.
        </p>
      </header>

      <div className="bg-white shadow-sm border border-slate-200 rounded-lg p-6">
        <BulkUploadForm />
      </div>

      <div className="mt-8 bg-slate-50 rounded-lg p-6 border border-slate-200">
        <h2 className="text-lg font-bold text-slate-900 mb-2">
          CSV Format Requirements
        </h2>
        <p className="text-sm text-slate-600 mb-4">
          Use the synthetic example template and the import notes below. Imports
          are limited to 200 rows and 256 KiB.
        </p>
        <p className="mb-4">
          <a
            href="/examples/equipment-import-template.csv"
            download="equipment-import-template.csv"
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            Download synthetic example CSV
          </a>
        </p>
        <ul className="list-disc list-inside text-sm text-slate-600 space-y-1 font-mono bg-white p-4 rounded border">
          <li>Equipment_ID (Required, stable local import ID)</li>
          <li>Name (Required)</li>
          <li>Location (Optional)</li>
          <li>SFRS_ID (Optional)</li>
          <li>Manufacturer_ID (Optional)</li>
          <li>Is_Group (Optional: TRUE/FALSE)</li>
          <li>Requirements_Provisional (Optional: TRUE/FALSE)</li>
          <li>Weekly_Test_Type (Optional: VISUAL/FUNCTIONAL/NONE)</li>
          <li>Monthly_Test_Type (Optional: VISUAL/FUNCTIONAL/NONE)</li>
          <li>Quarterly_Test_Type (Optional: VISUAL/FUNCTIONAL/NONE)</li>
          <li>Annual_Test_Type (Optional: VISUAL/FUNCTIONAL/NONE)</li>
          <li>
            Named_Tests (Optional: testKey|Test Name|FREQUENCY|TYPE entries
            separated by ;)
          </li>
        </ul>
        <div className="mt-4 space-y-2 text-sm text-slate-600">
          <p>
            Match existing equipment by Equipment_ID first, then by SFRS_ID.
            Re-importing the same Equipment_ID updates that record.
          </p>
          <p>
            If a frequency or Named_Tests column is absent, existing values stay
            unchanged. A blank frequency cell, or Named_Tests left blank or set
            to NONE, clears that schedule.
          </p>
          <p>
            Named_Tests entries use WEEKLY, MONTHLY, QUARTERLY or ANNUAL, and
            VISUAL or FUNCTIONAL. Quote the cell when it contains commas or
            semicolons.
          </p>
        </div>
      </div>
    </div>
  );
}
