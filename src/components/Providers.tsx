"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider, getSession } from "next-auth/react";
import { useEffect, useState } from "react";
import SyncManager from "./SyncManager";

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 1000 * 60 * 5, // 5 minutes
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  }));

  useEffect(() => {
    // NextAuth's automatic visibility refresh can replace a valid in-memory
    // session with null when the browser is offline. Refresh only when the
    // browser reports connectivity; a real online 401 can still invalidate it.
    const refreshWhenOnline = () => {
      if (navigator.onLine && document.visibilityState === "visible") {
        void getSession();
      }
    };
    window.addEventListener("online", refreshWhenOnline);
    document.addEventListener("visibilitychange", refreshWhenOnline);
    return () => {
      window.removeEventListener("online", refreshWhenOnline);
      document.removeEventListener("visibilitychange", refreshWhenOnline);
    };
  }, []);

  return (
    <SessionProvider refetchOnWindowFocus={false}>
      <QueryClientProvider client={queryClient}>
        <SyncManager />
        {children}
      </QueryClientProvider>
    </SessionProvider>
  );
}
