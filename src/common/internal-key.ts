import { timingSafeEqual } from 'crypto';

/** Clave compartida entre backends (cabecera x-internal-key), comparada sin filtrar por tiempo. */
export function validInternalKey(given: string | undefined): boolean {
  const expected = process.env.INTERNAL_API_KEY || '';
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
