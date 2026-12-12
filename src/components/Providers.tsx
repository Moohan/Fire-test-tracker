"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider, useSession } from "next-auth/react";
import { useEffect, useRef, useState } from "react";
import SyncManager from "./SyncManager";

function RefreshSessionWhenOnline() {
  const { update } = useSession();
  const updateRef = useRef(update);

  // Keep the callback current without making the listener effect depend on
  // NextAuth update identity, which changes as session/loading state changes.
  useEffect(() => {
    updateRef.current = update;
  }, [update]);

  useEffect(() => {
    // Use SessionProvider's update API so this tab's consumers receive the
    // refreshed session. Never attempt a refresh while offline: NextAuth can
    // otherwise replace a valid in-memory identity with null.
    const refreshWhenOnline = () => {
      if (navigator.onLine && document.visibilityState === "visible") {
        void updateRef.current();
      }
    };

    refreshWhenOnline();
    window.addEventListener("online", refreshWhenOnline);
    document.addEventListener("visibilitychange", refreshWhenOnline);
    return () => {
      window.removeEventListener("online", refreshWhenOnline);
      document.removeEventListener("visibilitychange", refreshWhenOnline);
    };
  }, []);

  return null;
}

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

  return (
    <SessionProvider refetchOnWindowFocus={false}>
      <RefreshSessionWhenOnline />
      <QueryClientProvider client={queryClient}>
        <SyncManager />
        {children}
      </QueryClientProvider>
    </SessionProvider>
  );
}
