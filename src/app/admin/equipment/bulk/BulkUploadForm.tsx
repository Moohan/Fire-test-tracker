"use client";

import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS } from "@/lib/equipment-import";
import { bulkUploadEquipment } from "./actions";

export default function BulkUploadForm() {
  const [isPending, setIsPending] = useState(false);
  const queryClient = useQueryClient();
  const [results, setResults] = useState<number | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] =
    useState<Awaited<ReturnType<typeof bulkUploadEquipment>>["preview"]>(null);
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsPending(true);
    setResults(null);
    setError(null);
    setWarning(null);

    const formData = new FormData(e.currentTarget);
    const file = formData.get("file");
    if (file instanceof File && file.size > MAX_IMPORT_BYTES) {
      setError("CSV files must be 256 KiB or smaller.");
      setIsPending(false);
      return;
    }
    const confirming = preview !== null;
    formData.set("mode", confirming ? "import" : "preview");
    if (previewToken) formData.set("previewToken", previewToken);
    try {
      const res = await bulkUploadEquipment(formData);
      if (res.error) {
        setError(res.error);
        setPreview(null);
        setPreviewToken(null);
      } else if (confirming) {
        setResults(res.success);
        setWarning(res.warning);
        void queryClient.invalidateQueries({
          queryKey: ["equipment-dashboard"],
        });
        setPreview(null);
        setPreviewToken(null);
      } else {
        setPreview(res.preview);
        setPreviewToken(res.token);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred",
      );
    } finally {
      setIsPending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInputRef.current?.click();
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 bg-sfrs-red/10 text-sfrs-red border border-sfrs-red/20 rounded-md text-sm font-medium">
          {error}
        </div>
      )}

      {results !== null && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-2">
          <p className="font-bold text-slate-900">Upload Complete</p>
          <p className="text-sm text-slate-600">
            Successfully processed {results} items.
          </p>
          {warning && <p className="text-sm text-amber-700">{warning}</p>}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label
            htmlFor="file"
            className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-2"
          >
            Choose CSV File
          </label>
          <div className="flex items-center justify-center w-full">
            <label
              htmlFor="file"
              tabIndex={0}
              onKeyDown={handleKeyDown}
              className="flex flex-col items-center justify-center w-full h-44 border-2 border-slate-300 border-dashed rounded-lg cursor-pointer bg-slate-50 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-sfrs-red focus:border-transparent transition-colors"
            >
              <div className="flex flex-col items-center justify-center pt-5 pb-6">
                <p className="mb-2 text-sm text-slate-500 font-medium">
                  Click to upload or drag and drop
                </p>
                <p className="text-xs text-slate-400">
                  CSV files only · maximum {MAX_IMPORT_ROWS} rows, 256 KiB
                </p>
              </div>
              <input
                id="file"
                name="file"
                type="file"
                accept=".csv"
                className="sr-only"
                required
                ref={fileInputRef}
                disabled={isPending}
                onChange={() => {
                  setPreview(null);
                  setPreviewToken(null);
                  setResults(null);
                  setError(null);
                }}
              />
            </label>
          </div>
        </div>

        {preview && (
          <div className="space-y-2">
            <p className="font-bold">
              Review {preview.length} equipment entries
            </p>
            <p className="text-sm">
              Updates replace generic requirements for frequencies supplied in
              the file. When Named_Tests is present, named tests are replaced or
              cleared. Other frequencies and test history are retained.
            </p>
            <ul className="divide-y max-h-96 overflow-y-auto border rounded">
              {preview.map((item) => (
                <li key={item.id} className="p-3 text-sm">
                  <strong>
                    {item.action}: {item.name}
                  </strong>{" "}
                  ({item.id})<br />
                  {item.location} {item.isGroup ? " · Group" : ""}{" "}
                  {item.provisional ? " · Provisional" : ""}
                  <br />
                  {item.previousName && (
                    <p>
                      Previously: {item.previousName} (local ID:{" "}
                      {item.previousLocalId}; SFRS ID:{" "}
                      {item.previousSfrsId || "none"})
                    </p>
                  )}
                  <p>SFRS ID: {item.sfrsId || "none"}</p>
                  <p>
                    Manufacturer ID:{" "}
                    {item.previousName
                      ? `${item.previousMfrId || "none"} → `
                      : ""}
                    {item.mfrId || "none"}
                  </p>
                  <p>
                    Generic tests:{" "}
                    {item.requirements ||
                      "No changes to test frequencies supplied"}
                  </p>
                  {item.genericRequirementChanges.length > 0 && (
                    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                        Generic schedule before and after
                      </p>
                      <ul className="mt-2 space-y-2">
                        {item.genericRequirementChanges.map((change) => (
                          <li
                            key={change.frequency}
                            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
                          >
                            <span className="font-medium">
                              {change.frequency.charAt(0) +
                                change.frequency.slice(1).toLowerCase()}:
                            </span>
                            <span>
                              {change.before === "NONE" ? "None" : change.before}
                              {" → "}
                              {change.after === "NONE" ? "None" : change.after}
                            </span>
                            {change.before !== "NONE" &&
                              change.after === "NONE" && (
                                <span className="rounded bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">
                                  Clears existing requirement
                                </span>
                              )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p>Named tests: {item.namedRequirements}</p>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setPreviewToken(null);
              }}
              disabled={isPending}
              className="min-h-[44px] min-w-[44px] border rounded px-4"
            >
              Cancel preview
            </button>
          </div>
        )}
        <div className="pt-6 border-t border-slate-100">
          <button
            type="submit"
            disabled={isPending}
            className="w-full bg-sfrs-red text-white font-bold py-4 px-6 rounded-md shadow-lg hover:bg-sfrs-red/90 active:scale-[0.98] transition-all min-h-[44px] disabled:opacity-50"
          >
            {isPending
              ? "Processing..."
              : preview
                ? "Confirm import"
                : "Preview import"}
          </button>
        </div>
      </form>
    </div>
  );
}
