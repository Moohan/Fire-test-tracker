"use client";

import { useSession, signOut } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { enGB } from "date-fns/locale";
import Link from "next/link";
import { useState, useEffect, useSyncExternalStore, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { effectiveLocker, lockerKey, lockerLabel } from "./locker";
import { BulkWeeklySignOff } from "./bulk-weekly-sign-off";
import { clearDashboardCache, saveDashboardCache } from "@/lib/offline-cache";
import {
  LogTestForm,
  type EquipmentWithRequirements,
} from "@/app/log/log-test-form";

// Local storage helper for offline sync status
const subscribe = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};

interface TestLogUser {
  fullName: string | null;
  username: string;
  role: string;
}

interface EquipmentItem {
  id: string;
  externalId: string;
  name: string;
  location: string | null;
  category: string;
  status: "ON_RUN" | "OFF_RUN";
  procedurePath: string | null;
  sfrsId: string | null;
  mfrId: string | null;
  removedAt: string | null;
  isGroup?: boolean;
  expiryDate: string | null;
  trackHours: boolean;
  requirementsProvisional?: boolean;
  requirements?: EquipmentWithRequirements["requirements"];
  compliance: Array<{
    id?: string;
    name?: string | null;
    testKey?: string | null;
    frequency: string;
    type: string;
    status: "PASSED" | "FAILED" | "OVERDUE" | "OUTSTANDING";
    overdueLabel?: string;
    windowId?: string;
    lastTest?: {
      timestamp: string;
      user: TestLogUser;
    };
  }>;
}

const formatUserName = (user: TestLogUser | undefined) => {
  if (!user) return "Unknown";
  const rolePrefix = user.role === "ADMIN" ? "Admin" : user.role;
  const names = (user.fullName || user.username).split(" ");
  const lastName = names[names.length - 1];
  return `${rolePrefix} ${lastName}`.trim();
};

