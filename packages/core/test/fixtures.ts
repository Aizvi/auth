import { randomUUID } from 'node:crypto';
import type { AuthAdapter, EmailSender, RefreshSession, User } from '../src';

export function createMemoryAdapter(): AuthAdapter {
  const users = new Map<string, User>();
  const sessions = new Map<string, RefreshSession>();

  return {
    async findUserByEmail(email) {
      for (const user of users.values()) {
        if (user.email === email) {
          return user;
        }
      }
      return null;
    },
    async findUserById(id) {
      return users.get(id) ?? null;
    },
    async createUser(data) {
      const now = new Date().toISOString();
      const user: User = {
        id: randomUUID(),
        email: data.email,
        passwordHash: data.passwordHash,
        isVerified: false,
        verificationCode: data.verificationCode,
        verificationExpiresAt: data.verificationExpiresAt,
        resetCode: null,
        resetExpiresAt: null,
        createdAt: now,
        updatedAt: now,
      };
      users.set(user.id, user);
      return user;
    },
    async updateUser(id, patch) {
      const user = users.get(id);
      if (!user) {
        return;
      }
      users.set(id, { ...user, ...patch });
    },
    async createRefreshSession(data) {
      const id = randomUUID();
      sessions.set(data.tokenHash, {
        id,
        userId: data.userId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
        revokedAt: null,
      });
    },
    async findRefreshSession(tokenHash) {
      return sessions.get(tokenHash) ?? null;
    },
    async revokeRefreshSession(tokenHash) {
      const session = sessions.get(tokenHash);
      if (session) {
        session.revokedAt = new Date().toISOString();
      }
    },
  };
}

export interface MemoryMailer extends EmailSender {
  sentVerification: Array<{ email: string; code: string }>;
  sentReset: Array<{ email: string; code: string }>;
}

export function createMemoryMailer(): MemoryMailer {
  const sentVerification: Array<{ email: string; code: string }> = [];
  const sentReset: Array<{ email: string; code: string }> = [];

  return {
    sentVerification,
    sentReset,
    async sendVerificationEmail(email, code) {
      sentVerification.push({ email, code });
    },
    async sendPasswordResetEmail(email, code) {
      sentReset.push({ email, code });
    },
  };
}
