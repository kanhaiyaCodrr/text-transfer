/**
 * MySQL schema (Drizzle ORM).
 *
 * IMPORTANT: the user's text is NEVER stored here. This table only holds
 * transfer/session metadata; the text travels peer-to-peer over WebRTC.
 */
import {
  bigint,
  boolean,
  datetime,
  index,
  mysqlEnum,
  mysqlTable,
  int,
  mediumtext,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

export const transfers = mysqlTable(
  'transfers',
  {
    id: bigint('id', { mode: 'number', unsigned: true }).autoincrement().primaryKey(),
    transferCode: varchar('transfer_code', { length: 16 }).notNull(),
    secureToken: varchar('secure_token', { length: 64 }).notNull(),
    status: mysqlEnum('status', ['active', 'consumed', 'expired'])
      .notNull()
      .default('active'),
    oneTime: boolean('one_time').notNull().default(true),
    /** Metadata only: size of the payload that will travel over WebRTC. */
    textLength: int('text_length', { unsigned: true }).notNull().default(0),
    text: mediumtext('text'),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 })
      .notNull()
      .$defaultFn(() => new Date()),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    consumedAt: datetime('consumed_at', { mode: 'date', fsp: 3 }),
  },
  (t) => ({
    codeIdx: uniqueIndex('idx_transfers_code').on(t.transferCode),
    tokenIdx: uniqueIndex('idx_transfers_token').on(t.secureToken),
    statusIdx: index('idx_transfers_status').on(t.status),
    expiresIdx: index('idx_transfers_expires').on(t.expiresAt),
  }),
);

export type TransferRecord = typeof transfers.$inferSelect;
export type NewTransferRecord = typeof transfers.$inferInsert;
