/**
 * MySQL-backed TransferStore using Drizzle ORM (mysql2 driver).
 * All queries are parameterized through Drizzle — no string concatenation.
 */
import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import { eq, lte, and } from 'drizzle-orm';
import { transfers, type TransferRecord } from '../db/schema.js';
import type { NewTransfer, StoredTransfer, TransferStore } from './types.js';

function toStored(r: TransferRecord): StoredTransfer {
  return {
    id: r.id,
    transferCode: r.transferCode,
    secureToken: r.secureToken,
    status: r.status,
    oneTime: r.oneTime,
    textLength: r.textLength,
    text: r.text ?? null,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    consumedAt: r.consumedAt,
  };
}

export class MysqlTransferStore implements TransferStore {
  readonly kind = 'mysql' as const;
  private pool: mysql.Pool;
  private db: ReturnType<typeof drizzle>;

  constructor(url: string) {
    this.pool = mysql.createPool({
      uri: url,
      connectionLimit: 10,
      enableKeepAlive: true,
      connectTimeout: 2000,
      // mysql2 receives Date objects and handles them as DATETIME.
      dateStrings: false,
    });
    this.db = drizzle(this.pool, { schema: { transfers }, mode: 'default' });
  }

  async create(input: NewTransfer): Promise<StoredTransfer> {
    const result = await this.db
      .insert(transfers)
      .values({
        transferCode: input.transferCode,
        secureToken: input.secureToken,
        status: 'active',
        oneTime: input.oneTime,
        textLength: input.textLength,
        text: input.text ?? null,
        expiresAt: input.expiresAt,
      });
    // mysql2 returns a ResultSetHeader whose insertId is the new auto-increment id.
    const header = Array.isArray(result) ? result[0] : result;
    const id = Number((header as { insertId?: number | bigint }).insertId);
    if (!Number.isFinite(id) || id <= 0) {
      throw new Error('Could not determine inserted transfer id');
    }
    const created = await this.db
      .select()
      .from(transfers)
      .where(eq(transfers.id, id))
      .limit(1);
    const rec = created[0];
    if (!rec) throw new Error('Failed to reload created transfer');
    return toStored(rec);
  }

  async getByToken(token: string): Promise<StoredTransfer | null> {
    const rows = await this.db
      .select()
      .from(transfers)
      .where(eq(transfers.secureToken, token))
      .limit(1);
    return rows[0] ? toStored(rows[0]) : null;
  }

  async getByCode(code: string): Promise<StoredTransfer | null> {
    const rows = await this.db
      .select()
      .from(transfers)
      .where(eq(transfers.transferCode, code))
      .limit(1);
    return rows[0] ? toStored(rows[0]) : null;
  }

  async codeExists(code: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: transfers.id })
      .from(transfers)
      .where(eq(transfers.transferCode, code))
      .limit(1);
    return rows.length > 0;
  }

  async markConsumed(token: string): Promise<boolean> {
    const res = await this.db
      .update(transfers)
      .set({ status: 'consumed', consumedAt: new Date() })
      .where(and(eq(transfers.secureToken, token), eq(transfers.status, 'active')));
    return (res[0]?.affectedRows ?? 0) > 0;
  }

  async sweepExpired(now = new Date()): Promise<number> {
    const res = await this.db
      .update(transfers)
      .set({ status: 'expired' })
      .where(and(eq(transfers.status, 'active'), lte(transfers.expiresAt, now)));
    return res[0]?.affectedRows ?? 0;
  }

  async ping(): Promise<boolean> {
    const conn = await this.pool.getConnection();
    try {
      await conn.query('SELECT 1');
      return true;
    } finally {
      conn.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
