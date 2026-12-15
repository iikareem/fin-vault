import { cairoDayKey } from './cairo';

describe('cairoDayKey', () => {
  it('returns YYYY-MM-DD', () => {
    const key = cairoDayKey(new Date('2026-06-15T12:00:00.000Z'));
    expect(key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('uses Africa/Cairo calendar day near UTC midnight', () => {
    // 23:30 UTC on June 14 is already June 15 in Cairo (UTC+3 summer).
    const key = cairoDayKey(new Date('2026-06-14T23:30:00.000Z'));
    expect(key).toBe('2026-06-15');
  });
});
