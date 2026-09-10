/**
 * Socket.IO signaling server.
 *
 * Responsibilities:
 *  - room admission control (valid, unexpired, unconsumed tokens)
 *  - presence (who is the sender / receiver in a room)
 *  - relaying WebRTC offers, answers and ICE candidates
 *  - lifecycle notifications (joined / left / expired / complete)
 *
 * The user's text is NEVER sent over Socket.IO — it flows directly
 * peer-to-peer over the WebRTC DataChannel.
 */
import type { Server as HttpServer } from 'node:http';
import type { FastifyBaseLogger } from 'fastify';
import { Server as IoServer, type Socket } from 'socket.io';
import { z } from 'zod';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  TransferRole,
} from '@text-transfer/shared';
import type { TransferService } from '../services/transfer-service.js';
import { toInfo } from '../services/transfer-service.js';
import type { TransferStore } from '../store/types.js';
import { isUsable } from '../store/types.js';

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const roomName = (token: string) => `transfer:${token}`;

interface RoomMembers {
  sender?: string;
  receiver?: string;
}

const joinSchema = z.object({
  token: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
  role: z.enum(['sender', 'receiver']),
});

const sdpSchema = z.object({
  token: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
  sdp: z.string().min(10).max(200_000),
});

const iceSchema = z.object({
  token: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
  candidate: z.unknown(),
});

const tokenSchema = z.object({
  token: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
});

const nextTick = () => new Promise((r) => setImmediate(r));

