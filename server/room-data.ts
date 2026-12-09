export interface RoomStorageState {
  code: string;
  name: string;
  hostId: string;
  mode: string;
  status: string;
  settings: { isPublic?: boolean };
  members: Array<{ online: boolean }>;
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
      if (
        !state || typeof state !== "object" ||
        typeof state.code !== "string" || state.code !== row.code ||
        typeof state.name !== "string" || typeof state.hostId !== "string" ||
        !state.settings || typeof state.settings !== "object" ||
        !Array.isArray(state.members) || !Array.isArray((state as any).teams)
      ) {
        throw new Error("Persisted room state failed validation");
      }
      for (const member of state.members) {
        if (!member || typeof member !== "object" || typeof (member as any).userId !== "string") {
          throw new Error("Persisted room member failed validation");
        }
        member.online = false;
      }
      rooms.push(state);
    } catch (error) {
      errors.push({ code: row.code, message: error instanceof Error ? error.message : "Invalid persisted room state" });
    }
  }
  return { rooms, errors };
}


export interface RoomPersistenceOperations {
  exists(code: string): Promise<boolean>;
  loadActive(): Promise<RoomStorageReadRow[]>;
  save(state: RoomStorageState, updated?: number): Promise<void>;
  addMember(code: string, userId: string): Promise<void>;
}

/** Stable async boundary shared by SQLite/PostgreSQL room stores and the room engine. */
export function createRoomPersistenceRepository(operations: RoomPersistenceOperations) {
  return {
    exists: (code: string) => operations.exists(code),
    loadActive: () => operations.loadActive(),
    save: (state: RoomStorageState, updated?: number) => operations.save(state, updated),
    addMember: (code: string, userId: string) => operations.addMember(code, userId),
  };
}


/** Serialize asynchronous room writes so a slow earlier save cannot overwrite a newer snapshot. */
export function createRoomPersistenceQueue(
  onError: (error: unknown, label: string) => void = () => undefined,
) {
  let tail: Promise<void> = Promise.resolve();
  return {
    enqueue(operation: () => Promise<void>, label: string): Promise<void> {
      const result = tail.then(operation);
      tail = result.catch((error) => { onError(error, label); });
      return tail;
    },
    /** Await an individual write's result while keeping the shared queue usable after failure. */
    enqueueStrict(operation: () => Promise<void>, label: string): Promise<void> {
      const result = tail.then(operation);
      tail = result.catch((error) => { onError(error, label); });
      return result;
    },
    flush(): Promise<void> {
      return tail;
    },
  };
}


/** Persist a new room before its membership row, preserving the room_members foreign key. */
export async function persistNewRoom(
  repository: Pick<RoomPersistenceOperations, "save" | "addMember">,
  state: RoomStorageState,
  hostId: string,
  updated = Date.now(),
): Promise<void> {
  await repository.save(state, updated);
  await repository.addMember(state.code, hostId);
}


/** Queue a joined member relation before the matching embedded room snapshot. */
export async function persistRoomMemberJoin(
  queue: Pick<ReturnType<typeof createRoomPersistenceQueue>, "enqueueStrict">,
  repository: Pick<RoomPersistenceOperations, "save" | "addMember">,
  state: RoomStorageState,
  userId: string,
  updated = Date.now(),
): Promise<void> {
  const snapshot = JSON.parse(JSON.stringify(state)) as RoomStorageState;
  await queue.enqueueStrict(() => repository.addMember(snapshot.code, userId), "membership save");
  await queue.enqueueStrict(() => repository.save(snapshot, updated), "snapshot save");
}
