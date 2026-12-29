import Link from "next/link";

export default function OfflinePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section
        aria-labelledby="offline-title"
        className="w-full max-w-lg space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
      >
        <p className="text-sm font-bold uppercase tracking-widest text-sfrs-red">
          SFRS Equipment Testing Tracker
        </p>
        <div className="space-y-2">
          <h1 id="offline-title" className="text-2xl font-bold text-slate-900">
            You&apos;re offline
          </h1>
          <p className="text-slate-700">
            The page you requested is not available from this device&apos;s
            offline cache, and a network connection could not be reached.
          </p>
        </div>
        <div className="rounded-md bg-slate-50 p-4 text-sm text-slate-600">
          Pages opened previously may still be available if they were cached.
          Reconnect to the network and try again to load the latest information.
        </div>
        <Link
          href="/"
          prefetch={false}
          className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-sfrs-red px-5 py-3 font-bold text-white hover:bg-sfrs-red/90"
        >
          Return to the dashboard
        </Link>
      </section>
    </main>
  );
}
