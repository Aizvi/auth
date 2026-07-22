export interface User {
  id: string;
  email: string;
  passwordHash: string;
  isVerified: boolean;
  verificationCode: string | null;
  verificationExpiresAt: string | null;
  resetCode: string | null;
  resetExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
}

export interface RefreshSession {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  verificationCode: string;
  verificationExpiresAt: string;
}

export interface CreateRefreshSessionInput {
  userId: string;
  tokenHash: string;
  expiresAt: string;
}

/**
 * Storage contract the auth core depends on. Implement this against whatever
 * database a project uses (SQLite, Postgres, Mongo, ...) — the core never
 * talks to a database directly.
 */
export interface AuthAdapter {
  findUserByEmail(email: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
  createUser(data: CreateUserInput): Promise<User>;
  updateUser(id: string, patch: Partial<Omit<User, 'id'>>): Promise<void>;
  createRefreshSession(data: CreateRefreshSessionInput): Promise<void>;
  findRefreshSession(tokenHash: string): Promise<RefreshSession | null>;
  revokeRefreshSession(tokenHash: string): Promise<void>;
}

/** Email delivery contract — implement against whatever mail provider a project uses. */
export interface EmailSender {
  sendVerificationEmail(email: string, code: string): Promise<void>;
  sendPasswordResetEmail(email: string, code: string): Promise<void>;
}
