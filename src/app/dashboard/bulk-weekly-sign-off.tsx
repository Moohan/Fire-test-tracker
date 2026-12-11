import { useState } from "react";
import { maxBulkWeeklyItems } from "@/lib/bulk-weekly";

type Choice = { id: string; label: string; windowId: string };
type Row = { equipmentId: string; label: string; choices: Choice[] };

export function BulkWeeklySignOff({ rows, online, refresh }: {
  rows: Row[];
  online: boolean;
  refresh: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [review, setReview] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const selected = rows.flatMap((row) => {
    const choice = row.choices.find((option) => option.id === choices[row.equipmentId]);
    return choice ? [{ row, choice }] : [];
  });
  const valid = selected.length > 0 && selected.length <= maxBulkWeeklyItems
    && selected.length === Object.values(choices).filter(Boolean).length
    && new Set(selected.map(({ choice }) => choice.windowId)).size === 1;

  async function submit() {
    if (!online || !review || !valid || pending) return;
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/api/tests/bulk-weekly", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed: true,
          windowId: selected[0].choice.windowId,
          items: selected.map(({ row, choice }) => ({ equipmentId: row.equipmentId, requirementId: choice.id })),
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        setMessage(body.error || "Could not save the batch.");
      } else {
        setChoices({});
        setMessage(String(body.count) + " weekly checks recorded as passed.");
      }
    } catch {
      setMessage("Could not confirm receipt. Refresh and check the dashboard before trying again.");
    } finally {
      setReview(false);
      setPending(false);
      refresh();
    }
  }

  if (!rows.length && !message && !review) return null;
  return (
    <details className="my-3 rounded border border-slate-200 bg-white p-3">
      <summary className="min-h-[44px] cursor-pointer font-medium">Bulk weekly sign-off</summary>
      <p className="text-sm text-slate-700">
        Select only tests you have completed and passed. Failed checks, provisional schedules and equipment requiring hours must be logged individually.
      </p>
      {!online && <p className="text-sm">Bulk sign-off requires a connection. Individual logging still works offline.</p>}
      {!valid && Object.values(choices).some(Boolean) && (
        <p className="text-sm">The selection changed or exceeds the batch limit. Clear it and review the list again.</p>
      )}
      {review ? (
        <div className="mt-2">
          <p className="font-medium">Confirm each listed check passed:</p>
          <ul className="list-disc pl-5">
            {selected.map(({ row, choice }) => <li key={row.equipmentId}>{row.label}: {choice.label}</li>)}
          </ul>
          <button type="button" className="mr-3 min-h-[44px] min-w-[44px] px-2" disabled={pending} onClick={() => setReview(false)}>Back</button>
          <button type="button" className="min-h-[44px] min-w-[44px] rounded bg-sfrs-green px-3 text-white disabled:opacity-50"
            disabled={!online || !valid || pending} onClick={submit}>
            {pending ? "Recording…" : "Confirm and record passes"}
          </button>
        </div>
      ) : (
        <>
          <div className="mt-2 grid gap-2">
            {rows.map((row) => (
              <label key={row.equipmentId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                {row.label}
                <select className="min-h-[44px] min-w-[44px] rounded border px-2"
                  value={choices[row.equipmentId] || ""}
                  onChange={(event) => setChoices({ ...choices, [row.equipmentId]: event.target.value })}>
                  <option value="">Do not record</option>
                  {row.choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
                </select>
              </label>
            ))}
          </div>
          <button type="button" className="mr-3 min-h-[44px] min-w-[44px] rounded border px-3 disabled:opacity-50"
            disabled={!online || !valid} onClick={() => setReview(true)}>
            Review {selected.length} selected
          </button>
          <button type="button" className="min-h-[44px] min-w-[44px] px-2"
            onClick={() => { setChoices({}); setMessage(""); }}>Clear selection</button>
        </>
      )}
      <p role="status" className="text-sm">{message}</p>
    </details>
  );
}
