/**
 * Test harness: builds the Fastify app with the in-memory stores
 * (fast, deterministic, no external services) on an ephemeral port,
 * plus a Socket.IO server attached, and exposes connected client sockets.
 */
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { io as ioc, type Socket as ClientSocket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@text-transfer/shared';
import { TransferService } from '../src/services/transfer-service.js';
import { MemoryTransferStore } from '../src/store/memory-store.js';
import { MemorySessionStore } from '../src/db/redis-memory.js';
import { createSignalingServer } from '../src/websocket/signaling.js';
import { apiRoutes } from '../src/routes/transfers.js';

export interface Harness {
  url: string;
  close: () => Promise<void>;
  transfers: TransferService;
  client: () => ClientSocket<ServerToClientEvents, ClientToServerEvents>;
  connected: (
    onEvents?: (s: ClientSocket<ServerToClientEvents, ClientToServerEvents>) => void,
  ) => Promise<ClientSocket<ServerToClientEvents, ClientToServerEvents>>;
}

export async function makeHarness(): Promise<Harness> {
  const app = Fastify({ logger: false });
  const store = new MemoryTransferStore();
  const sessions = new MemorySessionStore();
  const transfers = new TransferService(store, sessions);

  await app.register(rateLimit, {
    max: 200,
    timeWindow: '1 minute',
    errorResponseBuilder: () =>
      Object.assign(new Error('Too many requests.'), { statusCode: 429 }),
  });
  app.setErrorHandler((err: unknown & { statusCode?: number }, _req, reply) => {
    if (err.statusCode === 429) {
      reply.code(429).send({
        success: false,
        error: 'rate_limited',
        message: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    reply.send(err);
  });
  await app.register(apiRoutes, { transfers, store, sessions });

  await app.listen({ port: 0, host: '127.0.0.1' });
  const url = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;

  const io = createSignalingServer(app.server, {
    cors: { origin: true },
    transfers,
    store,
    log: app.log,
  });

  const client = () =>
    ioc(url, {
      transports: ['websocket'],
      forceNew: true,
      autoConnect: false, // tests register listeners before connecting (no missed events)
    }) as ClientSocket<ServerToClientEvents, ClientToServerEvents>;

  /** Create a connected client whose listeners can be attached before opening. */
  const connected = async (
    onEvents?: (s: ClientSocket<ServerToClientEvents, ClientToServerEvents>) => void,
  ) => {
    const s = client();
    onEvents?.(s);
    await new Promise<void>((resolve) => {
      s.on('connect', () => resolve());
      s.connect();
    });
    return s;
  };

  return {
    url,
    transfers,
    client,
    connected,
    close: async () => {
      io.close();
      await app.close();
    },
  };
}

export type ConnectedClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Wait for an event. Resolves `true` for payload-less events (e.g.
 * `transfer:ready`), or the first payload argument otherwise.
 */
export function waitFor<T = unknown>(
  socket: ClientSocket,
  event: string,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);
    const handler = (payload?: T) => {
      clearTimeout(timer);
      socket.off(event, handler);
      // Payload-less events still count as a successful wait.
      resolve((payload === undefined ? (true as T) : payload));
    };
    socket.on(event, handler);
  });
}

export function nextTick(ms = 30) {
  return new Promise((r) => setTimeout(r, ms));
}
