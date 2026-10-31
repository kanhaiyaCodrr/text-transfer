/**
 * In-memory TransferStore — used as a development fallback when
 * MYSQL_DATABASE_URL is not configured. NOT for production (data is
 * lost on restart and it is not shared across instances).
 */
import type { NewTransfer, StoredTransfer, TransferStore } from './types.js';

export class MemoryTransferStore implements TransferStore {
  readonly kind = 'memory' as const;
  private byId = new Map<number, StoredTransfer>();
  private byToken = new Map<string, number>();
  private byCode = new Map<string, number>();
  private nextId = 1;

  async create(input: NewTransfer): Promise<StoredTransfer> {
    const rec: StoredTransfer = {
      id: this.nextId++,
      transferCode: input.transferCode,
      secureToken: input.secureToken,
      status: 'active',
      oneTime: input.oneTime,
      textLength: input.textLength,
      text: input.text ?? null,
      createdAt: new Date(),
      expiresAt: input.expiresAt,
      consumedAt: null,
    };
    this.byId.set(rec.id, rec);
    this.byToken.set(rec.secureToken, rec.id);
    this.byCode.set(rec.transferCode, rec.id);
    return rec;
  }

  async getByToken(token: string): Promise<StoredTransfer | null> {
    const id = this.byToken.get(token);
    return id !== undefined ? (this.byId.get(id) ?? null) : null;
  }

  async getByCode(code: string): Promise<StoredTransfer | null> {
    const id = this.byCode.get(code);
    return id !== undefined ? (this.byId.get(id) ?? null) : null;
  }

  async codeExists(code: string): Promise<boolean> {
    return this.byCode.has(code);
  }

  async markConsumed(token: string): Promise<boolean> {
    const rec = await this.getByToken(token);
    if (!rec || rec.status !== 'active') return false;
    rec.status = 'consumed';
    rec.consumedAt = new Date();
    return true;
  }

  async sweepExpired(now = new Date()): Promise<number> {
    let n = 0;
    for (const rec of this.byId.values()) {
      if (rec.status === 'active' && rec.expiresAt.getTime() <= now.getTime()) {
        rec.status = 'expired';
        n++;
      }
    }
    return n;
  }

  async ping(): Promise<boolean> {
    return true;
  }
}
