import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { TTL_OPTIONS } from '../shared.js';
import { env, iceServers } from '../env.js';
import { buildCreateTransferSchema, consumeSchema, lookupSchema, tokenParamSchema } from '../validation/schemas.js';
import type { TransferService } from '../services/transfer-service.js';
import { toInfo } from '../services/transfer-service.js';
import type { SessionStore } from '../db/redis.js';
import type { TransferStore } from '../store/types.js';

export interface ApiDeps {
  transfers: TransferService;
  store: TransferStore;
  sessions: SessionStore;
  notifyComplete?: (token: string) => void;
}

const ERROR_STATUS: Record<string, number> = {
  validation_error: 400,
  transfer_not_found: 404,
  transfer_expired: 410,
  transfer_consumed: 410,
  rate_limited: 429,
  internal_error: 500,
};

const ERROR_MESSAGES: Record<string, string> = {
  validation_error: 'Please check your input and try again.',
  transfer_not_found: 'No transfer matches that code. Please double-check and try again.',
  transfer_expired: 'This transfer has expired.',
  transfer_consumed: 'This transfer has already been received and can no longer be opened.',
  rate_limited: 'Too many requests. Please wait a moment and try again.',
  internal_error: 'Something went wrong on our end. Please try again.',
};

export function sendError(
  reply: FastifyReply,
  code: keyof typeof ERROR_STATUS,
  message?: string,
) {
  const status = ERROR_STATUS[code] ?? 500;
  reply.code(status).send({
    success: false,
    error: code,
    message: message ?? ERROR_MESSAGES[code] ?? 'Unexpected error.',
  });
}

export const apiRoutes: FastifyPluginAsync<ApiDeps> = async (app, opts) => {
  const { transfers, store, sessions } = opts;

  // ── Health ─────────────────────────────────────────────────
  app.get('/health', async (_req, reply) => {
    const [dbOk, redisOk] = await Promise.all([
      store.ping().catch(() => false),
      sessions.ping().catch(() => false),
    ]);
    reply.code(dbOk && redisOk ? 200 : 503).send({
      status: dbOk && redisOk ? 'ok' : 'degraded',
      uptime: process.uptime(),
      services: {
        db: { kind: store.kind, ok: dbOk },
        redis: { kind: sessions.kind, ok: redisOk },
      },
      timestamp: new Date().toISOString(),
    });
  });

  // ── Public client configuration (ICE servers, limits) ──────
  app.get('/api/config', async (_req, reply) => {
    reply.send({
      success: true,
      iceServers: iceServers(),
      maxChars: env.MAX_TEXT_CHARS,
      ttlOptions: TTL_OPTIONS,
    });
  });

  // ── Create a transfer ──────────────────────────────────────
  app.post('/api/transfers', {
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const parsed = buildCreateTransferSchema(env.MAX_TEXT_CHARS).safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return sendError(reply, 'validation_error', first?.message);
    }
    const { text, ttlSeconds, oneTime } = parsed.data;
    const ttl = ttlSeconds ?? env.DEFAULT_TTL_SECONDS;

    const transfer = await transfers.create({
      text,
      textLength: text.length,
      ttlSeconds: ttl,
      oneTime: oneTime ?? true,
    });

    req.log.info({ code: transfer.transferCode }, 'transfer created');
    reply.code(201).send({ success: true, transfer: toInfo(transfer) });
  });

  // ── Look up a transfer by its short code ───────────────────
  app.post('/api/transfers/lookup', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const parsed = lookupSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 'validation_error', parsed.error.issues[0]?.message);
    }
    const result = await transfers.resolveByCode(parsed.data.code);
    if (!result.ok) return sendError(reply, result.code);
    reply.send({ success: true, transfer: toInfo(result.transfer) });
  });

  // ── Get a transfer by secure token (share link) ────────────
  app.get('/api/transfers/:token', async (req, reply) => {
    const parsed = tokenParamSchema.safeParse(req.params);
    if (!parsed.success) return sendError(reply, 'validation_error', 'Malformed transfer link.');
    const result = await transfers.resolveByToken(parsed.data.token);
    if (!result.ok) return sendError(reply, result.code);
    reply.send({ success: true, transfer: toInfo(result.transfer) });
  });

  // ── Mark a transfer as delivered (one-time invalidation) ───
  app.post('/api/transfers/consume', async (req, reply) => {
    const parsed = consumeSchema.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 'validation_error', 'Malformed transfer token.');
    const existing = await store.getByToken(parsed.data.token);
    if (!existing) return sendError(reply, 'transfer_not_found');
    const { consumed } = await transfers.complete(parsed.data.token);
    opts.notifyComplete?.(parsed.data.token);
    reply.send({ success: true, consumed });
  });
};
