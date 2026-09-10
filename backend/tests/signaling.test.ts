import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeHarness, waitFor, type Harness, type ConnectedClient } from './helpers.js';
import type { TransferInfo } from '@text-transfer/shared';

let h: Harness;

beforeAll(async () => {
  h = await makeHarness();
});
afterAll(async () => {
  await h.close();
});

function join(socket: ConnectedClient, token: string, role: 'sender' | 'receiver') {
  return new Promise<{ ok: boolean; error?: string; info?: TransferInfo }>((resolve) => {
    socket.emit('transfer:join', { token, role }, (ack) => resolve(ack));
  });
}

async function createTransfer(oneTime = true) {
  return h.transfers.create({ textLength: 42, ttlSeconds: 600, oneTime });
}

describe('room admission', () => {
  it('rejects joins for unknown tokens', async () => {
    const s = await h.connected();
    const ack = await join(s, 'A'.repeat(43), 'receiver');
    expect(ack.ok).toBe(false);
    expect(ack.error).toBe('transfer_not_found');
    s.disconnect();
  });

  it('rejects joins for expired transfers and emits a matching error', async () => {
    const t = await h.transfers.create({ textLength: 1, ttlSeconds: -10, oneTime: false });
    const errors: { code: string }[] = [];
    const s = await h.connected((sk) => {
      sk.on('transfer:error', (e) => errors.push(e));
    });
    const ack = await join(s, t.secureToken, 'receiver');
    expect(ack.ok).toBe(false);
    expect(ack.error).toBe('transfer_expired');
    await new Promise((r) => setTimeout(r, 100));
    expect(errors[0]?.code).toBe('transfer_expired');
    s.disconnect();
  });

  it('rejects malformed join payloads', async () => {
    const s = await h.connected();
    const ack = await new Promise<{ ok: boolean }>((resolve) => {
      // @ts-expect-error intentionally invalid payload
      s.emit('transfer:join', { token: 'short', role: 'hacker' }, (a: { ok: boolean }) =>
        resolve(a),
      );
    });
    expect(ack.ok).toBe(false);
    s.disconnect();
  });

  it('tells a receiver when the sender is not connected', async () => {
    const t = await createTransfer();
    const receiver = await h.connected();
    const waiting = waitFor(receiver, 'transfer:waiting-sender');
    await join(receiver, t.secureToken, 'receiver');
    await expect(waiting).resolves.toBeDefined();
    receiver.disconnect();
  });
});

describe('WebRTC signaling relay', () => {
  it('coordinates sender and receiver and relays offer/answer/ICE', async () => {
    const t = await createTransfer(false);

    const received: { offer?: unknown; answer?: unknown; iceR?: unknown; iceS?: unknown; joined?: unknown; ready?: unknown } = {};
    const sender = await h.connected((s) => {
      s.on('transfer:receiver-joined', () => (received.joined = true));
      s.on('webrtc:answer', (p) => (received.answer = p));
      s.on('webrtc:ice-candidate', (p) => (received.iceS = p));
    });
    const receiver = await h.connected((s) => {
      s.on('transfer:ready', () => (received.ready = true));
      s.on('webrtc:offer', (p) => (received.offer = p));
      s.on('webrtc:ice-candidate', (p) => (received.iceR = p));
    });

    expect((await join(sender, t.secureToken, 'sender')).ok).toBe(true);
    expect((await join(receiver, t.secureToken, 'receiver')).ok).toBe(true);

    // Wait for presence propagation (listeners above were attached before
    // the joins, so no events are missed).
    await new Promise((r) => setTimeout(r, 200));
    expect(received.joined).toBe(true);
    expect(received.ready).toBe(true);

    // Sender offers -> receiver gets SDP.
    sender.emit('webrtc:offer', { token: t.secureToken, sdp: 'v=0\r\no=fake-offer' });
    await waitFor(receiver, 'webrtc:offer');
    expect(received.offer).toEqual({ sdp: expect.stringContaining('fake-offer') });

    // Receiver answers -> sender gets SDP.
    receiver.emit('webrtc:answer', { token: t.secureToken, sdp: 'v=0\r\no=fake-answer' });
    await waitFor(sender, 'webrtc:answer');
    expect(received.answer).toEqual({ sdp: expect.stringContaining('fake-answer') });

    // ICE candidates relay both directions.
    sender.emit('webrtc:ice-candidate', { token: t.secureToken, candidate: { candidate: 'cand-1' } });
    await waitFor(receiver, 'webrtc:ice-candidate');
    expect(received.iceR).toEqual({ candidate: { candidate: 'cand-1' } });

    receiver.emit('webrtc:ice-candidate', { token: t.secureToken, candidate: { candidate: 'cand-2' } });
    await waitFor(sender, 'webrtc:ice-candidate');
    expect(received.iceS).toEqual({ candidate: { candidate: 'cand-2' } });

    sender.disconnect();
    receiver.disconnect();
  });

  it('ignores offers from non-sender roles (a receiver cannot inject offers)', async () => {
    const t = await createTransfer(false);
    const gotOffer: unknown[] = [];
    const receiver = await h.connected((s) => {
      s.on('webrtc:offer', (p) => gotOffer.push(p));
    });
    await join(receiver, t.secureToken, 'receiver');
    receiver.emit('webrtc:offer', { token: t.secureToken, sdp: 'sneaky' });
    await new Promise((r) => setTimeout(r, 150));
    expect(gotOffer).toHaveLength(0);
    receiver.disconnect();
  });

  it('notifies the sender when the receiver leaves', async () => {
    const t = await createTransfer(false);
    const sender = await h.connected();
    const receiver = await h.connected();
    await join(sender, t.secureToken, 'sender');
    await join(receiver, t.secureToken, 'receiver');
    await waitFor(sender, 'transfer:receiver-joined');

    const left = waitFor(sender, 'transfer:receiver-left', 5000);
    receiver.disconnect();
    await expect(left).resolves.toBeDefined();
    sender.disconnect();
  });
});

describe('one-time completion', () => {
  it('invalidates the session after transfer:complete and rejects new joins', async () => {
    const t = await createTransfer(true);
    const sender = await h.connected();
    await join(sender, t.secureToken, 'sender');
    const complete = waitFor(sender, 'transfer:complete');
    sender.emit('transfer:complete', { token: t.secureToken });
    await expect(complete).resolves.toMatchObject({ consumed: true });
    await new Promise((r) => setTimeout(r, 100));

    const late = await h.connected();
    const ack = await join(late, t.secureToken, 'receiver');
    expect(ack.ok).toBe(false);
    expect(ack.error).toBe('transfer_consumed');
    sender.disconnect();
    late.disconnect();
  });
});
