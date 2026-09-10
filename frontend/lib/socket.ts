import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@text-transfer/shared';
import { apiBaseUrl } from './utils';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Each transfer page creates its own socket connection. Tying the socket
 * lifecycle to the page means room membership / presence on the server
 * stays accurate when the user navigates away.
 */
export function createSocket(): AppSocket {
  return io(apiBaseUrl(), {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 800,
    reconnectionAttempts: 20,
    timeout: 10_000,
  });
}
