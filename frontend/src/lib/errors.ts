import { ApiError } from './api';
import type { Dict } from '../locales/en';

type Translate = (key: keyof Dict) => string;

/**
 * A failed request, said in the reader's language.
 *
 * The API answers in English ("Appointment not found"), so its message is never shown:
 * the machine code picks a line, then the HTTP status, and anything unmapped degrades to
 * a neutral sentence rather than leaking the server's wording into an Arabic screen.
 */
const BY_CODE: Record<string, keyof Dict> = {
  NOT_FOUND: 'error.notFound',
  FORBIDDEN: 'error.forbidden',
  UNAUTHORIZED: 'error.session',
  CONFLICT: 'error.conflict',
  VALIDATION_ERROR: 'error.badRequest',
};

const BY_STATUS: Record<number, keyof Dict> = {
  400: 'error.badRequest',
  401: 'error.session',
  403: 'error.forbidden',
  404: 'error.notFound',
  409: 'error.conflict',
  422: 'error.badRequest',
  429: 'error.tooMany',
  500: 'error.server',
  502: 'error.server',
  503: 'error.server',
  504: 'error.server',
};

export function errorText(t: Translate, error: unknown, fallback?: string): string {
  if (error instanceof ApiError) {
    if (error.code && BY_CODE[error.code]) return t(BY_CODE[error.code]);
    const key = BY_STATUS[error.status];
    return key ? t(key) : t('error.generic');
  }
  // A rejected fetch never reached the service at all.
  if (error instanceof TypeError) return t('error.network');
  return fallback ?? t('error.generic');
}

/** The names the API listed as blocking an action, when it listed any. */
export function blockingNames(error: unknown, key: string): string[] | null {
  if (!(error instanceof ApiError) || !error.details) return null;
  const value = (error.details as Record<string, unknown>)[key];
  return Array.isArray(value) ? value.map(String) : null;
}
