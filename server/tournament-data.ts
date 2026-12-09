import { buildTournamentGameRecords, type TournamentGameRecord, type TournamentRecordMatch } from "./tournament-records";
import type { Format } from "@shared/game";

export interface TournamentMatchSnapshot {
  stage: string;
  n: number;
  [key: string]: unknown;
}

export interface TournamentMatchRow {
  code: string;
  season: number;
  n: number;
  data: string;
}

export function toTournamentMatchRow(
  code: string,
  season: number,
  match: TournamentMatchSnapshot,
): TournamentMatchRow {
  if (!code || !Number.isInteger(season) || season < 1 || !Number.isInteger(match.n) || match.n < 1) {
    throw new Error("Invalid tournament match identity");
  }
  return { code, season, n: match.n, data: JSON.stringify(match) };
}

export function fromTournamentMatchRow<T extends TournamentMatchSnapshot>(row: TournamentMatchRow): T {
  if (!row || typeof row.code !== "string" || !row.code ||
      !Number.isInteger(row.season) || row.season < 1 ||
      !Number.isInteger(row.n) || row.n < 1 || typeof row.data !== "string") {
    throw new Error("Persisted tournament match row has an invalid identity");
  }
  let match: T;
  try {
    match = JSON.parse(row.data) as T;
  } catch {
    throw new Error("Persisted tournament match contains invalid JSON");
  }
  if (!match || typeof match !== "object" || Array.isArray(match) ||
      match.n !== row.n || typeof match.stage !== "string" || !match.stage) {
    throw new Error("Persisted tournament match failed validation");
  }
  return match;
}

export interface TournamentMatchRpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ error: unknown | null }>;
}

/** Create the atomic Supabase RPC writer without coupling its contract to a live client. */
export function createAtomicTournamentMatchWriter(client: TournamentMatchRpcClient) {
  return async (row: TournamentMatchRow, records: TournamentGameRecord[]): Promise<void> => {
    const { error } = await client.rpc("save_tournament_match_and_records", {
      p_code: row.code,
      p_season: row.season,
      p_n: row.n,
      p_data: row.data,
      p_records: records,
    });
    if (error) throw new Error(`Atomic tournament match and records save failed: ${String(error)}`);
  };
}

export interface TournamentMatchOperations {
  save(row: TournamentMatchRow): Promise<void>;
  saveWithRecords?(row: TournamentMatchRow, records: TournamentGameRecord[]): Promise<void>;
  get(code: string, season: number, n: number): Promise<TournamentMatchRow | null>;
}

/** Async storage seam for durable tournament match results. */
export function createTournamentMatchRepository(operations: TournamentMatchOperations) {
  return {
    save: async (code: string, season: number, match: TournamentMatchSnapshot) =>
      operations.save(toTournamentMatchRow(code, season, match)),
    saveWithRecords: async (code: string, season: number, match: TournamentMatchSnapshot, records: TournamentGameRecord[]) => {
      if (!operations.saveWithRecords) throw new Error("Atomic tournament persistence is not supported by this repository");
      await operations.saveWithRecords(toTournamentMatchRow(code, season, match), records);
    },
    get: async <T extends TournamentMatchSnapshot>(code: string, season: number, n: number): Promise<T | null> => {
      const row = await operations.get(code, season, n);
      if (!row) return null;
      if (row.code !== code || row.season !== season || row.n !== n) {
        throw new Error("Tournament repository returned a row for a different match identity");
      }
      return fromTournamentMatchRow<T>(row);
    },
  };
}


/**
 * Build the season-record rows from the same match snapshot and persist both
 * through the repository's single atomic operation.
 */
export async function persistTournamentMatchWithRecords(
  repository: Pick<ReturnType<typeof createTournamentMatchRepository>, "saveWithRecords">,
  code: string,
  season: number,
  match: TournamentMatchSnapshot & TournamentRecordMatch,
  format: Format = "ipl",
  ts = Date.now(),
): Promise<number> {
  const records = buildTournamentGameRecords(code, season, match, format, ts);
  await repository.saveWithRecords(code, season, match, records);
  return records.length;
}
