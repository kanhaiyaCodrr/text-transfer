import type { TransferStatus } from '../shared.js';

export interface StoredTransfer {
  id: number;
  transferCode: string;
  secureToken: string;
  status: TransferStatus;
  oneTime: boolean;
  textLength: number;
  text?: string | null;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
}

export interface NewTransfer {
  transferCode: string;
  secureToken: string;
  oneTime: boolean;
  textLength: number;
  text?: string | null;
  expiresAt: Date;
}

export interface TransferStore {
  readonly kind: 'mysql' | 'memory';
  create(input: NewTransfer): Promise<StoredTransfer>;
  getByToken(token: string): Promise<StoredTransfer | null>;
  getByCode(code: string): Promise<StoredTransfer | null>;
  codeExists(code: string): Promise<boolean>;
  markConsumed(token: string): Promise<boolean>;
  /** Mark all active transfers past their expiry as expired. Returns count. */
  sweepExpired(now?: Date): Promise<number>;
  ping(): Promise<boolean>;
  close?(): Promise<void>;
}

export function isUsable(t: StoredTransfer | null, now = new Date()): t is StoredTransfer {
  if (!t) return false;
  if (t.status !== 'active') return false;
  if (t.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}