export function createSignalingServer(
  httpServer: HttpServer,
  opts: {
    cors: { origin: string[] | boolean };
    transfers: TransferService;
    store: TransferStore;
    log: FastifyBaseLogger;
  },
) {
  const io = new IoServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: opts.cors.origin,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    maxHttpBufferSize: 256 * 1024, // signaling payloads are SDP/ICE only — keep small
    pingInterval: 20_000,
    pingTimeout: 15_000,
  });

  const { transfers, store, log } = opts;

  /** Authoritative room membership (socket adapter membership is async/timing-prone). */
  const rooms = new Map<string, RoomMembers>();

  const getSocket = (id?: string): AppSocket | undefined =>
    id ? (io.sockets.sockets.get(id) as AppSocket | undefined) : undefined;

  const setMember = (token: string, role: TransferRole, socketId: string) => {
    const room = rooms.get(token) ?? {};
    room[role] = socketId;
    rooms.set(token, room);
  };

  const clearMember = (token: string, role: TransferRole, socketId: string) => {
    const room = rooms.get(token);
    if (!room) return;
    if (room[role] === socketId) {
      delete room[role];
      if (!room.sender && !room.receiver) rooms.delete(token);
    }
  };

  // Periodic expiry sweep: mark DB rows expired.
  const sweep = async () => {
    try {
      await store.sweepExpired();
    } catch (err) {
      log.error({ err }, 'expiry sweep failed');
    }
  };
  const sweepTimer = setInterval(sweep, 60_000);
  sweepTimer.unref?.();

  io.on('connection', (socket: AppSocket) => {
    socket.data.role = null;
    socket.data.token = null;

    // ── Join a transfer room ────────────────────────────────
    socket.on('transfer:join', async (payload, ack) => {
      const parsed = joinSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: 'invalid_payload' });
        socket.emit('transfer:error', {
          code: 'invalid_payload',
          message: 'Invalid join request.',
        });
        return;
      }
      const { token, role } = parsed.data;

      const result = await transfers.resolveByToken(token);
      if (!result.ok) {
        ack?.({ ok: false, error: result.code });
        socket.emit('transfer:error', {
          code: result.code,
          message:
            result.code === 'transfer_consumed'
              ? 'This transfer has already been received.'
              : 'This transfer has expired or no longer exists.',
        });
        return;
      }

      const room = rooms.get(token) ?? {};

      // Re-joining with the same role (page refresh / reconnect) is allowed;
      // the previous socket for that role is evicted.
      const existingId = room[role];
      if (existingId && existingId !== socket.id) {
        const existing = getSocket(existingId);
        existing?.leave(roomName(token));
        if (existing) existing.data.role = null;
        existing?.emit('transfer:error', {
          code: 'role_conflict',
          message: 'Another device opened this transfer with the same role.',
        });
      }

      socket.join(roomName(token));
      socket.data.role = role;
      socket.data.token = token;
      setMember(token, role, socket.id);
      ack?.({ ok: true, info: toInfo(result.transfer) });
      log.info({ token: token.slice(0, 8), role }, 'socket joined transfer');

      // Defer notifications so the ack and room state are settled first.
      await nextTick();
      const members = rooms.get(token);
      const sender = getSocket(members?.sender);
      const receiver = getSocket(members?.receiver);

      if (role === 'receiver') {
        if (members?.sender && sender) {
          sender.emit('transfer:receiver-joined');
          socket.emit('transfer:ready', { info: toInfo(result.transfer) });
        } else {
          socket.emit('transfer:waiting-sender');
        }
      } else if (role === 'sender') {
        if (members?.receiver && receiver) {
          socket.emit('transfer:receiver-joined');
          receiver.emit('transfer:ready', { info: toInfo(result.transfer) });
        }
      }
    });

    // ── WebRTC signaling relay ──────────────────────────────
    socket.on('webrtc:offer', async (payload) => {
      const parsed = sdpSchema.safeParse(payload);
      if (!parsed.success || socket.data.role !== 'sender') return;
      const t = await store.getByToken(parsed.data.token);
      if (!isUsable(t)) return;
      getSocket(rooms.get(parsed.data.token)?.receiver)?.emit('webrtc:offer', {
        sdp: parsed.data.sdp,
      });
    });

    socket.on('webrtc:answer', (payload) => {
      const parsed = sdpSchema.safeParse(payload);
      if (!parsed.success || socket.data.role !== 'receiver') return;
      getSocket(rooms.get(parsed.data.token)?.sender)?.emit('webrtc:answer', {
        sdp: parsed.data.sdp,
      });
    });

    socket.on('webrtc:ice-candidate', (payload) => {
      const parsed = iceSchema.safeParse(payload);
      if (!parsed.success) return;
      if (socket.data.token !== parsed.data.token) return;
      const members = rooms.get(parsed.data.token);
      const peerId =
        socket.data.role === 'sender' ? members?.receiver : members?.sender;
      getSocket(peerId)?.emit('webrtc:ice-candidate', { candidate: parsed.data.candidate });
    });

    // ── Transfer completed (text delivered over DataChannel) ─
    socket.on('transfer:complete', async (payload) => {
      const parsed = tokenSchema.safeParse(payload);
      if (!parsed.success) return;
      const { consumed } = await transfers.complete(parsed.data.token);
      io.to(roomName(parsed.data.token)).emit('transfer:complete', { consumed });
      if (consumed) {
        const members = rooms.get(parsed.data.token);
        for (const id of [members?.sender, members?.receiver]) {
          const s = getSocket(id);
          s?.leave(roomName(parsed.data.token));
        }
        rooms.delete(parsed.data.token);
      }
    });

    socket.on('transfer:cancel', (payload) => {
      const parsed = tokenSchema.safeParse(payload);
      if (!parsed.success || socket.data.role !== 'sender') return;
      io.to(roomName(parsed.data.token)).emit('transfer:status', {
        phase: 'error',
        message: 'The sender cancelled this transfer.',
      });
    });

    // ── Disconnect / presence ───────────────────────────────
    socket.on('disconnect', () => {
      const { token, role } = socket.data as {
        token: string | null;
        role: TransferRole | null;
      };
      if (!token || !role) return;

      // Defer so a refresh/reconnect has time to re-join with the same role.
      setTimeout(() => {
        const members = rooms.get(token);
        const currentId = members?.[role];
        // If the role slot still points at us, we are truly gone.
        if (currentId !== socket.id) return;
        clearMember(token, role, socket.id);

        const after = rooms.get(token);
        if (role === 'receiver') {
          getSocket(after?.sender)?.emit('transfer:receiver-left');
        } else {
          getSocket(after?.receiver)?.emit('transfer:peer-disconnected');
        }
      }, 800);
    });
  });

  return io;
}
