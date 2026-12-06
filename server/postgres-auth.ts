/**
 * Framework-independent orchestration for durable PostgreSQL sessions.
 * HTTP and WebSocket adapters should call this service after extracting
 * credentials; keep route handlers together on the async path at cutover.
 */
import {
  createPostgresToken,
  deletePostgresToken,
  deletePostgresVisitor,
  getPostgresUserByToken,
  getPostgresUserByVisitor,
  rememberPostgresVisitor,
} from "./postgres";
import type { UserRow } from "./db";

export interface PostgresAuthStore {
  getUserByToken(token: string | undefined): Promise<UserRow | undefined>;
  getUserByVisitor(visitor: string | undefined): Promise<UserRow | undefined>;
  createToken(userId: string): Promise<string>;
  rememberVisitor(visitor: string | undefined, userId: string): Promise<void>;
  deleteToken(token: string | undefined): Promise<void>;
  deleteVisitor(visitor: string | undefined): Promise<void>;
}

const defaultStore: PostgresAuthStore = {
  getUserByToken: getPostgresUserByToken,
  getUserByVisitor: getPostgresUserByVisitor,
  createToken: createPostgresToken,
  rememberVisitor: rememberPostgresVisitor,
  deleteToken: deletePostgresToken,
  deleteVisitor: deletePostgresVisitor,
};

export function createPostgresAuthService(store: PostgresAuthStore = defaultStore) {
  return {
    /** A valid bearer token takes precedence; visitor identity is the fallback. */
    async resolveIdentity(token?: string, visitor?: string): Promise<UserRow | undefined> {
      const byToken = await store.getUserByToken(token);
      if (byToken) return byToken;
      return store.getUserByVisitor(visitor);
    },

    /** Issue a durable token and persist the visitor-to-user association. */
    async createSession(userId: string, visitor?: string): Promise<string> {
      const token = await store.createToken(userId);
      await store.rememberVisitor(visitor, userId);
      return token;
    },

    /** Remove both forms of browser identity during logout. */
    async endSession(token?: string, visitor?: string): Promise<void> {
      await Promise.all([
        store.deleteToken(token),
        store.deleteVisitor(visitor),
      ]);
    },
  };
}
