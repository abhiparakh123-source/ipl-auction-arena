/**
 * Framework-independent orchestration for durable PostgreSQL authentication.
 * HTTP and WebSocket adapters can call this service after extracting credentials.
 * The app remains on SQLite until every dependent data path is migrated together.
 */
import {
  createPostgresToken,
  createPostgresUser,
  deletePostgresToken,
  deletePostgresVisitor,
  getPostgresLoginUser,
  getPostgresUserByToken,
  getPostgresUserByVisitor,
  rememberPostgresVisitor,
  upgradePostgresGuest,
  updatePostgresUserProfile,
  verifyPostgresPassword,
  type PostgresLoginUser,
} from "./postgres";
import type { UserRow } from "./db";
import type { IdentityResolver } from "./ws-auth";

export interface PostgresAuthStore {
  getUserByToken(token: string | undefined): Promise<UserRow | undefined>;
  getUserByVisitor(visitor: string | undefined): Promise<UserRow | undefined>;
  getLoginUser(username: string): Promise<PostgresLoginUser | undefined>;
  createUser(input: { id: string; username: string; password: string; guest?: boolean }): Promise<UserRow>;
  upgradeGuest(id: string, username: string, password: string): Promise<UserRow | undefined>;
  verifyPassword(password: string, user: Pick<PostgresLoginUser, "pass" | "salt">): boolean;
  createToken(userId: string): Promise<string>;
  rememberVisitor(visitor: string | undefined, userId: string): Promise<void>;
  deleteToken(token: string | undefined): Promise<void>;
  deleteVisitor(visitor: string | undefined): Promise<void>;
  updateUserProfile(
    id: string,
    patch: { bio?: string | null; avatar?: string | null; privacy?: string; settings?: string },
  ): Promise<UserRow | undefined>;
}

const defaultStore: PostgresAuthStore = {
  getUserByToken: getPostgresUserByToken,
  getUserByVisitor: getPostgresUserByVisitor,
  getLoginUser: getPostgresLoginUser,
  createUser: createPostgresUser,
  upgradeGuest: upgradePostgresGuest,
  verifyPassword: verifyPostgresPassword,
  createToken: createPostgresToken,
  rememberVisitor: rememberPostgresVisitor,
  deleteToken: deletePostgresToken,
  deleteVisitor: deletePostgresVisitor,
  updateUserProfile: updatePostgresUserProfile,
};

import crypto from "node:crypto";

function newUserId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 24);
}

/** Adapt the durable auth service to the HTTP/WebSocket identity resolver contract. */
export function createPostgresIdentityResolver(
  service: Pick<ReturnType<typeof createPostgresAuthService>, "resolveIdentity"> = createPostgresAuthService(),
): IdentityResolver {
  return (token, visitor) => service.resolveIdentity(token, visitor);
}

export function createPostgresAuthService(store: PostgresAuthStore = defaultStore) {
  async function createSession(userId: string, visitor?: string): Promise<string> {
    const token = await store.createToken(userId);
    try {
      await store.rememberVisitor(visitor, userId);
      return token;
    } catch (error) {
      await store.deleteToken(token);
      throw error;
    }
  }

  return {
    /** A valid bearer token takes precedence; visitor identity is the fallback. */
    async resolveIdentity(token?: string, visitor?: string): Promise<UserRow | undefined> {
      const byToken = await store.getUserByToken(token);
      if (byToken) return byToken;
      return store.getUserByVisitor(visitor);
    },

    /** Login is case-insensitive and never issues a session for an invalid password. */
    async login(username: string, password: string, visitor?: string) {
      const account = await store.getLoginUser(username.trim());
      if (!account || !store.verifyPassword(password, account)) return undefined;
      const token = await createSession(account.id, visitor);
      const { pass: _pass, salt: _salt, ...user } = account;
      return { user, token };
    },

    /** Create a durable guest identity; its random password is never exposed. */
    async createGuest(username: string, visitor?: string) {
      const user = await store.createUser({
        id: newUserId(),
        username: username.trim(),
        password: crypto.randomBytes(32).toString("base64url"),
        guest: true,
      });
      const token = await createSession(user.id, visitor);
      return { user, token };
    },

    /** Register a new account or upgrade the current guest without losing its ID. */
    async register(
      username: string,
      password: string,
      visitor?: string,
      currentUser?: UserRow,
    ) {
      let user: UserRow | undefined;
      if (currentUser?.guest) {
        user = await store.upgradeGuest(currentUser.id, username.trim(), password);
        if (!user) return undefined;
      } else {
        user = await store.createUser({
          id: newUserId(),
          username: username.trim(),
          password,
        });
      }
      const token = await createSession(user.id, visitor);
      return { user, token };
    },

    /** Issue a durable token and persist the visitor-to-user association. */
    createSession,

    /** Persist editable account profile fields without exposing storage details to routes. */
    async updateProfile(
      userId: string,
      patch: { bio?: string | null; avatar?: string | null; privacy?: string; settings?: string },
    ): Promise<UserRow | undefined> {
      return store.updateUserProfile(userId, patch);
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
