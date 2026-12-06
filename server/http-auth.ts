import type { IncomingMessage } from "node:http";
import type { UserRow } from "./db";
import type { IdentityResolver } from "./ws-auth";

export function getHttpIdentityCredentials(req: Pick<IncomingMessage, "headers">): {
  token: string | undefined;
  visitor: string | undefined;
} {
  const authorization = req.headers.authorization;
  const token =
    typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim() || undefined
      : undefined;
  const visitorHeader = req.headers["x-visitor-id"];
  const visitor = typeof visitorHeader === "string" ? visitorHeader : undefined;
  return { token, visitor };
}

/** Resolve an HTTP request using the same token-first identity policy as WebSockets. */
export async function resolveHttpIdentity(
  req: Pick<IncomingMessage, "headers">,
  resolveIdentity: IdentityResolver,
): Promise<UserRow | undefined> {
  const { token, visitor } = getHttpIdentityCredentials(req);
  return resolveIdentity(token, visitor);
}
