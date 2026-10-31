/**
 * Shared types, event contracts and DataChannel protocol used by both
 * the Fastify backend and the Next.js frontend.
 *
 * This package is consumed as raw TypeScript (tsx on the server,
 * transpilePackages on the frontend) so no build step is required.
 */

// ─────────────────────────────────────────────────────────────
// Domain types
// ─────────────────────────────────────────────────────────────

export type TransferRole = 'sender' | 'receiver';

export type TransferStatus = 'active' | 'consumed' | 'expired';

export type TransferPhase =
  | 'idle'
  | 'creating'
  | 'waiting'
  | 'receiver-connected'
  | 'connecting'
  | 'connected'
  | 'transferring'
  | 'complete'
  | 'expired'
  | 'consumed'
  | 'error'
  | 'sender-unavailable';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface TransferInfo {
  token: string;
  code: string;
  expiresAt: string; // ISO 8601
  ttlSeconds: number;
  oneTime: boolean;
  status: TransferStatus;
  text?: string;
}

export interface AppConfig {
  iceServers: IceServerConfig[];
  maxChars: number;
  ttlOptions: { label: string; value: number }[];
}

// ─────────────────────────────────────────────────────────────
// REST API
// ─────────────────────────────────────────────────────────────

export interface ApiError {
  success: false;
  error: SocketOrApiErrorCode;
  message: string;
}

export type ApiSuccess<T> = { success: true } & T;

export const TTL_OPTIONS: { label: string; value: number }[] = [
  { label: '5 minutes', value: 300 },
  { label: '10 minutes', value: 600 },
  { label: '30 minutes', value: 1800 },
  { label: '1 hour', value: 3600 },
];

// ─────────────────────────────────────────────────────────────
// Socket.IO event contracts
// ─────────────────────────────────────────────────────────────

/** Client -> Server */
export interface ClientToServerEvents {
  'transfer:join': (
    payload: { token: string; role: TransferRole },
    ack?: (res: { ok: boolean; error?: string; info?: TransferInfo }) => void,
  ) => void;
  'webrtc:offer': (payload: { token: string; sdp: string }) => void;
  'webrtc:answer': (payload: { token: string; sdp: string }) => void;
  'webrtc:ice-candidate': (payload: { token: string; candidate: unknown }) => void;
  'transfer:complete': (payload: { token: string }) => void;
  'transfer:cancel': (payload: { token: string }) => void;
}

/** Server -> Client */
export interface ServerToClientEvents {
  'transfer:ready': (payload: { info: TransferInfo }) => void;
  'transfer:waiting-sender': () => void;
  'transfer:receiver-joined': () => void;
  'transfer:receiver-left': () => void;
  'transfer:peer-disconnected': () => void;
  'webrtc:offer': (payload: { sdp: string }) => void;
  'webrtc:answer': (payload: { sdp: string }) => void;
  'webrtc:ice-candidate': (payload: { candidate: unknown }) => void;
  'transfer:status': (payload: { phase: TransferPhase; message?: string }) => void;
  'transfer:complete': (payload: { consumed: boolean }) => void;
  'transfer:expired': () => void;
  'transfer:error': (payload: { code: SocketOrApiErrorCode; message: string }) => void;
}

export type SocketErrorCode =
  | 'invalid_payload'
  | 'transfer_not_found'
  | 'transfer_expired'
  | 'transfer_consumed'
  | 'sender_unavailable'
  | 'role_conflict'
  | 'rate_limited'
  | 'internal_error';

export type ApiErrorCode =
  | 'validation_error'
  | 'transfer_not_found'
  | 'transfer_expired'
  | 'transfer_consumed'
  | 'rate_limited'
  | 'method_not_allowed'
  | 'internal_error';

export type SocketOrApiErrorCode = SocketErrorCode | ApiErrorCode;

// ─────────────────────────────────────────────────────────────
// WebRTC DataChannel wire protocol
//
// The text itself NEVER touches the signaling server. It is sent
// over the DataChannel using a tiny chunked JSON protocol so that
// arbitrarily large payloads (up to the configured limit) work
// regardless of the SCTP message-size cap.
// ─────────────────────────────────────────────────────────────

export const DC_LABEL = 'text-transfer';
/** Keep chunks well under the common 64 KiB SCTP limit (JSON overhead included). */
export const CHUNK_SIZE = 14_000;

export interface DcMetaMessage {
  type: 'meta';
  totalChunks: number;
  charCount: number;
}

export interface DcChunkMessage {
  type: 'chunk';
  index: number;
  data: string;
}

export interface DcAckMessage {
  type: 'ack';
  charCount: number;
}

export type DcMessage = DcMetaMessage | DcChunkMessage | DcAckMessage;

/** Split text into the ordered DataChannel messages to send. */
export function buildTextMessages(text: string): DcMessage[] {
  const messages: DcMessage[] = [];
  const totalChunks = Math.max(1, Math.ceil(text.length / CHUNK_SIZE));
  messages.push({ type: 'meta', totalChunks, charCount: text.length });
  for (let i = 0; i < totalChunks; i++) {
    messages.push({
      type: 'chunk',
      index: i,
      data: text.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
    });
  }
  return messages;
}

/** Stateful reassembler for the receiving side. */
export class TextAssembler {
  private expected = 0;
  private charCount = 0;
  private chunks: string[] = [];
  private received = 0;

  /** Feed a raw DataChannel message; returns the full text when complete. */
  push(raw: string): string | null {
    let msg: DcMessage;
    try {
      msg = JSON.parse(raw) as DcMessage;
    } catch {
      return null;
    }
    if (msg.type === 'meta') {
      this.expected = msg.totalChunks;
      this.charCount = msg.charCount;
      this.chunks = new Array(msg.totalChunks).fill('');
      this.received = 0;
      return null;
    }
    if (msg.type === 'chunk') {
      if (this.expected === 0 || msg.index < 0 || msg.index >= this.expected) return null;
      if (this.chunks[msg.index] !== undefined && this.chunks[msg.index] !== '') return null;
      this.chunks[msg.index] = msg.data;
      this.received++;
      if (this.received === this.expected) {
        const full = this.chunks.join('');
        if (full.length !== this.charCount) return null;
        return full;
      }
      return null;
    }
    return null;
  }
}

/** Build the ack message sent back over the DataChannel. */
export function buildAck(charCount: number): string {
  const msg: DcAckMessage = { type: 'ack', charCount };
  return JSON.stringify(msg);
}

/** Parse an ack message; returns the char count or null. */
export function parseAck(raw: string): number | null {
  try {
    const msg = JSON.parse(raw) as DcMessage;
    if (msg.type === 'ack' && typeof msg.charCount === 'number') return msg.charCount;
    return null;
  } catch {
    return null;
  }
}
