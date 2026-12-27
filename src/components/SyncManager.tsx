"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import { db } from "@/lib/db";
import { useQueryClient } from "@tanstack/react-query";
import { AUTH_REQUIRED, classifySyncFailure } from "@/lib/sync-response";

async function queueCounts() {
  const [logs, batches, afterUse] = await Promise.all([
    db.pendingLogs.toArray(),
    db.pendingWeeklyBatches.toArray(),
    db.pendingAfterUseBatches.toArray(),
  ]);
  const pending = [...logs, ...batches, ...afterUse];
  return {
    active: pending.filter((row) => !row.syncError).length,
    failed: pending.filter((row) => !!row.syncError).length,
  };
}

async function sendQueued(
  path: string,
  body: unknown,
  ownerId: string,
  refreshSession: () => Promise<{ user?: { id?: string | null } } | null>,
) {
  let response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.ok) return { ok: true };

  const details = [400, 401, 403, 404, 409].includes(response.status)
    ? await response.json().catch(() => ({}))
    : {};
  const refreshed =
    response.status === 401 ||
    (response.status === 403 &&
      details.error?.startsWith("Sign in as the original tester"))
      ? await refreshSession().catch(() => null)
      : null;
  const error = classifySyncFailure(
    response.status,
    details.error,
    ownerId,
    refreshed?.user?.id ?? undefined,
  );

  // If the cookie now belongs to the original tester, retry this exact
  // submission once. This also handles same-account reauthentication where
  // ownerId did not change and no React effect would otherwise run.
  if (refreshed?.user?.id === ownerId && !error) {
    response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return { ok: true };
    const retryDetails = [400, 401, 403, 404, 409].includes(response.status)
      ? await response.json().catch(() => ({}))
      : {};
    return {
      ok: false,
      error: classifySyncFailure(
        response.status,
        retryDetails.error,
        ownerId,
        refreshed.user.id,
      ),
    };
  }

  return { ok: false, error };
}

