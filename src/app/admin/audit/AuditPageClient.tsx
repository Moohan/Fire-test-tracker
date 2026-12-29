"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { enGB } from "date-fns/locale";
import Link from "next/link";

interface AuditLog {
  id: string;
  equipmentId: string;
  userId: string;
  timestamp: string;
  type: string;
  result: string;
  testCode: string | null;
  testName?: string | null;
  hoursUsed: string | null;
  notes: string | null;
  equipment: {
    id: string;
    name: string;
  };
  user: {
    username: string;
  };
}

interface AuditPageClientProps {
  initialMetadata: {
    equipment: { id: string; name: string }[];
    users: { id: string; username: string }[];
  };
}

export default function AuditPageClient({
  initialMetadata,
}: AuditPageClientProps) {
  const [page, setPage] = useState(1);
  const [filterEquipment, setFilterEquipment] = useState("");
  const [filterUser, setFilterUser] = useState("");
  const [filterResult, setFilterResult] = useState("");
  const [deletionTarget, setDeletionTarget] = useState<AuditLog | null>(null);
  const [deletionReason, setDeletionReason] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletionDialogRef = useRef<HTMLDialogElement>(null);
  const auditHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const dialog = deletionDialogRef.current;
    if (!dialog) return;

    if (deletionTarget && !dialog.open) {
      dialog.showModal();
    } else if (!deletionTarget && dialog.open) {
      dialog.close();
    }
  }, [deletionTarget]);

  const { data: metadata } = useQuery({
    queryKey: ["audit-metadata"],
    queryFn: async () => {
      const res = await fetch("/api/audit/metadata");
      if (!res.ok) throw new Error("Failed to fetch metadata");
      return res.json() as Promise<AuditPageClientProps["initialMetadata"]>;
    },
    initialData: initialMetadata,
  });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["audit-logs", page, filterEquipment, filterUser, filterResult],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: page.toString(),
        equipmentId: filterEquipment,
        userId: filterUser,
        result: filterResult,
      });
      const res = await fetch(`/api/audit?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch logs");
      return res.json() as Promise<{
        logs: AuditLog[];
        pagination: {
          total: number;
          page: number;
          limit: number;
          totalPages: number;
        };
      }>;
    },
  });

  const requestDelete = (log: AuditLog) => {
    setDeletionTarget(log);
    setDeletionReason("");
    setDeleteError(null);
  };

  const handleDelete = async () => {
    if (!deletionTarget) return;
    const reason = deletionReason.trim();
    if (reason.length < 10 || reason.length > 1000) {
      setDeleteError("Provide a reason between 10 and 1000 characters.");
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/api/audit?id=${encodeURIComponent(deletionTarget.id)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        },
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || "Failed to delete log");
      }
      setDeletionTarget(null);
      setDeletionReason("");
      await refetch();
      auditHeadingRef.current?.focus();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex flex-col space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <Link
                href="/admin/equipment"
                className="text-sm text-sfrs-red hover:underline mb-1 inline-block"
              >
                ← Back to Equipment
              </Link>
              <h1 ref={auditHeadingRef} tabIndex={-1} className="text-2xl font-bold text-slate-900 uppercase tracking-tight">
                Audit History
              </h1>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-white p-4 rounded-lg border border-slate-200 shadow-sm">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Equipment
              </label>
              <select
                value={filterEquipment}
                onChange={(e) => {
                  setFilterEquipment(e.target.value);
                  setPage(1);
                }}
                className="w-full border-slate-300 rounded-md text-sm focus:ring-sfrs-red focus:border-sfrs-red p-2 min-h-[44px]"
              >
                <option value="">All Equipment</option>
                {metadata?.equipment.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                User
              </label>
              <select
                value={filterUser}
                onChange={(e) => {
                  setFilterUser(e.target.value);
                  setPage(1);
                }}
                className="w-full border-slate-300 rounded-md text-sm focus:ring-sfrs-red focus:border-sfrs-red p-2 min-h-[44px]"
              >
                <option value="">All Users</option>
                {metadata?.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.username}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Result
              </label>
              <select
                value={filterResult}
                onChange={(e) => {
                  setFilterResult(e.target.value);
                  setPage(1);
                }}
                className="w-full border-slate-300 rounded-md text-sm focus:ring-sfrs-red focus:border-sfrs-red p-2 min-h-[44px]"
              >
                <option value="">All Results</option>
                <option value="PASS">PASS</option>
                <option value="FAIL">FAIL</option>
              </select>
            </div>
          </div>
        </header>

        <div className="bg-white shadow-sm border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Date
                  </th>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Equipment
                  </th>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    User
                  </th>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Type
                  </th>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Result
                  </th>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Notes
                  </th>
                  <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-12 text-center text-slate-500"
                    >
                      Loading audit history...
                    </td>
                  </tr>
                ) : data?.logs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-12 text-center text-slate-500"
                    >
                      No logs found.
                    </td>
                  </tr>
                ) : (
                  data?.logs.map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-4 py-4 text-sm text-slate-900 whitespace-nowrap">
                        {format(new Date(log.timestamp), "dd/MM/yyyy HH:mm", {
                          locale: enGB,
                        })}
                      </td>
                      <td className="px-4 py-4 text-sm text-slate-900">
                        <div className="font-bold leading-none">
                          {log.equipment.name}
                        </div>
                      </td>
                      <td className="px-4 py-4 text-sm text-slate-600 font-medium">
                        {log.user.username}
                      </td>
                      <td className="px-4 py-4 text-sm">
                        <span className="bg-slate-100 px-2 py-0.5 rounded text-slate-700 text-xs font-bold uppercase">
                          {log.testName ||
                            (log.testCode === "U"
                              ? "After Use"
                              : log.testCode) ||
                            log.type}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-sm">
                        <span
                          className={`font-bold ${log.result === "PASS" ? "text-sfrs-green" : "text-sfrs-red"}`}
                        >
                          {log.result === "PASS" ? "✓ PASS" : "✗ FAIL"}
                        </span>
                      </td>
                      <td
                        className="px-4 py-4 text-sm text-slate-500 max-w-xs truncate"
                        title={log.notes || ""}
                      >
                        {log.notes || "-"}
                      </td>
                      <td className="px-4 py-4 text-sm text-right">
                        <button
                          onClick={() => requestDelete(log)}
                          className="text-sfrs-red hover:bg-sfrs-red/10 transition-all font-bold text-xs uppercase px-3 py-2 rounded-md min-h-[44px] min-w-[64px]"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {data && data.pagination.totalPages > 1 && (
            <div className="bg-white px-4 py-3 flex items-center justify-between border-t border-slate-200 sm:px-6">
              <div className="flex-1 flex justify-between sm:hidden">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="relative inline-flex items-center px-4 py-2 border border-slate-300 text-sm font-medium rounded-md text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
                >
                  Previous
                </button>
                <button
                  onClick={() =>
                    setPage((p) => Math.min(data.pagination.totalPages, p + 1))
                  }
                  disabled={page === data.pagination.totalPages}
                  className="ml-3 relative inline-flex items-center px-4 py-2 border border-slate-300 text-sm font-medium rounded-md text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
                >
                  Next
                </button>
              </div>
              <div className="hidden sm:flex-1 sm:flex sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-slate-700">
                    Showing{" "}
                    <span className="font-medium">
                      {(page - 1) * data.pagination.limit + 1}
                    </span>{" "}
                    to{" "}
                    <span className="font-medium">
                      {Math.min(
                        page * data.pagination.limit,
                        data.pagination.total,
                      )}
                    </span>{" "}
                    of{" "}
                    <span className="font-medium">{data.pagination.total}</span>{" "}
                    results
                  </p>
                </div>
                <div>
                  <nav
                    className="relative z-0 inline-flex rounded-md shadow-sm -space-x-px"
                    aria-label="Pagination"
                  >
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="relative inline-flex items-center px-2 py-2 rounded-l-md border border-slate-300 bg-white text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
                    >
                      <span className="sr-only">Previous</span>←
                    </button>
                    {[...Array(data.pagination.totalPages)].map((_, i) => (
                      <button
                        key={i + 1}
                        onClick={() => setPage(i + 1)}
                        className={`relative inline-flex items-center px-4 py-2 border text-sm font-medium min-h-[44px] ${
                          page === i + 1
                            ? "z-10 bg-sfrs-red border-sfrs-red text-white"
                            : "bg-white border-slate-300 text-slate-500 hover:bg-slate-50"
                        }`}
                      >
                        {i + 1}
                      </button>
                    ))}
                    <button
                      onClick={() =>
                        setPage((p) =>
                          Math.min(data.pagination.totalPages, p + 1),
                        )
                      }
                      disabled={page === data.pagination.totalPages}
                      className="relative inline-flex items-center px-2 py-2 rounded-r-md border border-slate-300 bg-white text-sm font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
                    >
                      <span className="sr-only">Next</span>→
                    </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>

        <dialog
          ref={deletionDialogRef}
          aria-labelledby="delete-log-title"
          onCancel={(event) => {
            event.preventDefault();
            setDeletionTarget(null);
          }}
          className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-lg bg-transparent p-0 shadow-xl backdrop:bg-slate-900/60"
        >
          {deletionTarget && (
            <section className="space-y-4 rounded-lg bg-white p-6">
              <div>
                <h2 id="delete-log-title" className="text-lg font-bold text-slate-900">
                  Delete test record
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  This permanently deletes the selected record from normal history
                  and compliance reporting. A separate audit event will be retained.
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-slate-50 p-3 text-sm">
                <dt className="text-slate-500">Equipment</dt>
                <dd className="font-medium text-slate-900">{deletionTarget.equipment.name}</dd>
                <dt className="text-slate-500">Date</dt>
                <dd className="font-medium text-slate-900">
                  {format(new Date(deletionTarget.timestamp), "dd/MM/yyyy HH:mm", { locale: enGB })}
                </dd>
                <dt className="text-slate-500">Test</dt>
                <dd className="font-medium text-slate-900">
                  {deletionTarget.testName ||
                    (deletionTarget.testCode === "U" ? "After Use" : deletionTarget.testCode) ||
                    deletionTarget.type}
                </dd>
                <dt className="text-slate-500">Result</dt>
                <dd className="font-bold text-slate-900">{deletionTarget.result}</dd>
              </dl>

              <div className="space-y-1">
                <label htmlFor="deletion-reason" className="block text-sm font-bold text-slate-700">
                  Reason for correction
                </label>
                <textarea
                  id="deletion-reason"
                  autoFocus
                  value={deletionReason}
                  onChange={(event) => setDeletionReason(event.target.value)}
                  maxLength={1000}
                  rows={3}
                  required
                  className="w-full rounded-md border border-slate-300 p-3 text-sm"
                  placeholder="Explain why this record must be removed (minimum 10 characters)"
                />
                <p className="text-xs text-slate-500">
                  {deletionReason.trim().length}/1000 characters (minimum 10).
                </p>
              </div>

              {deleteError && (
                <p role="alert" className="text-sm font-medium text-sfrs-red">
                  {deleteError}
                </p>
              )}

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDeletionTarget(null)}
                  disabled={isDeleting}
                  className="min-h-[44px] rounded-md border border-slate-300 px-4 text-sm font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting || deletionReason.trim().length < 10}
                  className="min-h-[44px] rounded-md bg-sfrs-red px-4 text-sm font-bold text-white disabled:opacity-50"
                >
                  {isDeleting ? "Deleting..." : "Confirm deletion"}
                </button>
              </div>
            </section>
          )}
        </dialog>
      </div>
    </div>
  );
}
