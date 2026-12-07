/** Run a mutation against a JSON-serializable season, restoring its prior state on failure. */
export function withTournamentStateRollback<T extends object, R>(
  state: T,
  operation: () => R,
): R {
  const snapshot = JSON.parse(JSON.stringify(state)) as T;
  try {
    return operation();
  } catch (error) {
    for (const key of Object.keys(state) as Array<keyof T>) delete state[key];
    Object.assign(state, snapshot);
    throw error;
  }
}
