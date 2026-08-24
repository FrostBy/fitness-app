import i18n from '@/i18n';

const API_URL = import.meta.env.VITE_API_URL ?? '';

/**
 * Exercise names and instructions are stored per language and resolved server-side,
 * so every request carries the active UI language. Endpoints that ignore `lang`
 * are unaffected — nothing validates unknown query params.
 */
function withLanguage(path: string): string {
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}lang=${i18n.resolvedLanguage ?? 'en'}`;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

export async function api<T = void>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(`${API_URL}/api${withLanguage(path)}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    let code = 'UNKNOWN_ERROR';
    try {
      const data = (await response.json()) as { message?: string | string[] };
      if (typeof data.message === 'string') code = data.message;
    } catch {
      // Non-JSON error body; keep the generic code.
    }
    throw new ApiError(response.status, code);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
