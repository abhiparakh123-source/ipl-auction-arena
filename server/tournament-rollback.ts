/** Run a mutation against a JSON-serializable season, restoring its prior state on failure. */
export function withTournamentStateRollback<T extends object, R>(
  state: T,
  operation: () => R,
): R {
  const snapshot = JSON.parse(JSON.stringify(state)) as T;
  try {
    return operation();
  } catch (error) {
    for (const key of Object.keys(state)) Reflect.deleteProperty(state, key);
    Object.assign(state, snapshot);
    throw error;
  }
}

/** Async counterpart for mutations that must wait for a durable repository commit. */
export async function withTournamentStateRollbackAsync<T extends object, R>(
  state: T,
  operation: () => Promise<R>,
): Promise<R> {
  const snapshot = JSON.parse(JSON.stringify(state)) as T;
  try {
    return await operation();
  } catch (error) {
    for (const key of Object.keys(state)) Reflect.deleteProperty(state, key);
    Object.assign(state, snapshot);
    throw error;
  }
}
