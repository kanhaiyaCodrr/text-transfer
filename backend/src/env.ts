/**
 * Centralized, validated environment configuration.
 * Loads the root-level `.env` file (repo root) so frontend and backend
 * share one configuration file.
 */
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
// backend/src -> repo root is two levels up
config({ path: path.resolve(here, '../../.env') });
// Also pick up a backend-local .env if present (takes precedence for overrides).
config({ path: path.resolve(here, '../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  CORS_ORIGIN: z.string().default('http://localhost:3000'),

  MYSQL_DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),

  STUN_SERVER_URL: z.string().default('stun:stun.l.google.com:19302'),
  TURN_SERVER_URL: z.string().optional(),
  TURN_USERNAME: z.string().optional(),
  TURN_PASSWORD: z.string().optional(),

  MAX_TEXT_CHARS: z.coerce.number().int().positive().max(200_000).default(50_000),
  DEFAULT_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(600),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // We deliberately avoid dumping full secrets; just report the bad keys.
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

export const env = parsed.data;

export interface ParsedOrigin {
  exact: string[];
}

export function corsOrigins(): string[] {
  return env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

/** ICE server list handed to browsers. Includes TURN relay for symmetric NAT/firewall traversal. */
export function iceServers() {
  const servers: { urls: string | string[]; username?: string; credential?: string }[] = [
    { urls: [env.STUN_SERVER_URL, 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  ];
  if (env.TURN_SERVER_URL && env.TURN_USERNAME && env.TURN_PASSWORD) {
    servers.push({
      urls: env.TURN_SERVER_URL,
      username: env.TURN_USERNAME,
      credential: env.TURN_PASSWORD,
    });
  } else {
    // Default fallback TURN relay (Open Relay by Metered) to guarantee traversal
    // across strict educational/corporate firewalls, LAN isolation, and symmetric NAT.
    servers.push({
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turns:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    });
  }
  return servers;
}
