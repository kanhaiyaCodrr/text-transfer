/**
 * In-memory SessionStore — development/test fallback when REDIS_URL is
 * not configured. Single-process only; NOT for production.
 */
import type { SessionData, SessionStore } from './redis.js';

export class MemorySessionStore implements SessionStore {
  readonly kind = 'memory' as const;
  private map = new Map<string, { data: SessionData; expiresAt: number }>();

  async put(data: SessionData, ttlSeconds: number): Promise<void> {
    this.map.set(`transfer:${data.token}`, {
      data,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async get(token: string): Promise<SessionData | null> {
    const entry = this.map.get(`transfer:${token}`);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(`transfer:${token}`);
      return null;
    }
    return entry.data;
  }

  async del(token: string): Promise<void> {
    this.map.delete(`transfer:${token}`);
  }

  async ping(): Promise<boolean> {
    return true;
  }
}
