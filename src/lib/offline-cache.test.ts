import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDashboardCache,
  readDashboardCache,
  saveDashboardCache,
} from "./offline-cache";

describe("offline dashboard cache", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips dashboard equipment for offline log pages", () => {
    const rows = [
      {
        id: "eq-1",
        name: "Synthetic Branch Pipe",
        requirements: [{ id: "r1" }],
      },
    ];
    saveDashboardCache(rows);
    expect(readDashboardCache()).toEqual(rows);
  });

  it("ignores missing or invalid cache entries", () => {
    expect(readDashboardCache()).toBeUndefined();
    store.set("ett-dashboard-cache", "{");
    expect(readDashboardCache()).toBeUndefined();
  });

  it("clears cached dashboard data on sign-out", () => {
    saveDashboardCache([{ id: "eq-1" }]);
    clearDashboardCache();
    expect(readDashboardCache()).toBeUndefined();
  });
});
