import type { TournamentGameRecord } from "./tournament-records";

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
  const match = JSON.parse(row.data) as T;
  if (!match || typeof match !== "object" || match.n !== row.n || typeof match.stage !== "string") {
    throw new Error("Persisted tournament match failed validation");
  }
  return match;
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
      return row ? fromTournamentMatchRow<T>(row) : null;
    },
  };
}
