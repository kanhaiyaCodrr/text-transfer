/**
 * Temporary session state with TTL.
 *
 * Production: Redis (ioredis) — keys like `transfer:<token>` carry the
 * session metadata and EXPIRE automatically. Multi-instance safe, and the
 * same Redis powers the Socket.IO adapter (horizontal signaling scaling)
 * and rate-limit counters.
 * Development fallback: in-memory TTL map (single process only).
 *
 * Redis TTL is a convenience, not the security boundary — every request
 * and every socket event re-validates status + expiry against the store.
 */
import Redis from 'ioredis';
import { MemorySessionStore } from './redis-memory.js';

export { MemorySessionStore };

export interface SessionData {
  token: string;
  code: string;
  oneTime: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface SessionStore {
  readonly kind: 'redis' | 'memory';
  put(data: SessionData, ttlSeconds: number): Promise<void>;
  get(token: string): Promise<SessionData | null>;
  del(token: string): Promise<void>;
  /** Raw client for @fastify/rate-limit (Redis only). */
  rateLimitClient?: Redis;
  /** Dedicated pub/sub client pair for the Socket.IO Redis adapter. */
  createAdapterClients?(): { pubClient: Redis; subClient: Redis } | null;
  /** Publish a cross-instance control message (Redis only). */
  publish?(channel: string, message: string): Promise<void>;
  subscribe?(channel: string, handler: (message: string) => void): Promise<void>;
  ping(): Promise<boolean>;
  close?(): Promise<void>;
}

const key = (token: string) => `transfer:${token}`;

class RedisSessionStore implements SessionStore {
  readonly kind = 'redis' as const;
  private clients: Redis[] = [];
  private pubSubs: Redis[] = [];

  constructor(private url: string) {}

  private spawn(forPubSub = false): Redis {
    const c = new Redis(this.url, {
      maxRetriesPerRequest: null,
      enableOfflineQueue: true,
      retryStrategy: (times) => Math.min(times * 200, 2000),
    });
    (forPubSub ? this.pubSubs : this.clients).push(c);
    return c;
  }

  /** A shared connection for data commands + rate limiting. */
  get rateLimitClient(): Redis {
    return this.data;
  }

  private get data(): Redis {
    if (!this._data) this._data = this.spawn();
    return this._data;
  }
  private _data?: Redis;

  createAdapterClients() {
    const pubClient = this.spawn(true);
    const subClient = pubClient.duplicate();
    this.pubSubs.push(subClient);
    return { pubClient, subClient };
  }

  async publish(channel: string, message: string): Promise<void> {
    await this.data.publish(channel, message);
  }

  async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    const sub = this.spawn(true);
    await sub.subscribe(channel);
    sub.on('message', (ch, msg) => {
      if (ch === channel) handler(msg);
    });
  }

  async put(data: SessionData, ttlSeconds: number): Promise<void> {
    await this.data.set(key(data.token), JSON.stringify(data), 'EX', ttlSeconds);
  }

  async get(token: string): Promise<SessionData | null> {
    const raw = await this.data.get(key(token));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SessionData;
    } catch {
      return null;
    }
  }

  async del(token: string): Promise<void> {
    await this.data.del(key(token));
  }

  async ping(): Promise<boolean> {
    return (await this.data.ping()) === 'PONG';
  }

  async close(): Promise<void> {
    const all = [...this.clients, ...this.pubSubs];
    await Promise.all(all.map((c) => c.quit().catch(() => c.disconnect())));
  }
}

/** Open a short-lived connection just to verify Redis is reachable. */
function verifyConnectivity(url: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const probe = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    const timer = setTimeout(() => {
      probe.disconnect();
      reject(new Error('connect timeout'));
    }, 3000);
    probe.once('ready', () => {
      clearTimeout(timer);
      probe.quit().catch(() => probe.disconnect());
      resolve();
    });
    probe.once('error', (err) => {
      clearTimeout(timer);
      probe.disconnect();
      reject(err);
    });
  });
}

export async function createSessionStore(redisUrl?: string): Promise<SessionStore> {
  if (redisUrl) {
    try {
      await verifyConnectivity(redisUrl);
      console.log('[redis] Session store connected.');
      return new RedisSessionStore(redisUrl);
    } catch (err) {
      console.warn(
        '[redis] Unavailable (%s) — falling back to in-memory sessions (development only).',
        (err as Error).message,
      );
    }
  } else {
    console.warn('[redis] REDIS_URL not set — using in-memory sessions (development only).');
  }
  return new MemorySessionStore();
}
