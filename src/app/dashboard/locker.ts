export const lockerKey = (location: string | null): string =>
  JSON.stringify(location?.trim() || null);

export const lockerLabel = (key: string): string =>
  JSON.parse(key) === null ? "No locker assigned" : `Locker: ${JSON.parse(key)}`;

export const effectiveLocker = (selected: string, lockers: readonly string[]): string =>
  lockers.includes(selected) ? selected : "";
