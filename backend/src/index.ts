import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { env, corsOrigins } from './env.js';
import { createTransferStore } from './store/index.js';
import { createSessionStore } from './db/redis.js';
import { TransferService } from './services/transfer-service.js';
import { apiRoutes } from './routes/transfers.js';
import { createSignalingServer } from './websocket/signaling.js';

async function main() {
  const store = await createTransferStore();
  const sessions = await createSessionStore(env.REDIS_URL);
  const transferService = new TransferService(store, sessions);

  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : 'debug',
      transport:
        env.NODE_ENV === 'development'
          ? { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } }
          : undefined,
    },
    bodyLimit: 300 * 1024, // well above the 50k-char text limit; guards abuse
    trustProxy: true,
  });

  // ── CORS: allow configured origins + any netlify.app preview/production ─
  const allowed = corsOrigins();
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowed.includes(origin) || allowed.includes('*')) return cb(null, true);
      try {
        const parsed = new URL(origin);
        const isPrivateLan =
          /^192\.168\./.test(parsed.hostname) ||
          /^10\./.test(parsed.hostname) ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname) ||
          parsed.hostname.endsWith('.local');

        if (
          parsed.hostname.endsWith('netlify.app') ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1' ||
          isPrivateLan ||
          /\.e2b\.app$/.test(parsed.hostname)
        ) {
          return cb(null, true);
        }
      } catch {
        /* invalid url */
      }
      return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  await app.register(helmet, {
    contentSecurityPolicy: env.NODE_ENV === 'production' ? undefined : false,
  });

  // ── Global rate limiting (Redis-backed when available) ───────────────────
  // On limit, return a 429 Error; the global error handler below reshapes it
  // into our JSON envelope.
  await app.register(rateLimit, {
    max: 200,
    timeWindow: '1 minute',
    redis: sessions.rateLimitClient,
    errorResponseBuilder: () =>
      Object.assign(new Error('Too many requests. Please wait a moment and try again.'), {
        statusCode: 429,
      }),
  });

  // ── Error / not-found handlers ───────────────────────────────────────────
  // NOTE: must be registered BEFORE route plugins — error handlers are
  // encapsulated and a child plugin only inherits the handler present when it
  // is created.
  app.setNotFoundHandler((_req, reply) => {
    reply.code(404).send({ success: false, error: 'transfer_not_found', message: 'Not found.' });
  });

  app.setErrorHandler((err, _req, reply) => {
    const e = err as {
      statusCode?: number;
      status?: number;
      code?: string;
      validation?: unknown;
      message: string;
      stack?: string;
    };
    const status = e.statusCode ?? e.status ?? reply.statusCode ?? 500;
    if (status === 429 || e.code === 'FST_ERR_RATE_LIMIT') {
      reply.code(429).send({
        success: false,
        error: 'rate_limited',
        message: 'Too many requests. Please wait a moment and try again.',
      });
      return;
    }
    // Schema validation failures and malformed JSON body-parse errors.
    if (e.validation || status === 400 || (e.code ?? '').startsWith('FST_ERR_CTP_')) {
      reply.code(400).send({
        success: false,
        error: 'validation_error',
        message: 'Invalid request. Please check your input and try again.',
      });
      return;
    }
    app.log.error(
      { err: e.message, stack: env.NODE_ENV === 'development' ? e.stack : undefined },
      'request failed',
    );
    if (env.NODE_ENV === 'production') {
      reply.code(500).send({ success: false, error: 'internal_error', message: 'Internal server error.' });
    } else {
      reply.code(500).send({ success: false, error: 'internal_error', message: e.message });
    }
  });

  // ── Socket.IO signaling (attached to the same HTTP server) ───────────────
  const io = createSignalingServer(app.server, {
    cors: { origin: true },
    transfers: transferService,
    store,
    log: app.log,
  });

  const notifyComplete = (token: string) => {
    io.to(`transfer:${token}`).emit('transfer:complete', { consumed: true });
  };

  // ── Routes ───────────────────────────────────────────────────────────────
  await app.register(apiRoutes, { transfers: transferService, store, sessions, notifyComplete });

  const shutdown = async () => {
    app.log.info('Shutting down…');
    io.close();
    await app.close();
    await store.close?.().catch(() => undefined);
    await sessions.close?.().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  app.log.info(`Text Transfer backend listening on :${env.PORT} (${env.NODE_ENV})`);
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
