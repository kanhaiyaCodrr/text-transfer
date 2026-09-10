import { env } from '../env.js';
import type { TransferStore } from './types.js';
import { MemoryTransferStore } from './memory-store.js';
import { MysqlTransferStore } from './mysql-store.js';

export * from './types.js';

export async function createTransferStore(): Promise<TransferStore> {
  if (env.MYSQL_DATABASE_URL) {
    const store = new MysqlTransferStore(env.MYSQL_DATABASE_URL);
    try {
      const ok = await store.ping();
      if (ok) {
        console.log('[store] MySQL transfer store connected.');
        return store;
      }
    } catch (err) {
      console.warn(
        '[store] MySQL unavailable (%s) — falling back to in-memory store. Run migrations with `npm run db:migrate`.',
        (err as Error).message,
      );
    }
  } else {
    console.warn('[store] MYSQL_DATABASE_URL not set — using in-memory store (development only).');
  }
  return new MemoryTransferStore();
}
