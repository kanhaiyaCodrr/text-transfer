import type { TransferInfo } from '../shared.js';
import { env } from '../env.js';
import { generateSecureToken, generateTransferCode, normalizeCode } from '../lib/codes.js';
import type { SessionStore } from '../db/redis.js';
import { isUsable, type StoredTransfer, type TransferStore } from '../store/types.js';

export type LookupResult =
  | { ok: true; transfer: StoredTransfer }
  | { ok: false; code: 'transfer_not_found' | 'transfer_expired' | 'transfer_consumed' };

export function toInfo(t: StoredTransfer): TransferInfo {
  return {
    token: t.secureToken,
    code: t.transferCode,
    expiresAt: t.expiresAt.toISOString(),
    ttlSeconds: Math.round((t.expiresAt.getTime() - t.createdAt.getTime()) / 1000),
    oneTime: t.oneTime,
    status: t.status,
    text: t.text ?? undefined,
  };
}

export class TransferService {
  constructor(
    private store: TransferStore,
    private sessions: SessionStore,
  ) {}

  /** Create a new transfer session. */
  async create(params: { text?: string; textLength: number; ttlSeconds: number; oneTime: boolean }) {
    const ttl = params.ttlSeconds;
    const expiresAt = new Date(Date.now() + ttl * 1000);

    // Generate a unique human code — retry on the (vanishingly rare) collision.
    let code = generateTransferCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!(await this.store.codeExists(code))) break;
      code = generateTransferCode();
    }

    const token = generateSecureToken();
    const transfer = await this.store.create({
      transferCode: code,
      secureToken: token,
      oneTime: params.oneTime,
      textLength: params.textLength,
      text: params.text ?? null,
      expiresAt,
    });

    await this.sessions.put(
      {
        token,
        code,
        oneTime: params.oneTime,
        createdAt: transfer.createdAt.getTime(),
        expiresAt: expiresAt.getTime(),
      },
      // Small grace period beyond the real expiry so late joins get a clean
      // "expired" answer instead of a missing key.
      ttl + 30,
    );

    return transfer;
  }

  /** Resolve a transfer by secure token, enforcing status + expiry. */
  async resolveByToken(token: string): Promise<LookupResult> {
    const t = await this.store.getByToken(token);
    return this.classify(t);
  }

  /** Resolve a transfer by human code (normalized), enforcing status + expiry. */
  async resolveByCode(rawCode: string): Promise<LookupResult> {
    const code = normalizeCode(rawCode);
    const t = await this.store.getByCode(code);
    return this.classify(t);
  }

  private classify(t: StoredTransfer | null): LookupResult {
    if (!t) return { ok: false, code: 'transfer_not_found' };
    if (t.status === 'consumed') return { ok: false, code: 'transfer_consumed' };
    if (!isUsable(t)) return { ok: false, code: 'transfer_expired' };
    return { ok: true, transfer: t };
  }

  /**
   * Finalize a successful transfer. For one-time transfers the session is
   * invalidated immediately (metadata marked consumed, Redis key deleted).
   */
  async complete(token: string): Promise<{ consumed: boolean }> {
    const t = await this.store.getByToken(token);
    if (!t) return { consumed: false };
    if (t.oneTime) {
      await this.store.markConsumed(token);
      await this.sessions.del(token);
      return { consumed: true };
    }
    return { consumed: false };
  }

  get defaultTtl(): number {
    return env.DEFAULT_TTL_SECONDS;
  }
}