function DashboardSkeleton() {
  return (
    <div className="flex flex-col min-h-screen bg-slate-50 animate-pulse">
      <header className="bg-white shadow-sm px-6 py-4 flex justify-between items-center sticky top-0 z-10 border-b border-slate-200">
        <div className="space-y-2">
          <div className="h-6 w-48 bg-slate-200 rounded"></div>
          <div className="h-4 w-32 bg-slate-100 rounded"></div>
        </div>
        <div className="h-10 w-24 bg-slate-200 rounded-md"></div>
      </header>

      <main className="flex-1 p-4 sm:p-6 space-y-8">
        <section>
          <div className="h-4 w-40 bg-slate-200 rounded mb-4"></div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[...Array(8)].map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden h-64 flex flex-col p-4 space-y-4"
              >
                <div className="flex justify-between">
                  <div className="h-6 w-32 bg-slate-200 rounded"></div>
                  <div className="h-5 w-12 bg-slate-100 rounded-full"></div>
                </div>
                <div className="space-y-2">
                  <div className="h-3 w-24 bg-slate-100 rounded"></div>
                  <div className="h-3 w-40 bg-slate-200 rounded"></div>
                </div>
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="h-3 w-32 bg-slate-100 rounded"></div>
                  <div className="h-8 w-full bg-slate-50 rounded"></div>
                  <div className="h-8 w-full bg-slate-50 rounded"></div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function DashboardContent() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const [showQueuedMessage, setShowQueuedMessage] = useState(false);
  const [locker, setLocker] = useState("");
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [offlineLogItem, setOfflineLogItem] =
    useState<EquipmentWithRequirements | null>(null);

  useEffect(() => {
    if (searchParams.get("queued") === "true") {
      const showTimer = setTimeout(() => setShowQueuedMessage(true), 0);
      const hideTimer = setTimeout(() => setShowQueuedMessage(false), 5000);
      return () => {
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
      };
    }
  }, [searchParams]);

  const isOnline = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );

  const {
    data: equipment,
    isLoading,
    error,
    refetch,
  } = useQuery<EquipmentItem[]>({
    queryKey: ["equipment-dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/dashboard");
      if (!res.ok) throw new Error("Failed to fetch dashboard data");
      const data = await res.json();
      saveDashboardCache(data);
      return data;
    },
    refetchInterval: 30000,
  });

  useEffect(() => {
    if (!equipment) return;
    for (const item of equipment) {
      if (item.removedAt) continue;
      queryClient.setQueryData(["equipment-item", item.id], item);
    }
  }, [equipment, queryClient]);

  if (isLoading) return <DashboardSkeleton />;

  if (error && !equipment)
    return (
      <div className="p-6 text-center text-sfrs-red font-bold">
        Error loading dashboard. Please try refreshing.
      </div>
    );

  const activeEquipment = (equipment || []).filter((e) => !e.removedAt);
  const removedEquipment = (equipment || []).filter((e) => e.removedAt);

  const lockers = Array.from(
    new Set(activeEquipment.map((item) => lockerKey(item.location))),
  ).sort((a, b) => a.localeCompare(b, "en-GB", { numeric: true }));
  const selectedLocker = effectiveLocker(locker, lockers);
  const visibleLockers = lockers.filter(
    (location) => selectedLocker === "" || location === selectedLocker,
  );
  const needsAttention = (item: EquipmentItem) =>
    item.status === "OFF_RUN" ||
    item.compliance.some((c) => c.status !== "PASSED");

  const getStatusColor = (status: string) => {
    switch (status) {
      case "PASSED":
        return "bg-sfrs-green";
      case "FAILED":
        return "bg-sfrs-red";
      case "OVERDUE":
        return "bg-sfrs-amber";
      default:
        return "bg-sfrs-grey";
    }
  };

  const getStatusTextColor = (status: string) => {
    switch (status) {
      case "PASSED":
        return "text-sfrs-green";
      case "FAILED":
        return "text-sfrs-red";
      case "OVERDUE":
        return "text-amber-700";
      default:
        return "text-slate-600";
    }
  };

  const getBadgeStyles = (item: EquipmentItem) => {
    if (item.removedAt)
      return {
        label: "REMOVED",
        classes: "bg-slate-100 text-slate-400 border-slate-200",
      };
    const isOtr = item.status === "OFF_RUN";
    const hasFail = item.compliance.some((c) => c.status === "FAILED");
    const hasOverdue = item.compliance.some((c) => c.status === "OVERDUE");

    if (isOtr || hasFail)
      return {
        label: isOtr ? "OTR" : "FAIL",
        classes: "bg-sfrs-red/10 text-sfrs-red border-sfrs-red/20",
      };
    if (hasOverdue)
      return {
        label: "OVERDUE",
        classes: "bg-sfrs-amber/10 text-sfrs-amber border-sfrs-amber/20",
      };
    if (item.compliance.some((c) => c.status === "OUTSTANDING"))
      return {
        label: "ATTN",
        classes: "bg-sfrs-grey/10 text-sfrs-grey border-sfrs-grey/20",
      };
    return {
      label: "OK",
      classes: "bg-sfrs-green/10 text-sfrs-green border-sfrs-green/20",
    };
  };

  const renderEquipmentCard = (item: EquipmentItem) => {
    const badge = getBadgeStyles(item);
    return (
      <div
        key={item.id}
        className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
      >
        <div className="p-4 flex-1">
          <div className="flex justify-between items-start mb-2">
            <div className="min-w-0 flex-1 mr-2">
              <h2 className="text-lg font-bold text-slate-900 leading-tight truncate">
                {item.name}
              </h2>
              {item.isGroup && (
                <p className="text-xs text-slate-600">Equipment group</p>
              )}
              {item.requirementsProvisional && (
                <p className="text-xs font-bold text-amber-700">
                  Provisional requirements — verify against SFRS instructions
                </p>
              )}
            </div>
            <span
              className={`flex-shrink-0 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${badge.classes}`}
            >
              {badge.label}
            </span>
          </div>
          <div className="space-y-1 mb-4">
            <p className="text-xs text-slate-600">
              <span className="font-bold text-slate-400 uppercase mr-1">
                Loc:
              </span>{" "}
              {item.location}
            </p>
            <div className="flex flex-wrap gap-x-3 text-[10px] text-slate-500 font-medium">
              {item.sfrsId && (
                <span>
                  <span className="text-slate-400 uppercase">SFRS:</span>{" "}
                  {item.sfrsId}
                </span>
              )}
              {item.mfrId && (
                <span>
                  <span className="text-slate-400 uppercase">Mfr:</span>{" "}
                  {item.mfrId}
                </span>
              )}
            </div>
          </div>
          {!item.removedAt && (
            <div className="space-y-2 pt-3 border-t border-slate-100">
              <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">
                Compliance Status
              </h3>
              {item.compliance.some((check) => check.status === "PASSED") &&
                item.compliance.some((check) => check.status !== "PASSED") && (
                  <p className="text-xs text-slate-600">
                    Each requirement is assessed separately. Passing one schedule
                    does not satisfy another outstanding or overdue schedule.
                  </p>
                )}
              <div className="grid grid-cols-1 gap-2">
                {item.compliance.length > 0 ? (
                  item.compliance.map((c, idx) => (
                    <div
                      key={c.id || idx}
                      className="flex flex-col bg-slate-50/50 p-2 rounded border border-slate-100"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">
                          {c.frequency} {c.name || c.type}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase ${getStatusTextColor(c.status)}`}
                        >
                          {c.status}
                        </span>
                      </div>
                      {c.status === "OVERDUE" && c.overdueLabel && (
                        <p className="text-[9px] font-bold text-sfrs-amber uppercase mt-1">
                          {c.overdueLabel}
                        </p>
                      )}
                      {(c.status === "PASSED" || c.status === "FAILED") &&
                        c.lastTest && (
                          <p className="text-[9px] text-slate-500 mt-1 flex justify-between">
                            <span className="font-medium">
                              {format(
                                new Date(c.lastTest.timestamp),
                                "dd/MM/yyyy",
                              )}
                            </span>
                            <span className="font-bold uppercase tracking-tighter">
                              {formatUserName(c.lastTest.user)}
                            </span>
                          </p>
                        )}
                    </div>
                  ))
                ) : (
                  <p className="text-[10px] text-slate-400 italic">
                    No recurring tests configured.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="bg-slate-50 p-3 border-t border-slate-200 flex space-x-2">
          {!item.removedAt &&
            (isOnline ? (
              <Link
                href={`/log/${item.id}`}
                className="flex-1 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-3 rounded-md text-center hover:bg-slate-50 min-h-[44px] flex items-center justify-center uppercase tracking-wider shadow-sm"
              >
                Log Test
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!item.requirements) return;
                  setOfflineLogItem({
                    ...item,
                    requirements: item.requirements,
                  });
                }}
                className="flex-1 bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-3 rounded-md text-center hover:bg-slate-50 min-h-[44px] flex items-center justify-center uppercase tracking-wider shadow-sm"
              >
                Log Test
              </button>
            ))}
          {item.procedurePath && (
            <a
              href={item.procedurePath}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-3 rounded-md text-center hover:bg-slate-50 min-h-[44px] flex items-center justify-center uppercase tracking-wider shadow-sm"
              title="View Equipment Information Card"
            >
              EIC
            </a>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      <header className="bg-white shadow-sm px-6 py-4 flex justify-between items-center sticky top-0 z-10 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-bold text-slate-900 leading-none">
            SFRS ETT Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {format(new Date(), "eeee, do MMMM yyyy", { locale: enGB })}
          </p>
        </div>
        <div className="flex items-center space-x-4">
          <div className="flex flex-col items-end">
            <span className="text-sm font-bold text-slate-900 hidden sm:inline">
              {session?.user?.username}
            </span>
            {!isOnline && (
              <span className="text-[10px] font-bold text-sfrs-amber uppercase tracking-tighter">
                Offline Mode
              </span>
            )}
          </div>
          <button
            onClick={() => {
              clearDashboardCache();
              void signOut();
            }}
            className="text-sm font-bold text-sfrs-red hover:bg-sfrs-red/10 px-3 py-2 rounded-md transition-all min-h-[44px]"
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 space-y-8">
        {showQueuedMessage && (
          <div className="bg-sfrs-green text-white p-4 rounded-md shadow-lg flex items-center justify-between">
            <span className="font-bold">Test result queued successfully!</span>
            <button
              onClick={() => setShowQueuedMessage(false)}
              className="p-1"
              aria-label="Dismiss notification"
            >
              ✕
            </button>
          </div>
        )}

        {offlineLogItem && (
          <section className="bg-white rounded-lg shadow-sm border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Record Test
                </h2>
                <p className="text-sm text-slate-500">{offlineLogItem.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setOfflineLogItem(null)}
                className="min-h-[44px] min-w-[44px] px-3 text-sm font-bold text-slate-600"
              >
                Back
              </button>
            </div>
            <LogTestForm
              item={offlineLogItem}
              isOffline={!isOnline}
              onRecorded={() => {
                setOfflineLogItem(null);
                void refetch();
              }}
              onQueued={() => {
                setOfflineLogItem(null);
                setShowQueuedMessage(true);
              }}
            />
          </section>
        )}

        <section>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em]">
              Active Equipment
            </h2>
            {["ADMIN", "WC", "CC"].includes(session?.user?.role || "") && (
              <div className="flex space-x-2">
                <Link
                  href="/reports"
                  className="text-xs font-bold text-sfrs-red uppercase hover:underline"
                >
                  Reports
                </Link>
                <Link
                  href="/admin/equipment"
                  className="text-xs font-bold text-slate-500 uppercase hover:underline"
                >
                  Manage
                </Link>
              </div>
            )}
          </div>
          <div className="mb-4">
            <Link
              href="/after-use"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-md bg-sfrs-red px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-sfrs-red/90"
            >
              After-Use Check
            </Link>
            <p className="mt-2 text-sm text-slate-600">
              Record checks after an incident or drill. After-use passes do not
              replace weekly, monthly, quarterly or annual requirements.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 mb-4">
            <label className="text-sm font-medium">
              Locker
              <select
                className="ml-2 border rounded p-2 min-h-[44px] min-w-[44px]"
                value={selectedLocker}
                onChange={(event) => setLocker(event.target.value)}
              >
                <option value="">All lockers</option>
                {lockers.map((location) => (
                  <option key={location} value={location}>
                    {lockerLabel(location)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm min-h-[44px] min-w-[44px]">
              <input
                type="checkbox"
                checked={outstandingOnly}
                onChange={(event) => setOutstandingOnly(event.target.checked)}
              />
              Needs attention only
            </label>
          </div>
          {visibleLockers.map((location) => {
            const items = activeEquipment.filter(
              (item) => lockerKey(item.location) === location,
            );
            const requirements = items.flatMap((item) => item.compliance);
            const passed = requirements.filter(
              (requirement) => requirement.status === "PASSED",
            ).length;
            const visible = outstandingOnly
              ? items.filter(needsAttention)
              : items;
            return (
              <section key={location} className="mb-6">
                <h3 className="font-bold text-slate-900">
                  {lockerLabel(location)}
                </h3>
                <p className="text-sm text-slate-600 mb-3">
                  {passed} of {requirements.length} recurring requirements
                  passed · {items.filter(needsAttention).length} of{" "}
                  {items.length} equipment records need attention
                </p>
                <BulkWeeklySignOff
                  online={isOnline}
                  ownerId={session?.user?.id}
                  refresh={() => {
                    void refetch();
                  }}
                  rows={visible.flatMap((item) => {
                    if (
                      item.status !== "ON_RUN" ||
                      item.requirementsProvisional ||
                      item.trackHours ||
                      (item.expiryDate &&
                        new Date(item.expiryDate) < new Date())
                    )
                      return [];
                    const choices = item.compliance.flatMap((check) =>
                      check.id &&
                      check.windowId &&
                      check.frequency === "WEEKLY" &&
                      ["VISUAL", "FUNCTIONAL"].includes(check.type) &&
                      ["OUTSTANDING", "OVERDUE"].includes(check.status)
                        ? [
                            {
                              id: check.id,
                              windowId: check.windowId,
                              label:
                                check.name ||
                                (check.type === "VISUAL"
                                  ? "Visual"
                                  : "Functional"),
                            },
                          ]
                        : [],
                    );
                    const identity =
                      item.sfrsId || item.mfrId || item.externalId;
                    const label =
                      item.name +
                      " (" +
                      (item.isGroup ? "group, " : "") +
                      identity +
                      ")";
                    return choices.length
                      ? [{ equipmentId: item.id, label, choices }]
                      : [];
                  })}
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {visible.map(renderEquipmentCard)}
                </div>
                {visible.length === 0 && (
                  <p className="text-sm text-slate-500">
                    No matching equipment.
                  </p>
                )}
              </section>
            );
          })}
          {visibleLockers.length === 0 && (
            <p className="text-sm text-slate-500">No matching lockers.</p>
          )}
        </section>

        {removedEquipment.length > 0 && (
          <section>
            <h2 className="text-sm font-black text-slate-400 uppercase tracking-[0.2em] mb-4">
              Expired / Removed from Service
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {removedEquipment.map(renderEquipmentCard)}
            </div>
          </section>
        )}
      </main>

      {session?.user?.role === "ADMIN" && (
        <div className="fixed bottom-6 right-6 z-40">
          <Link
            href="/admin/equipment"
            className="bg-sfrs-red text-white p-4 rounded-full shadow-2xl hover:bg-sfrs-red/90 active:scale-90 transition-all flex items-center justify-center min-w-[64px] min-h-[64px] border-4 border-white"
            title="Admin Management"
          >
            <span className="text-2xl">⚙️</span>
          </Link>
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
