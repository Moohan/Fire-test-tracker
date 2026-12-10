export const lockerKey = (location: string | null): string =>
  JSON.stringify(location?.trim() || null);

export const lockerLabel = (key: string): string =>
  JSON.parse(key) ?? "Unassigned";
