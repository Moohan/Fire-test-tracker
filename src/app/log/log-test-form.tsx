"use client";

import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { db } from "@/lib/db";
import { Equipment, EquipmentRequirement } from "@/types/equipment";

export const TEST_CODES = [
  { code: "A", name: "Acceptance", type: "ACCEPTANCE" },
  { code: "U", name: "After Use", type: "FUNCTIONAL" },
  { code: "M", name: "Monthly", type: "FUNCTIONAL" },
  { code: "Q", name: "Quarterly", type: "FUNCTIONAL" },
  { code: "C", name: "Commencement of Duty", type: "FUNCTIONAL" },
  { code: "W", name: "Weekly", type: "FUNCTIONAL" },
  { code: "12", name: "Annually", type: "FUNCTIONAL" },
  { code: "OIC", name: "On Instruction", type: "FUNCTIONAL" },
];

export interface EquipmentWithRequirements extends Equipment {
  requirements: EquipmentRequirement[];
}

export function LogTestForm({
  item,
  isOffline,
  onRecorded,
  onQueued,
  onMarkRemoved,
}: {
  item: EquipmentWithRequirements;
  isOffline: boolean;
  onRecorded: () => void | Promise<void>;
  onQueued: () => void | Promise<void>;
  onMarkRemoved?: () => void | Promise<void>;
}) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [testCode, setTestCode] = useState("W");
  const [result, setResult] = useState<"PASS" | "FAIL">("PASS");
  const [hoursUsed, setHoursUsed] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedNamed = item.requirements.find(
    (r) => r.testKey && testCode === `named:${r.testKey}`,
  );
  const canMarkRemoved = useMemo(() => {
    return ["ADMIN", "WC", "CC"].includes(session?.user?.role || "");
  }, [session]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    if (testCode.startsWith("named:") && !selectedNamed) {
      setError("Named test has changed. Select a current test.");
      setIsSubmitting(false);
      return;
    }
    if (!session?.user?.id) {
      setError("Sign in before recording a test.");
      setIsSubmitting(false);
      return;
    }
    const selectedTest = TEST_CODES.find((t) => t.code === testCode);

    let finalType: string =
      selectedNamed?.type || selectedTest?.type || "VISUAL";

    if (!selectedNamed && item.requirements) {
      const freqMapping: Record<string, string> = {
        W: "WEEKLY",
        M: "MONTHLY",
        Q: "QUARTERLY",
        "12": "ANNUAL",
      };
      const freq = freqMapping[testCode];
      if (freq) {
        const req = item.requirements.find(
          (r) => r.frequency === freq && !r.testKey,
        );
        if (req && req.type !== "NONE") {
          finalType = req.type;
        }
      }
    }

    const payload = {
      equipmentId: item.id,
      submissionId: crypto.randomUUID(),
      ownerId: session.user.id,
      type: finalType,
      testCode: selectedNamed ? "NAMED" : testCode,
      requirementKey: selectedNamed?.testKey || undefined,
      result,
      hoursUsed: item.trackHours ? hoursUsed : undefined,
      notes,
      timestamp: new Date().toISOString(),
    };

    let queuedId: number | undefined;
    try {
      // Persist first so an uncertain online response retries the same replay ID.
      queuedId = await db.pendingLogs.add(payload);
      if (!navigator.onLine) {
        window.dispatchEvent(new Event("ett-pending-logs"));
        await onQueued();
        return;
      }

      const res = await fetch("/api/tests/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to log test");
      }

      await db.pendingLogs.delete(queuedId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["equipment-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
        queryClient.invalidateQueries({
          queryKey: ["equipment-item", item.id],
        }),
      ]);

      await onRecorded();
    } catch (err) {
      if (queuedId === undefined) {
        setError(
          "Could not save this test on this device. Refresh and check before trying again.",
        );
        setIsSubmitting(false);
        return;
      }
      window.dispatchEvent(new Event("ett-pending-logs"));
      const isNetworkError =
        err instanceof TypeError ||
        (err instanceof Error &&
          (err.message.includes("fetch") || err.message.includes("network")));

      if (isNetworkError || !navigator.onLine) {
        await onQueued();
      } else {
        setError((err as Error).message);
        setIsSubmitting(false);
      }
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div className="p-4 bg-sfrs-red/10 text-sfrs-red border border-sfrs-red/20 rounded-md text-sm font-medium">
          {error}
        </div>
      )}

      {isOffline && (
        <div className="p-3 bg-sfrs-amber/10 text-sfrs-amber border border-sfrs-amber/20 rounded-md text-sm">
          You are currently offline. Your test will be queued and synced when
          you reconnect.
        </div>
      )}

      <div>
        <label className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-2">
          Test Code
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {TEST_CODES.map((t) => (
            <button
              key={t.code}
              type="button"
              onClick={() => setTestCode(t.code)}
              className={`py-3 px-2 rounded-md text-xs font-bold border transition-all min-h-[44px] flex flex-col items-center justify-center ${
                testCode === t.code
                  ? "bg-sfrs-red border-sfrs-red text-white shadow-md ring-2 ring-sfrs-red/30 ring-offset-2"
                  : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="text-base">{t.code}</span>
              <span className="opacity-70 text-[10px] uppercase tracking-tighter text-center leading-tight">
                {t.name}
              </span>
            </button>
          ))}
        </div>
      </div>

      {item.requirements?.some((r) => r.testKey) && (
        <div className="space-y-2">
          <h2 className="text-sm font-bold text-slate-700 uppercase">
            Named tests
          </h2>
          {item.requirements
            .filter((r) => r.testKey)
            .map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={testCode === `named:${r.testKey}`}
                onClick={() => setTestCode(`named:${r.testKey}`)}
                className={`block w-full text-left border rounded p-3 min-h-[44px] ${testCode === `named:${r.testKey}` ? "bg-sfrs-red text-white" : "bg-white"}`}
              >
                {r.name} ({r.frequency.toLowerCase()})
              </button>
            ))}
          {selectedNamed?.instructions && (
            <p className="whitespace-pre-wrap text-sm bg-slate-50 p-3 rounded">
              {selectedNamed.instructions}
            </p>
          )}
        </div>
      )}

      <div>
        <label className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-2">
          Result
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setResult("PASS")}
            className={`py-4 px-4 rounded-md text-sm font-bold border transition-all min-h-[44px] flex items-center justify-center ${
              result === "PASS"
                ? "bg-sfrs-green border-sfrs-green text-white shadow-md ring-2 ring-sfrs-green/30 ring-offset-2"
                : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <span className="mr-2" aria-hidden="true">
              ✓
            </span>{" "}
            PASS
          </button>
          <button
            type="button"
            onClick={() => setResult("FAIL")}
            className={`py-4 px-4 rounded-md text-sm font-bold border transition-all min-h-[44px] flex items-center justify-center ${
              result === "FAIL"
                ? "bg-sfrs-red border-sfrs-red text-white shadow-md ring-2 ring-sfrs-red/30 ring-offset-2"
                : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <span className="mr-2" aria-hidden="true">
              ✗
            </span>{" "}
            FAIL
          </button>
        </div>
      </div>

      {item.trackHours && (
        <div>
          <label
            htmlFor="hoursUsed"
            className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-2"
          >
            Actions/Hours Used (15 min increments)
          </label>
          <input
            id="hoursUsed"
            type="text"
            value={hoursUsed}
            onChange={(e) => setHoursUsed(e.target.value)}
            placeholder="e.g. 0.25, 1.5, or 'Cleaned valve'"
            className="w-full border border-slate-300 rounded-md p-3 text-slate-900 focus:ring-sfrs-red focus:border-sfrs-red min-h-[44px]"
          />
        </div>
      )}

      <div>
        <label
          htmlFor="notes"
          className="block text-sm font-bold text-slate-700 uppercase tracking-wider mb-2"
        >
          Notes (Optional)
        </label>
        <textarea
          id="notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Replaced batteries, cleaned sensor..."
          className="w-full border border-slate-300 rounded-md p-3 text-slate-900 focus:ring-sfrs-red focus:border-sfrs-red transition-all min-h-[80px]"
        ></textarea>
      </div>

      <div className="pt-4 flex flex-col space-y-4">
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full bg-sfrs-red text-white font-bold py-5 px-6 rounded-md shadow-lg hover:bg-sfrs-red/90 active:scale-[0.98] transition-all disabled:opacity-50 disabled:active:scale-100 min-h-[56px]"
        >
          {isSubmitting
            ? "Processing..."
            : isOffline
              ? "Queue Test Result"
              : "Confirm Result"}
        </button>

        {!item.removedAt && canMarkRemoved && onMarkRemoved && (
          <button
            type="button"
            onClick={() => {
              void onMarkRemoved();
            }}
            disabled={isSubmitting}
            className="w-full bg-white border border-slate-300 text-slate-500 font-bold py-3 px-6 rounded-md hover:bg-slate-50 min-h-[48px] transition-colors"
          >
            Mark as Expired/Removed from Service
          </button>
        )}
      </div>
    </form>
  );
}
