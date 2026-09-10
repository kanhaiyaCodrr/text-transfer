/**
 * Cryptographically secure token / transfer-code generation.
 * Never uses Math.random() for anything security-sensitive.
 */
import { randomBytes, randomInt } from 'node:crypto';

/**
 * Human-friendly alphabet: uppercase letters + digits with the easily
 * confused characters removed (no 0/O, 1/I/L, etc.).
 */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 30 chars
const CODE_LENGTH = 6;

/** Generate a short, human-readable transfer code, e.g. "X7K92P". */
export function generateTransferCode(length = CODE_LENGTH): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return out;
}

/** Generate a long, unpredictable URL-safe secure token (256 bits of entropy). */
export function generateSecureToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Normalize user-entered codes: uppercase, strip ambiguous look-alikes. */
export function normalizeCode(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^A-Z0-9]/g, '');
}
