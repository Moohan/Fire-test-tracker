"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { readDashboardCache } from "@/lib/offline-cache";
import { EquipmentWithRequirements, LogTestForm } from "../log-test-form";

export default function LogTestPage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const handleStatus = () => setIsOffline(!navigator.onLine);
    window.addEventListener("online", handleStatus);
    window.addEventListener("offline", handleStatus);
    return () => {
      window.removeEventListener("online", handleStatus);
      window.removeEventListener("offline", handleStatus);
    };
  }, []);

  const { data: item, isLoading } = useQuery<EquipmentWithRequirements>({
    queryKey: ["equipment-item", id],
    queryFn: async () => {
      try {
        const res = await fetch(`/api/equipment/${id}`);
        if (!res.ok) throw new Error("Failed to fetch equipment");
        return res.json();
      } catch (error) {
        const cached = (
          queryClient.getQueryData<EquipmentWithRequirements[]>([
            "equipment-dashboard",
          ]) ?? readDashboardCache<EquipmentWithRequirements>()
        )?.find((row) => row.id === id);
        if (cached?.requirements) return cached;
        throw error;
      }
    },
  });

  const handleMarkRemoved = async () => {
    if (
      !confirm(
        "Are you sure? This will remove the equipment from active rotation. This action will be logged.",
      )
    )
      return;

    try {
      const formData = new FormData();
      formData.append("status", "OFF_RUN");
      formData.append("removedAt", new Date().toISOString());

      const res = await fetch(`/api/equipment/${id}`, {
        method: "PUT",
        body: formData,
      });

      if (!res.ok) throw new Error("Failed to update status");

      await queryClient.invalidateQueries({
        queryKey: ["equipment-dashboard"],
      });
      router.push("/dashboard");
    } catch {
      alert("An error occurred");
    }
  };

  if (isLoading) return <div className="p-6 text-center">Loading...</div>;
  if (!item)
    return (
      <div className="p-6 text-center text-sfrs-red">Equipment not found</div>
    );

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      <header className="bg-white shadow-sm px-6 py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center">
          <Link
            href="/dashboard"
            aria-label="Back to dashboard"
            className="mr-4 text-slate-500 hover:text-slate-900 flex items-center justify-center w-11 h-11 rounded-full hover:bg-slate-100 transition-colors"
          >
            <span aria-hidden="true">←</span>
          </Link>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-slate-900 leading-none truncate">
              Record Test
            </h1>
            <p className="text-sm text-slate-500 leading-none mt-1 truncate">
              {item.name}
            </p>
          </div>
        </div>
        <div className="flex space-x-2">
          {item.procedurePath && (
            <a
              href={item.procedurePath}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white border border-slate-300 text-slate-700 text-xs font-bold py-2.5 px-4 rounded-md shadow-sm hover:bg-slate-50 min-h-[44px] flex items-center uppercase tracking-wider"
            >
              View EIC
            </a>
          )}
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 max-w-2xl mx-auto w-full">
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-6">
          <LogTestForm
            item={item}
            isOffline={isOffline}
            onRecorded={() => router.push("/dashboard")}
            onQueued={() => router.push("/dashboard?queued=true")}
            onMarkRemoved={handleMarkRemoved}
          />
        </div>
      </main>
    </div>
  );
}
