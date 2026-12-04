"use client";

import { useRef, useState, useTransition } from "react";
import type { NamedRequirement } from "@/lib/named-tests";
import { useQueryClient } from "@tanstack/react-query";
import { saveEquipment, deleteEquipment, splitEquipmentGroup } from "../actions";
import { Equipment } from "@/types/equipment";
import { useRouter } from "next/navigation";
import { ALLOWED_LOCATIONS } from "@/lib/constants";

interface EquipmentFormProps {
  initialData?: Equipment;
}

export function EquipmentForm({ initialData }: EquipmentFormProps) {
  const [isPending, startTransition] = useTransition();
  const [isDeleting, startDeletingTransition] = useTransition();
  const router = useRouter();
  const queryClient = useQueryClient();

  const frequencies = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;
  const [named, setNamed] = useState<(NamedRequirement & { rowId: string })[]>(() =>
    (initialData?.requirements ?? []).filter((r) => r.testKey).map((r) => ({
      rowId: r.id, name: r.name || "", instructions: r.instructions || "", frequency: r.frequency,
      type: r.type === "VISUAL" ? "VISUAL" : "FUNCTIONAL",
    })),
  );
  const nextRowId = useRef(0);
  const updateNamed = (rowId: string, changes: Partial<NamedRequirement>) =>
    setNamed((rows) => rows.map((row) => row.rowId === rowId ? { ...row, ...changes } : row));

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    formData.set("namedRequirements", JSON.stringify(named));
    if (initialData) formData.set("requirementSnapshot", JSON.stringify((initialData.requirements ?? []).map((r) => r.id).sort()));
    startTransition(async () => {
      try {
        const result = await saveEquipment(formData, initialData?.id);
        if (result.success) {
          void queryClient.invalidateQueries({ queryKey: ["equipment-dashboard"] });
          router.push("/admin/equipment");
          router.refresh();
        }
      } catch (error: unknown) {
        alert(error instanceof Error ? error.message : "An error occurred");
      }
    });
  };

  const handleSplit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!initialData?.id || !confirm("Replace the whole group with these individual assets? Group history stays separate; reattach any procedure files to the new assets.")) return;
    const ids = String(new FormData(e.currentTarget).get("assetIds") || "");
    startTransition(async () => {
      try {
        await splitEquipmentGroup(initialData.id, ids);
        void queryClient.invalidateQueries({ queryKey: ["equipment-dashboard"] });
        router.push("/admin/equipment");
        router.refresh();
      } catch (error: unknown) {
        alert(error instanceof Error ? error.message : "Unable to split group");
      }
    });
  };

  const handleDelete = async () => {
    if (!initialData?.id) return;
    if (
      !confirm(
        "Are you sure you want to delete this equipment? This will also delete all associated test logs.",
      )
    )
      return;

    startDeletingTransition(async () => {
      try {
        const result = await deleteEquipment(initialData.id);
        if (result.success) {
          void queryClient.invalidateQueries({ queryKey: ["equipment-dashboard"] });
          router.push("/admin/equipment");
          router.refresh();
        }
      } catch (error: unknown) {
        alert(error instanceof Error ? error.message : "An error occurred");
      }
    });
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label
              htmlFor="name"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Equipment Name
            </label>
            <input
              type="text"
              name="name"
              id="name"
              required
              defaultValue={initialData?.name}
              className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px]"
            />
          </div>

          <div>
            <label
              htmlFor="sfrsId"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              SFRS ID
            </label>
            <input
              type="text"
              name="sfrsId"
              id="sfrsId"
              defaultValue={initialData?.sfrsId || ""}
              className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px]"
            />
          </div>

          <div>
            <label
              htmlFor="mfrId"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Manufacturer Serial No. (Mfr ID)
            </label>
            <input
              type="text"
              name="mfrId"
              id="mfrId"
              defaultValue={initialData?.mfrId || ""}
              className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px]"
            />
          </div>

          <div>
            <label
              htmlFor="location"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Location
            </label>
            <input
              name="location"
              id="location"
              list="equipment-locations"
              defaultValue={initialData?.location || ""}
              className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px]"
            />
            <datalist id="equipment-locations">
              {ALLOWED_LOCATIONS.map((loc) => <option key={loc} value={loc} />)}
            </datalist>
          </div>

          <label className="flex items-center gap-3 min-h-[44px]">
            <input type="checkbox" name="isGroup" value="true" defaultChecked={initialData?.isGroup} />
            Equipment group (rather than individual asset)
          </label>
          <label className="flex items-center gap-3 min-h-[44px]">
            <input type="checkbox" name="requirementsProvisional" value="true" defaultChecked={initialData?.requirementsProvisional} />
            Testing requirements provisional — not verified against SFRS instructions
          </label>
          {initialData?.sourceGroupId && (
            <p className="text-sm">Created from a group. <a className="inline-flex items-center min-h-[44px] min-w-[44px] px-2 underline" href={`/admin/equipment/${initialData.sourceGroupId}`}>View original group</a>.</p>
          )}

          {initialData && (
            <div>
              <label
                htmlFor="status"
                className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
              >
                Status
              </label>
              <select
                name="status"
                id="status"
                defaultValue={initialData?.status || "ON_RUN"}
                className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px] bg-white"
              >
                <option value="ON_RUN">On the Run</option>
                <option value="OFF_RUN">Off the Run</option>
              </select>
            </div>
          )}

          <div className="flex items-center space-x-3 pt-6">
            <input
              type="checkbox"
              name="trackHours"
              id="trackHours"
              value="true"
              defaultChecked={initialData?.trackHours}
              className="h-5 w-5 text-sfrs-red border-slate-300 rounded"
            />
            <label
              htmlFor="trackHours"
              className="text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Track Actions/Hours Used
            </label>
          </div>

          <div>
            <label
              htmlFor="expiryDate"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Expiry / Removal Date
            </label>
            <input
              type="date"
              name="expiryDate"
              id="expiryDate"
              defaultValue={
                initialData?.expiryDate
                  ? new Date(initialData.expiryDate).toISOString().split("T")[0]
                  : ""
              }
              className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px]"
            />
          </div>

          <div className="flex items-center space-x-3 pt-6">
            <input
              type="checkbox"
              name="statutoryExamination"
              id="statutoryExamination"
              value="true"
              defaultChecked={initialData?.statutoryExamination}
              className="h-5 w-5 text-sfrs-red border-slate-300 rounded"
            />
            <label
              htmlFor="statutoryExamination"
              className="text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Subject to statutory / external examination
            </label>
          </div>

          <div>
            <label
              htmlFor="removedAt"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Removed from Service Date
            </label>
            <input
              type="date"
              name="removedAt"
              id="removedAt"
              defaultValue={
                initialData?.removedAt
                  ? new Date(initialData.removedAt).toISOString().split("T")[0]
                  : ""
              }
              className="mt-1 block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px]"
            />
          </div>

          <div>
            <label
              htmlFor="procedureFile"
              className="block text-sm font-medium text-slate-700 uppercase tracking-wider"
            >
              Procedure File (PDF, PNG or JPEG)
            </label>
            <input
              type="file"
              name="procedureFile"
              id="procedureFile"
              accept=".pdf,.png,.jpg,.jpeg"
              className="mt-1 block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100 min-h-[44px]"
            />
            {initialData?.procedurePath && (
              <div className="mt-2 text-sm text-slate-500">
                Current:{" "}
                <a
                  href={initialData.procedurePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sfrs-red font-bold hover:underline"
                >
                  View File
                </a>
                <input
                  type="hidden"
                  name="currentProcedurePath"
                  value={initialData.procedurePath}
                />
              </div>
            )}
          </div>
        </div>

        <div className="mt-8">
          <h3 className="text-lg font-bold text-slate-900 mb-4 uppercase tracking-wider border-b pb-2">
            Test Requirements
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {frequencies.map((freq) => {
              const req = initialData?.requirements?.find(
                (r) => r.frequency === freq && !r.testKey,
              );
              return (
                <div key={freq}>
                  <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-tighter">
                    {freq}
                  </label>
                  <select
                    name={`req_${freq}`}
                    defaultValue={req?.type || "NONE"}
                    className="block w-full border border-slate-300 rounded-md shadow-sm p-3 min-h-[44px] bg-white"
                  >
                    <option value="NONE">None</option>
                    <option value="VISUAL">Visual</option>
                    <option value="FUNCTIONAL">Functional</option>
                  </select>
                </div>
              );
            })}
          </div>
        </div>

        <section className="space-y-3 border-t pt-4">
          <h3 className="font-bold">Named tests</h3>
          <p className="text-sm text-slate-600">Add separate recurring procedures. Only a recorded pass for the exact named test counts towards it. Editing its name, instructions, frequency or type requires a fresh test.</p>
          {named.map((row, index) => (
            <fieldset key={row.rowId} className="space-y-2 border rounded p-3">
              <legend className="font-medium">Named test {index + 1}</legend>
              <label className="block text-sm" htmlFor={`name-${row.rowId}`}>Test name</label>
              <input id={`name-${row.rowId}`} value={row.name} required maxLength={120} onChange={(e) => updateNamed(row.rowId, { name: e.target.value })} className="w-full border rounded p-3 min-h-[44px]" />
              <label className="block text-sm" htmlFor={`frequency-${row.rowId}`}>Frequency</label>
              <select id={`frequency-${row.rowId}`} value={row.frequency} onChange={(e) => updateNamed(row.rowId, { frequency: e.target.value as NamedRequirement["frequency"] })} className="w-full border rounded p-3 min-h-[44px]">
                {frequencies.map((frequency) => <option key={frequency} value={frequency}>{frequency}</option>)}
              </select>
              <label className="block text-sm" htmlFor={`type-${row.rowId}`}>Test type</label>
              <select id={`type-${row.rowId}`} value={row.type} onChange={(e) => updateNamed(row.rowId, { type: e.target.value as NamedRequirement["type"] })} className="w-full border rounded p-3 min-h-[44px]">
                <option value="VISUAL">Visual</option><option value="FUNCTIONAL">Functional</option>
              </select>
              <label className="block text-sm" htmlFor={`instructions-${row.rowId}`}>Instructions</label>
              <textarea id={`instructions-${row.rowId}`} value={row.instructions} maxLength={2000} onChange={(e) => updateNamed(row.rowId, { instructions: e.target.value })} className="w-full border rounded p-3 min-h-[44px]" />
              <button type="button" disabled={isPending} onClick={() => setNamed((rows) => rows.filter((r) => r.rowId !== row.rowId))} className="border rounded px-3 min-h-[44px]">Remove named test</button>
            </fieldset>
          ))}
          <button type="button" disabled={named.length >= 40 || isPending} onClick={() => { const rowId = `new-${nextRowId.current++}`; setNamed((rows) => [...rows, { rowId, name: "", instructions: "", frequency: "WEEKLY", type: "VISUAL" }]); }} className="border rounded px-3 min-h-[44px]">Add named test</button>
        </section>

        <div className="pt-6">
          <button
            type="submit"
            disabled={isPending || isDeleting}
            className="w-full inline-flex justify-center py-4 px-4 border border-transparent shadow-lg text-base font-bold rounded-md text-white bg-sfrs-red hover:bg-sfrs-red/90 focus:outline-none disabled:opacity-50 min-h-[56px] uppercase tracking-wider transition-all active:scale-[0.98]"
          >
            {isPending
              ? "Saving..."
              : initialData
                ? "Update Equipment"
                : "Create Equipment"}
          </button>
        </div>
      </form>

      {initialData?.isGroup && !initialData.removedAt && initialData.status === "ON_RUN" && (
        <form onSubmit={handleSplit} className="space-y-3 border-t pt-4">
          <h3 className="font-bold">Split group into individual assets</h3>
          <p className="text-sm">Enter every replacement asset&apos;s SFRS ID, one per line. The original group will be retired with its history intact. New assets inherit testing requirements, not test results. Attach procedure files separately.</p>
          <label htmlFor="assetIds">SFRS IDs</label>
          <textarea id="assetIds" name="assetIds" required rows={4} className="block w-full border rounded p-3" />
          <button type="submit" disabled={isPending || isDeleting} className="min-h-[44px] border rounded px-4">Split and retire group</button>
        </form>
      )}

      {initialData && (
        <div className="pt-4 border-t border-slate-200">
          <button
            type="button"
            onClick={handleDelete}
            disabled={isPending || isDeleting}
            className="w-full inline-flex justify-center py-3 px-4 border border-slate-300 shadow-sm text-sm font-bold rounded-md text-sfrs-red bg-white hover:bg-sfrs-red/10 focus:outline-none disabled:opacity-50 min-h-[48px] uppercase tracking-wider transition-colors"
          >
            {isDeleting ? "Deleting..." : "Delete Equipment"}
          </button>
        </div>
      )}
    </div>
  );
}
