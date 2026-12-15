/** Calendar helpers for Africa/Cairo (v1 notification schedule). */

export const CAIRO_TZ = 'Africa/Cairo';

/** YYYY-MM-DD in Africa/Cairo. */
export function cairoDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Date whose local Y-M-D matches Cairo's calendar day.
 * Assumes the API host timezone is UTC (typical on Railway).
 */
export function cairoLocalDate(now = new Date()): Date {
  const key = cairoDayKey(now);
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}
