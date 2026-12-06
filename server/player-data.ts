/** Pure player overlay logic, separated from persistence so SQLite/PostgreSQL loaders share identical behavior. */
export interface PlayerDataRow { pid: string; data: string }

function deepMerge(a: any, b: any): any {
  const out = { ...a };
  for (const k of Object.keys(b || {})) {
    if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) && a[k] && typeof a[k] === "object") out[k] = deepMerge(a[k], b[k]);
    else out[k] = b[k];
  }
  return out;
}

/** Apply custom-player rows first, then edits; ignore edits for unknown base players. */
export function mergePlayerRows<T extends Record<string, any>>(
  base: Record<string, T>,
  overrides: readonly PlayerDataRow[],
  customs: readonly PlayerDataRow[],
): Record<string, T> {
  const players: Record<string, T> = { ...base };
  for (const row of customs) players[row.pid] = { ...JSON.parse(row.data), id: row.pid, custom: true } as T;
  for (const row of overrides) {
    if (players[row.pid]) players[row.pid] = { ...deepMerge(players[row.pid], JSON.parse(row.data)), edited: true } as T;
  }
  return players;
}
