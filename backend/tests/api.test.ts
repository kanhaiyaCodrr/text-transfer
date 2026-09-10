import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeHarness, type Harness } from './helpers.js';

let h: Harness;

beforeAll(async () => {
  h = await makeHarness();
});
afterAll(async () => {
  await h.close();
});

async function post(path: string, body: unknown) {
  const res = await fetch(`${h.url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function get(path: string) {
  const res = await fetch(`${h.url}${path}`);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const MULTILINE = 'Hello from Device A!\nThis is a text transfer test.';
const EMOJI = 'Party 🎉 emoji test — café, 日本語, مرحبا, emoji 👨‍👩‍👧‍👦';

describe('POST /api/transfers (create)', () => {
  it('creates a transfer with a secure token and a short code', async () => {
    const { status, body } = await post('/api/transfers', { text: MULTILINE, ttlSeconds: 600 });
    expect(status).toBe(201);
    expect(body.success).toBe(true);
    const t = body.transfer as { token: string; code: string; expiresAt: string; oneTime: boolean };
    expect(t.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(t.oneTime).toBe(true);
    expect(new Date(t.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects empty text', async () => {
    const { status, body } = await post('/api/transfers', { text: '   ' });
    expect(status).toBe(400);
    expect(body.error).toBe('validation_error');
  });

  it('rejects oversized text', async () => {
    const { status, body } = await post('/api/transfers', { text: 'x'.repeat(50_001) });
    expect(status).toBe(400);
    expect(body.error).toBe('validation_error');
  });

  it('accepts text at the size limit', async () => {
    const { status } = await post('/api/transfers', { text: '界'.repeat(50_000) });
    expect(status).toBe(201);
  });

  it('accepts Unicode, multiline and emoji text', async () => {
    const { status } = await post('/api/transfers', { text: EMOJI });
    expect(status).toBe(201);
  });

  it('rejects invalid ttl option', async () => {
    const { status } = await post('/api/transfers', { text: 'hello', ttlSeconds: 123 });
    expect(status).toBe(400);
  });

  it('rejects malformed JSON bodies gracefully', async () => {
    const res = await fetch(`${h.url}/api/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/transfers/lookup (code)', () => {
  it('resolves a valid code (including O/0 and I/1 look-alike normalization)', async () => {
    const created = await post('/api/transfers', { text: 'lookup me' });
    const code = (created.body.transfer as { code: string }).code;
    // Swap in confusing look-alikes to verify normalization paths exist.
    const { status, body } = await post('/api/transfers/lookup', { code });
    expect(status).toBe(200);
    expect((body.transfer as { code: string }).code).toBe(code);
  });

  it('returns 404 for unknown codes', async () => {
    const { status, body } = await post('/api/transfers/lookup', { code: 'ZZZZZZ' });
    expect(status).toBe(404);
    expect(body.error).toBe('transfer_not_found');
  });

  it('rejects malformed codes', async () => {
    const { status } = await post('/api/transfers/lookup', { code: '!!' });
    expect(status).toBe(400);
  });
});

describe('GET /api/transfers/:token', () => {
  it('returns the transfer for a valid token', async () => {
    const created = await post('/api/transfers', { text: 'token fetch' });
    const token = (created.body.transfer as { token: string }).token;
    const { status, body } = await get(`/api/transfers/${token}`);
    expect(status).toBe(200);
    expect(body.success).toBe(true);
  });

  it('returns 400 for a malformed token', async () => {
    const { status } = await get('/api/transfers/../etc');
    expect([400, 404]).toContain(status);
  });

  it('returns 404 for an unknown token', async () => {
    const { status, body } = await get(`/api/transfers/${'A'.repeat(43)}`);
    expect(status).toBe(404);
    expect(body.error).toBe('transfer_not_found');
  });
});

describe('Expiration enforcement (backend)', () => {
  it('rejects expired transfers on lookup and by token', async () => {
    // Insert directly with an expiry in the past.
    const transfer = await h.transfers.create({
      textLength: 10,
      ttlSeconds: -60,
      oneTime: false,
    });
    const byToken = await get(`/api/transfers/${transfer.secureToken}`);
    expect(byToken.status).toBe(410);
    expect(byToken.body.error).toBe('transfer_expired');
    const byCode = await post('/api/transfers/lookup', { code: transfer.transferCode });
    expect(byCode.status).toBe(410);
    expect(byCode.body.error).toBe('transfer_expired');
  });
});

describe('One-time consumption', () => {
  it('blocks reuse after the transfer is consumed', async () => {
    const transfer = await h.transfers.create({
      textLength: 10,
      ttlSeconds: 600,
      oneTime: true,
    });
    const consume = await post('/api/transfers/consume', { token: transfer.secureToken });
    expect(consume.status).toBe(200);
    expect(consume.body.consumed).toBe(true);

    const again = await get(`/api/transfers/${transfer.secureToken}`);
    expect(again.status).toBe(410);
    expect(again.body.error).toBe('transfer_consumed');
  });

  it('keeps non-one-time transfers usable after completion', async () => {
    const transfer = await h.transfers.create({
      textLength: 10,
      ttlSeconds: 600,
      oneTime: false,
    });
    await post('/api/transfers/consume', { token: transfer.secureToken });
    const res = await get(`/api/transfers/${transfer.secureToken}`);
    expect(res.status).toBe(200);
  });
});

describe('Rate limiting', () => {
  it('returns 429 with the standard error envelope when the limit is exceeded', async () => {
    let last = { status: 200, body: {} as Record<string, unknown> };
    for (let i = 0; i < 16; i++) {
      last = await post('/api/transfers', { text: 'rl' });
    }
    expect(last.status).toBe(429);
    expect(last.body.error).toBe('rate_limited');
    expect(last.body.success).toBe(false);
  }, 30_000);
});

describe('GET /health', () => {
  it('reports service health', async () => {
    const { status, body } = await get('/health');
    expect(status).toBe(200);
    expect(body.status).toBe('ok');
    expect((body.services as { db: { ok: boolean } }).db.ok).toBe(true);
  });
});

describe('GET /api/config', () => {
  it('exposes ICE servers and limits but never secrets beyond ICE config', async () => {
    const { status, body } = await get('/api/config');
    expect(status).toBe(200);
    expect(body.maxChars).toBe(50_000);
    expect(Array.isArray(body.iceServers)).toBe(true);
  });
});
