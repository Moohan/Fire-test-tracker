"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { enGB } from "date-fns/locale";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { lockerKey, lockerLabel } from "@/app/dashboard/locker";
import { db, type PendingAfterUseBatch } from "@/lib/db";
import {
  isDeterministicAfterUseRejection,
  maxAfterUseItems,
} from "@/lib/after-use";
import { readDashboardCache, saveDashboardCache } from "@/lib/offline-cache";

const subscribe = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};

type AfterUseItem = {
  id: string;
  name: string;
  location: string | null;
  status: "ON_RUN" | "OFF_RUN";
  sfrsId: string | null;
  mfrId: string | null;
  externalId: string;
  removedAt: string | null;
  trackHours: boolean;
  isGroup?: boolean;
};

type ItemDraft = {
  result: "PASS" | "FAIL" | "";
  hoursUsed: string;
  notes: string;
};

export default function AfterUsePage() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const isOnline = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const [search, setSearch] = useState("");
  const [locker, setLocker] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [incidentRef, setIncidentRef] = useState("");
  const [review, setReview] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { data: equipment, isLoading } = useQuery<AfterUseItem[]>({
    queryKey: ["equipment-dashboard"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/dashboard");
        if (!res.ok) throw new Error("Failed to fetch dashboard data");
        const data = await res.json();
        saveDashboardCache(data);
        return data;
      } catch (cause) {
        const cached =
          queryClient.getQueryData<AfterUseItem[]>(["equipment-dashboard"]) ??
          readDashboardCache<AfterUseItem>();
        if (cached) return cached;
        throw cause;
      }
    },
  });

  const active = useMemo(
    () => (equipment || []).filter((item) => !item.removedAt),
    [equipment],
  );
  const lockers = useMemo(
    () =>
      Array.from(new Set(active.map((item) => lockerKey(item.location)))).sort(
        (a, b) => a.localeCompare(b, "en-GB", { numeric: true }),
      ),
    [active],
  );
  const query = search.trim().toLowerCase();
  const visible = active.filter((item) => {
    if (locker && lockerKey(item.location) !== locker) return false;
    if (!query) return true;
    return [item.name, item.sfrsId, item.mfrId, item.externalId, item.location]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });
  const grouped = lockers
    .map((key) => ({
      key,
      items: visible.filter((item) => lockerKey(item.location) === key),
    }))
    .filter((group) => group.items.length > 0);
  const selectedItems = selected
    .map((id) => active.find((item) => item.id === id))
    .filter((item): item is AfterUseItem => Boolean(item));
  const draftsReady =
    selectedItems.length > 0 &&
    selectedItems.length <= maxAfterUseItems &&
    selectedItems.every(
      (item) =>
        drafts[item.id]?.result === "PASS" ||
        drafts[item.id]?.result === "FAIL",
    );

  function toggle(id: string) {
    setReview(false);
    setSelected((current) => {
      if (current.includes(id)) {
        setDrafts((existing) => {
          const next = { ...existing };
          delete next[id];
          return next;
        });
        return current.filter((value) => value !== id);
      }
      if (current.length >= maxAfterUseItems) return current;
      setDrafts((existing) => ({
        ...existing,
        [id]: existing[id] || { result: "", hoursUsed: "", notes: "" },
      }));
      return [...current, id];
    });
  }

  function updateDraft(id: string, patch: Partial<ItemDraft>) {
    setReview(false);
    setDrafts((existing) => ({
      ...existing,
      [id]: {
        ...(existing[id] || { result: "", hoursUsed: "", notes: "" }),
        ...patch,
      },
    }));
  }

  async function submit() {
    const ownerId = session?.user?.id;
    if (!ownerId || !draftsReady || pending) return;
    setPending(true);
    setError(null);
    setMessage("");
    const batch: PendingAfterUseBatch = {
      submissionId: crypto.randomUUID(),
      ownerId,
      timestamp: new Date().toISOString(),
      incidentRef: incidentRef.trim() || undefined,
      items: selectedItems.map((item) => ({
        equipmentId: item.id,
        result: drafts[item.id].result as "PASS" | "FAIL",
        hoursUsed: item.trackHours
          ? drafts[item.id].hoursUsed.trim() || undefined
          : undefined,
        notes: drafts[item.id].notes.trim() || undefined,
      })),
    };

    try {
      await db.pendingAfterUseBatches.add(batch);
      if (!navigator.onLine) {
        window.dispatchEvent(new Event("ett-pending-logs"));
        setSelected([]);
        setDrafts({});
        setReview(false);
        setMessage(
          "After-use checks saved on this device. They will sync when connected; nothing is recorded until then.",
        );
        return;
      }

      const response = await fetch("/api/tests/after-use", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (isDeterministicAfterUseRejection(response.status)) {
          await db.pendingAfterUseBatches.delete(batch.submissionId);
          throw new Error(
            body.error || "Could not record the after-use checks.",
          );
        }
        window.dispatchEvent(new Event("ett-pending-logs"));
        setSelected([]);
        setDrafts({});
        setReview(false);
        setMessage(
          "After-use checks saved on this device. They will sync when connected; nothing is recorded until then.",
        );
        return;
      }

      await db.pendingAfterUseBatches.delete(batch.submissionId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["equipment-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]);
      setSelected([]);
      setDrafts({});
      setReview(false);
      setIncidentRef("");
      setMessage(
        String(body.count) +
          " after-use check" +
          (body.count === 1 ? "" : "s") +
          " recorded" +
          (body.failed ? ". Failed items are now off the run." : "."),
      );
    } catch (cause) {
      window.dispatchEvent(new Event("ett-pending-logs"));
      const network =
        cause instanceof TypeError ||
        (cause instanceof Error &&
          (cause.message.includes("fetch") ||
            cause.message.includes("network")));
      if (network || !navigator.onLine) {
        setSelected([]);
        setDrafts({});
        setReview(false);
        setMessage(
          "After-use checks saved on this device. They will sync when connected; nothing is recorded until then.",
        );
      } else {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not record the after-use checks.",
        );
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-4 shadow-sm sm:px-6">
        <div className="flex min-w-0 items-center">
          <Link
            href="/dashboard"
            aria-label="Back to dashboard"
            className="mr-3 flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <span aria-hidden="true">←</span>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold leading-none text-slate-900">
              After-Use Check
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {format(new Date(), "dd/MM/yyyy", { locale: enGB })}
            </p>
          </div>
        </div>
        {!isOnline && (
          <span className="text-[10px] font-bold uppercase tracking-tighter text-sfrs-amber">
            Offline Mode
          </span>
        )}
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 p-4 sm:p-6">
        <p className="text-sm text-slate-600">
          Record checks after an incident or drill. These After Use logs stay
          separate from weekly, monthly, quarterly and annual requirements. A
          failed after-use check still takes the item off the run.
        </p>

        {!isOnline && (
          <div className="rounded-md border border-sfrs-amber/20 bg-sfrs-amber/10 p-3 text-sm text-sfrs-amber">
            You are currently offline. Confirmed after-use checks will be queued
            and synced when you reconnect.
          </div>
        )}
        {error && (
          <div className="rounded-md border border-sfrs-red/20 bg-sfrs-red/10 p-4 text-sm font-medium text-sfrs-red">
            {error}
          </div>
        )}
        {message && (
          <div
            role="status"
            className="rounded-md border border-sfrs-green/20 bg-sfrs-green/10 p-4 text-sm font-medium text-sfrs-green"
          >
            {message}
          </div>
        )}

        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
          <label className="block text-sm font-bold uppercase tracking-wider text-slate-700">
            Search equipment
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name, SFRS ID or locker"
              className="mt-2 min-h-[44px] w-full rounded-md border border-slate-300 p-3 text-slate-900"
            />
          </label>
          <label className="block text-sm font-medium">
            Locker
            <select
              className="mt-2 min-h-[44px] min-w-[44px] w-full rounded border p-2"
              value={locker}
              onChange={(event) => setLocker(event.target.value)}
            >
              <option value="">All lockers</option>
              {lockers.map((key) => (
                <option key={key} value={key}>
                  {lockerLabel(key)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-bold uppercase tracking-wider text-slate-700">
            Incident or drill reference (optional)
            <input
              type="text"
              value={incidentRef}
              onChange={(event) => setIncidentRef(event.target.value)}
              maxLength={200}
              placeholder="e.g. Drill 27/12/2026"
              className="mt-2 min-h-[44px] w-full rounded-md border border-slate-300 p-3 text-slate-900"
            />
          </label>
        </section>

        {isLoading ? (
          <p className="text-sm text-slate-500">Loading equipment…</p>
        ) : (
          grouped.map((group) => (
            <section key={group.key} className="space-y-2">
              <h2 className="font-bold text-slate-900">
                {lockerLabel(group.key)}
              </h2>
              {group.items.map((item) => {
                const checked = selected.includes(item.id);
                const identity = item.sfrsId || item.mfrId || item.externalId;
                return (
                  <label
                    key={item.id}
                    className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-md border border-slate-200 bg-white p-3"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(item.id)}
                      className="mt-0.5 h-11 w-11 min-h-[44px] min-w-[44px]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-slate-900">
                        {item.name}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {identity}
                        {item.isGroup ? " · group" : ""}
                        {item.status === "OFF_RUN" ? " · off the run" : ""}
                        {item.trackHours ? " · hours tracked" : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </section>
          ))
        )}
        {!isLoading && grouped.length === 0 && (
          <p className="text-sm text-slate-500">
            No matching active equipment.
          </p>
        )}

        {selectedItems.length > 0 && (
          <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-black uppercase tracking-[0.2em] text-slate-400">
              Record results
            </h2>
            {selectedItems.map((item) => {
              const draft = drafts[item.id] || {
                result: "",
                hoursUsed: "",
                notes: "",
              };
              return (
                <div
                  key={item.id}
                  className="space-y-3 rounded-md border border-slate-100 p-3"
                >
                  <p className="font-bold text-slate-900">{item.name}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => updateDraft(item.id, { result: "PASS" })}
                      className={`flex min-h-[44px] items-center justify-center rounded-md border px-4 py-3 text-sm font-bold ${
                        draft.result === "PASS"
                          ? "border-sfrs-green bg-sfrs-green text-white"
                          : "border-slate-300 bg-white text-slate-700"
                      }`}
                    >
                      PASS
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft(item.id, { result: "FAIL" })}
                      className={`flex min-h-[44px] items-center justify-center rounded-md border px-4 py-3 text-sm font-bold ${
                        draft.result === "FAIL"
                          ? "border-sfrs-red bg-sfrs-red text-white"
                          : "border-slate-300 bg-white text-slate-700"
                      }`}
                    >
                      FAIL
                    </button>
                  </div>
                  {item.trackHours && (
                    <label className="block text-sm font-bold uppercase tracking-wider text-slate-700">
                      Actions/Hours Used (optional)
                      <input
                        type="text"
                        value={draft.hoursUsed}
                        onChange={(event) =>
                          updateDraft(item.id, {
                            hoursUsed: event.target.value,
                          })
                        }
                        placeholder="e.g. 0.25 or 1.5"
                        maxLength={120}
                        className="mt-2 min-h-[44px] w-full rounded-md border border-slate-300 p-3 text-slate-900"
                      />
                    </label>
                  )}
                  <label className="block text-sm font-bold uppercase tracking-wider text-slate-700">
                    Notes (optional)
                    <textarea
                      rows={2}
                      value={draft.notes}
                      onChange={(event) =>
                        updateDraft(item.id, { notes: event.target.value })
                      }
                      maxLength={2000}
                      className="mt-2 min-h-[80px] w-full rounded-md border border-slate-300 p-3 text-slate-900"
                    />
                  </label>
                </div>
              );
            })}

            {review ? (
              <div className="space-y-3">
                <p className="font-medium">Confirm these after-use results:</p>
                <ul className="list-disc pl-5 text-sm">
                  {selectedItems.map((item) => (
                    <li key={item.id}>
                      {item.name}: {drafts[item.id]?.result}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="min-h-[44px] min-w-[44px] px-3"
                    disabled={pending}
                    onClick={() => setReview(false)}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="min-h-[44px] min-w-[44px] rounded bg-sfrs-red px-4 text-white disabled:opacity-50"
                    disabled={!session?.user?.id || pending}
                    onClick={() => {
                      void submit();
                    }}
                  >
                    {pending
                      ? "Recording…"
                      : isOnline
                        ? "Confirm and record"
                        : "Queue after-use checks"}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="min-h-[44px] w-full rounded-md bg-sfrs-red px-4 py-3 font-bold text-white disabled:opacity-50"
                disabled={!draftsReady}
                onClick={() => setReview(true)}
              >
                Review {selectedItems.length} selected
              </button>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
