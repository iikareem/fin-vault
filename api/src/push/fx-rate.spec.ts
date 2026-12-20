import {
  FX_SOURCE,
  egpPerUnit,
  isFxFresh,
  parseOpenErApi,
} from './fx-rate.service';

const sample = {
  result: 'success',
  provider: 'https://www.exchangerate-api.com',
  time_last_update_unix: 1797724951,
  time_last_update_utc: 'Sun, 20 Dec 2026 00:02:31 +0000',
  time_next_update_unix: 1797812221,
  time_next_update_utc: 'Mon, 21 Dec 2026 00:17:01 +0000',
  base_code: 'EGP',
  rates: { USD: 0.018469, EUR: 0.017293, SAR: 0.069257, EGP: 1 },
};

describe('FX quotes', () => {
  it('converts EGP-base rates into EGP per USD, EUR and SAR', () => {
    const quotes = parseOpenErApi(sample);
    expect(quotes.source).toBe(FX_SOURCE.name);
    expect(quotes.unit).toBe('EGP per unit');
    expect(quotes.cadence).toBe('daily');
    expect(quotes.updatedAt).toBe('2026-12-20T00:02:31.000Z');
    expect(quotes.nextUpdateAt).toBe('2026-12-21T00:17:01.000Z');
    expect(quotes.rates.USD).toBeCloseTo(1 / 0.018469, 6);
    expect(quotes.rates.EUR).toBeCloseTo(1 / 0.017293, 6);
    expect(quotes.rates.SAR).toBeCloseTo(1 / 0.069257, 6);
  });

  it('rejects missing, zero or inverted quotes and never invents a fallback', () => {
    expect(() => parseOpenErApi({ ...sample, result: 'error' })).toThrow();
    expect(() =>
      parseOpenErApi({ ...sample, rates: { USD: 0.02, EUR: 0.02 } }),
    ).toThrow();
    expect(() =>
      parseOpenErApi({ ...sample, rates: { ...sample.rates, SAR: 0 } }),
    ).toThrow();
    expect(egpPerUnit(0)).toBeNull();
    expect(egpPerUnit(-1)).toBeNull();
  });

  it('treats quotes as stale after the advertised next update plus grace', () => {
    const quotes = parseOpenErApi(sample);
    expect(isFxFresh(quotes, new Date('2026-12-20T12:00:00.000Z'))).toBe(true);
    expect(isFxFresh(quotes, new Date('2026-12-21T12:18:00.000Z'))).toBe(false);
  });
});
