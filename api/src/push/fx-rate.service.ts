import { Injectable, Logger } from '@nestjs/common';

export const FX_CURRENCIES = ['USD', 'EUR', 'SAR'] as const;
export type FxCurrency = (typeof FX_CURRENCIES)[number];

export const FX_SOURCE = {
  name: 'ExchangeRate-API',
  url: 'https://open.er-api.com/v6/latest/EGP',
  homepage: 'https://www.exchangerate-api.com',
  attribution: 'Rates By Exchange Rate API',
  attributionUrl: 'https://www.exchangerate-api.com',
  cadence: 'daily' as const,
  unit: 'EGP per unit',
};

const STALE_GRACE_MS = 12 * 60 * 60 * 1000;
const FETCH_MS = 10000;

export type FxQuotes = {
  source: string;
  sourceUrl: string;
  attribution: string;
  attributionUrl: string;
  unit: string;
  cadence: 'daily';
  rates: Record<FxCurrency, number>;
  updatedAt: string;
  nextUpdateAt: string;
  stale: boolean;
  error: string | null;
};

type CacheEntry = {
  quotes: Omit<FxQuotes, 'stale' | 'error'>;
  fetchedAt: number;
};

export function egpPerUnit(foreignPerEgp: number) {
  if (!Number.isFinite(foreignPerEgp) || foreignPerEgp <= 0) return null;
  return 1 / foreignPerEgp;
}

export function parseOpenErApi(
  body: unknown,
): Omit<FxQuotes, 'stale' | 'error'> {
  if (!body || typeof body !== 'object') throw new Error('Invalid FX response');
  const data = body as {
    result?: string;
    base_code?: string;
    time_last_update_unix?: number;
    time_next_update_unix?: number;
    rates?: Record<string, unknown>;
  };
  if (data.result !== 'success' || data.base_code !== 'EGP') {
    throw new Error('Unexpected FX payload');
  }
  const rates = {} as Record<FxCurrency, number>;
  for (const code of FX_CURRENCIES) {
    const value = egpPerUnit(Number(data.rates?.[code]));
    if (value == null) throw new Error(`Missing ${code} rate`);
    rates[code] = value;
  }
  const updated = Number(data.time_last_update_unix);
  const next = Number(data.time_next_update_unix);
  if (!Number.isFinite(updated) || !Number.isFinite(next)) {
    throw new Error('Missing FX timestamps');
  }
  return {
    source: FX_SOURCE.name,
    sourceUrl: FX_SOURCE.url,
    attribution: FX_SOURCE.attribution,
    attributionUrl: FX_SOURCE.attributionUrl,
    unit: FX_SOURCE.unit,
    cadence: FX_SOURCE.cadence,
    rates,
    updatedAt: new Date(updated * 1000).toISOString(),
    nextUpdateAt: new Date(next * 1000).toISOString(),
  };
}

export function isFxFresh(
  quotes: Pick<FxQuotes, 'nextUpdateAt'>,
  now = new Date(),
) {
  const next = Date.parse(quotes.nextUpdateAt);
  if (!Number.isFinite(next)) return false;
  return now.getTime() <= next + STALE_GRACE_MS;
}

@Injectable()
export class FxRateService {
  private readonly log = new Logger(FxRateService.name);
  private cache: CacheEntry | null = null;
  fetchCount = 0;

  resetForTests() {
    this.cache = null;
    this.fetchCount = 0;
  }

  async getQuotes(now = new Date()): Promise<FxQuotes> {
    if (this.cache && isFxFresh(this.cache.quotes, now)) {
      return { ...this.cache.quotes, stale: false, error: null };
    }
    try {
      this.fetchCount += 1;
      const res = await fetch(FX_SOURCE.url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(FETCH_MS),
      });
      if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
      const quotes = parseOpenErApi(await res.json());
      if (!isFxFresh(quotes, now)) throw new Error('FX quote is stale');
      this.cache = { quotes, fetchedAt: now.getTime() };
      return { ...quotes, stale: false, error: null };
    } catch (e) {
      const message = e instanceof Error ? e.message : 'FX fetch failed';
      this.log.warn(`FX fetch failed: ${message}`);
      if (this.cache) {
        return { ...this.cache.quotes, stale: true, error: message };
      }
      return {
        source: FX_SOURCE.name,
        sourceUrl: FX_SOURCE.url,
        attribution: FX_SOURCE.attribution,
        attributionUrl: FX_SOURCE.attributionUrl,
        unit: FX_SOURCE.unit,
        cadence: FX_SOURCE.cadence,
        rates: { USD: NaN, EUR: NaN, SAR: NaN },
        updatedAt: '',
        nextUpdateAt: '',
        stale: true,
        error: message,
      };
    }
  }
}
