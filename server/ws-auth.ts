import type { IncomingMessage } from "node:http";
import type { UserRow } from "./db";

export type IdentityResolver = (
  token: string | undefined,
  visitor: string | undefined,
) => Promise<UserRow | undefined>;

export function getWebSocketCredentials(req: IncomingMessage): {
  token: string | undefined;
  visitor: string | undefined;
} {
  const url = new URL(req.url || "/", "http://localhost");
  const token = url.searchParams.get("token") || undefined;
  const visitor =
    (req.headers["x-visitor-id"] as string | undefined) ||
    url.searchParams.get("visitor") ||
    undefined;
  return { token, visitor };
}

/** Resolve socket identity through an injected store, keeping auth policy shared with HTTP. */
export async function resolveWebSocketIdentity(
  req: IncomingMessage,
  resolveIdentity: IdentityResolver,
): Promise<UserRow | undefined> {
  const { token, visitor } = getWebSocketCredentials(req);
  return resolveIdentity(token, visitor);
}
