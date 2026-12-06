export interface RoomStorageState {
  code: string;
  name: string;
  hostId: string;
  mode: string;
  status: string;
  settings: { isPublic?: boolean };
  members: Array<{ online: boolean; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface RoomStorageRow {
  code: string;
  state: string;
  updated: number;
  host_id: string;
  mode: string;
  public: number;
  status: string;
  name: string;
}

export interface RoomStorageReadRow {
  code: string;
  state: string;
}

export function toRoomStorageRow<T extends RoomStorageState>(state: T, updated = Date.now()): RoomStorageRow {
  return {
    code: state.code,
    state: JSON.stringify(state),
    updated,
    host_id: state.hostId,
    mode: state.mode,
    public: state.settings.isPublic ? 1 : 0,
    status: state.status,
    name: state.name,
  };
}

/** Parse each persisted room independently so one damaged row cannot block recovery. */
export function restoreRoomStorageRows<T extends RoomStorageState>(
  rows: RoomStorageReadRow[],
): { rooms: T[]; errors: { code: string; message: string }[] } {
  const rooms: T[] = [];
  const errors: { code: string; message: string }[] = [];
  for (const row of rows) {
    try {
      const state = JSON.parse(row.state) as T;
      if (!state || typeof state !== "object" || state.code !== row.code || !Array.isArray(state.members)) {
        throw new Error("Persisted room state failed validation");
      }
      for (const member of state.members) member.online = false;
      rooms.push(state);
    } catch (error) {
      errors.push({ code: row.code, message: error instanceof Error ? error.message : "Invalid persisted room state" });
    }
  }
  return { rooms, errors };
}
