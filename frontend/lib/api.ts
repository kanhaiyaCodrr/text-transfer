import type { AppConfig, TransferInfo } from '@text-transfer/shared';
import { apiBaseUrl } from './utils';

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError('server_unavailable', 'Cannot reach the server. Check your connection and try again.', 0);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON response */
  }

  if (!res.ok) {
    const b = body as { error?: string; message?: string } | null;
    throw new ApiError(
      b?.error ?? 'internal_error',
      b?.message ?? 'Request failed. Please try again.',
      res.status,
    );
  }
  return body as T;
}

let configPromise: Promise<{ success: true } & AppConfig> | null = null;

export const api = {
  config: () => {
    if (!configPromise) {
      configPromise = request<{ success: true } & AppConfig>('/api/config').catch((err) => {
        configPromise = null;
        throw err;
      });
    }
    return configPromise;
  },

  createTransfer: (payload: { text: string; ttlSeconds: number; oneTime: boolean }) =>
    request<{ success: true; transfer: TransferInfo }>('/api/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  lookupCode: (code: string) =>
    request<{ success: true; transfer: TransferInfo }>('/api/transfers/lookup', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  getTransfer: (token: string) =>
    request<{ success: true; transfer: TransferInfo }>(`/api/transfers/${encodeURIComponent(token)}`),

  consume: (token: string) =>
    request<{ success: true; consumed: boolean }>('/api/transfers/consume', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
};