export default function SyncManager() {
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const queryClient = useQueryClient();
  const { data: session, update } = useSession();
  const ownerId = session?.user?.id;
  const isSyncingRef = useRef(false);

  const refreshCounts = useCallback(async () => {
    const counts = await queueCounts();
    setPendingCount(counts.active);
    setFailedCount(counts.failed);
    return counts.active;
  }, []);

  // A successful session update can restore the original tester without
  // changing ownerId (for example, after reauthentication in another tab).
  // Re-enable only that tester's queued submissions; never reassign ownership.
  useEffect(() => {
    if (!ownerId) return;
    void (async () => {
      const [logs, batches, afterUse] = await Promise.all([
        db.pendingLogs.toArray(),
        db.pendingWeeklyBatches.toArray(),
        db.pendingAfterUseBatches.toArray(),
      ]);
      await db.transaction(
        "rw",
        db.pendingLogs,
        db.pendingWeeklyBatches,
        db.pendingAfterUseBatches,
        async () => {
          for (const log of logs) {
            if (
              log.ownerId === ownerId &&
              log.syncError?.startsWith("AUTH_REQUIRED:")
            ) {
              await db.pendingLogs.update(log.id!, {
                syncError: undefined,
                failedAt: undefined,
              });
            }
          }
          for (const batch of batches) {
            if (
              batch.ownerId === ownerId &&
              batch.syncError?.startsWith("AUTH_REQUIRED:")
            ) {
              await db.pendingWeeklyBatches.update(batch.submissionId, {
                syncError: undefined,
                failedAt: undefined,
              });
            }
          }
          for (const batch of afterUse) {
            if (
              batch.ownerId === ownerId &&
              batch.syncError?.startsWith("AUTH_REQUIRED:")
            ) {
              await db.pendingAfterUseBatches.update(batch.submissionId, {
                syncError: undefined,
                failedAt: undefined,
              });
            }
          }
        },
      );
      await refreshCounts();
      window.dispatchEvent(new Event("ett-pending-logs"));
    })();
  }, [ownerId, session, refreshCounts]);

  const sync = useCallback(async () => {
    const activeCount = await refreshCounts();
    if (isSyncingRef.current || !ownerId || !navigator.onLine || !activeCount)
      return;

    isSyncingRef.current = true;
    setIsSyncing(true);
    try {
      for (const candidate of await db.pendingLogs.toArray()) {
        if (candidate.id === undefined || candidate.syncError) continue;
        if (!candidate.ownerId) {
          await db.pendingLogs.update(candidate.id, {
            syncError: AUTH_REQUIRED,
            failedAt: new Date().toISOString(),
          });
          continue;
        }
        if (candidate.ownerId !== ownerId) continue;
        const id = candidate.id;
        const log = await db.transaction("rw", db.pendingLogs, async () => {
          const entry = await db.pendingLogs.get(id);
          if (!entry || !entry.ownerId || entry.ownerId !== ownerId)
            return undefined;
          const submissionId = entry.submissionId ?? crypto.randomUUID();
          await db.pendingLogs.update(id, { submissionId });
          return { ...entry, submissionId };
        });
        if (!log) continue;
        const result = await sendQueued("/api/tests/log", log, ownerId, update);
        if (result.ok) await db.pendingLogs.delete(id);
        else if (result.error)
          await db.pendingLogs.update(id, {
            syncError: result.error,
            failedAt: new Date().toISOString(),
          });
        else return;
        if (result.error === AUTH_REQUIRED) return;
      }

      for (const batch of await db.pendingWeeklyBatches.toArray()) {
        if (batch.ownerId !== ownerId || batch.syncError) continue;
        const result = await sendQueued(
          "/api/tests/bulk-weekly",
          batch,
          ownerId,
          update,
        );
        if (result.ok) await db.pendingWeeklyBatches.delete(batch.submissionId);
        else if (result.error)
          await db.pendingWeeklyBatches.update(batch.submissionId, {
            syncError: result.error,
            failedAt: new Date().toISOString(),
          });
        else return;
        if (result.error === AUTH_REQUIRED) return;
      }

      for (const batch of await db.pendingAfterUseBatches.toArray()) {
        if (batch.ownerId !== ownerId || batch.syncError) continue;
        const result = await sendQueued(
          "/api/tests/after-use",
          batch,
          ownerId,
          update,
        );
        if (result.ok)
          await db.pendingAfterUseBatches.delete(batch.submissionId);
        else if (result.error)
          await db.pendingAfterUseBatches.update(batch.submissionId, {
            syncError: result.error,
            failedAt: new Date().toISOString(),
          });
        else return;
        if (result.error === AUTH_REQUIRED) return;
      }
    } catch (error) {
      console.error("Could not synchronise queued tests:", error);
    } finally {
      setIsSyncing(false);
      isSyncingRef.current = false;
      await refreshCounts();
      void queryClient.invalidateQueries({ queryKey: ["equipment-dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
    }
  }, [ownerId, update, queryClient, refreshCounts]);

  useEffect(() => {
    const handleOnline = () => {
      void sync();
    };
    const handleOffline = () => {
      void refreshCounts();
    };
    handleOnline();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("ett-pending-logs", handleOnline);
    const interval = setInterval(handleOnline, 60000);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("ett-pending-logs", handleOnline);
      clearInterval(interval);
    };
  }, [sync, refreshCounts]);

  if (pendingCount === 0 && failedCount === 0) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center space-x-2 rounded-full bg-slate-900 px-3 py-2 text-xs font-bold text-white">
      <div className="h-2 w-2 rounded-full bg-sfrs-amber" />
      <span>
        {isSyncing ? "Syncing..." : pendingCount + " pending submissions"}
        {failedCount > 0 &&
          " · " + failedCount + " rejected (retained on device)"}
      </span>
    </div>
  );
}
