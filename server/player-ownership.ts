/** Ownership policy shared by SQLite and PostgreSQL player persistence. */
export function canModifyPlayerOwnedBy(ownerId: string | null | undefined, actorId: string): boolean {
  // Rows created before ownership tracking are intentionally treated as legacy,
  // preserving the existing application's ability for any signed-in user to
  // adopt an unowned edit. Once claimed, only that account may change it.
  return !ownerId || ownerId === actorId;
}
