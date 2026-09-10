import { z } from 'zod';
import { TTL_OPTIONS } from '@text-transfer/shared';

const ttlValues = TTL_OPTIONS.map((o) => o.value) as [number, ...number[]];

/** Build the create-transfer schema with the configured character limit. */
export function buildCreateTransferSchema(maxChars: number) {
  return z.object({
    text: z
      .string()
      .trim()
      .min(1, 'Text cannot be empty.')
      .max(maxChars, `Text exceeds the maximum of ${maxChars.toLocaleString()} characters.`),
    ttlSeconds: z.coerce
      .number()
      .int()
      .refine((v) => (ttlValues as number[]).includes(v), {
        message: 'Invalid expiration option.',
      })
      .optional(),
    oneTime: z.boolean().optional().default(true),
  });
}

export const lookupSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4)
    .max(16)
    .regex(/^[A-Z0-9]+$/i, 'Transfer codes contain letters and numbers only.'),
});

export const tokenParamSchema = z.object({
  token: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/, 'Malformed transfer token.'),
});

export const consumeSchema = z.object({
  token: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/, 'Malformed transfer token.'),
});
