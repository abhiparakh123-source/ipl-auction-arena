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


/** Async persistence boundary shared by SQLite and PostgreSQL player-row adapters. */
export interface PlayerRowsRepository {
  loadPlayerRows(): Promise<{
    overrides: readonly PlayerDataRow[];
    customs: readonly PlayerDataRow[];
  }>;
}

/**
 * Load persisted overlays through an injected repository, then apply the same
 * pure merge rules used by both database implementations. This keeps storage
 * I/O out of the player transformation and makes the async boundary testable.
 */
export async function loadMergedPlayerRows<T extends Record<string, any>>(
  base: Record<string, T>,
  repository: PlayerRowsRepository,
): Promise<Record<string, T>> {
  const { overrides, customs } = await repository.loadPlayerRows();
  return mergePlayerRows(base, overrides, customs);
}


/** Build a complete in-memory player catalogue from a durable repository. */
export async function loadPlayerCatalogue<T extends Record<string, any>, S extends { id: string }>(
  base: Record<string, T>,
  repository: PlayerRowsRepository,
  summarize: (player: T) => S,
): Promise<{ players: Record<string, T>; summaries: S[]; summariesById: Record<string, S> }> {
  const players = await loadMergedPlayerRows(base, repository);
  const summaries = Object.values(players).map(summarize);
  return { players, summaries, summariesById: Object.fromEntries(summaries.map((summary) => [summary.id, summary])) };
}


/** Adapt an async player-row loader to the shared repository contract. */
export function createPlayerRowsRepository(
  loadRows: () => Promise<{ overrides: readonly PlayerDataRow[]; customs: readonly PlayerDataRow[] }>,
): PlayerRowsRepository {
  return {
    async loadPlayerRows() {
      const rows = await loadRows();
      return { overrides: rows.overrides, customs: rows.customs };
    },
  };
}
