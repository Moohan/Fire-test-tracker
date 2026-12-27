const DASHBOARD_CACHE_KEY = "ett-dashboard-cache";

export function saveDashboardCache(data: unknown) {
  try {
    sessionStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(data));
  } catch {
    // Private mode or quota issues should not block recording.
  }
}

export function clearDashboardCache() {
  try {
    sessionStorage.removeItem(DASHBOARD_CACHE_KEY);
  } catch {
    // Ignore storage access failures during sign-out.
  }
}

export function readDashboardCache<T>(): T[] | undefined {
  try {
    const raw = sessionStorage.getItem(DASHBOARD_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}
