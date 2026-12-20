import { quoteMeets } from './helper-watch';
import { HelperSweepService } from './helper-sweep.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from './push.service';
import { FxRateService } from './fx-rate.service';
import { GoldPriceService } from '../gold/gold-price.service';

const user = { locale: 'en', name: 'Kareem Example', nameAr: '' };

function watch(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    userId: id,
    currency: 'USD',
    karat: 21,
    direction: 'AT_OR_ABOVE',
    targetEgp: 50,
    claimedAt: null,
    notifiedAt: null,
    user,
    ...extra,
  };
}

describe('quote targets', () => {
  it('triggers on equality and respects direction', () => {
    expect(quoteMeets(50, 50, 'AT_OR_ABOVE')).toBe(true);
    expect(quoteMeets(49.99, 50, 'AT_OR_ABOVE')).toBe(false);
    expect(quoteMeets(50, 50, 'AT_OR_BELOW')).toBe(true);
    expect(quoteMeets(50.01, 50, 'AT_OR_BELOW')).toBe(false);
  });

  it('rejects zero or negative quotes in either direction', () => {
    expect(quoteMeets(0, 50, 'AT_OR_BELOW')).toBe(false);
    expect(quoteMeets(-1, 50, 'AT_OR_BELOW')).toBe(false);
    expect(quoteMeets(0, 50, 'AT_OR_ABOVE')).toBe(false);
    expect(quoteMeets(Number.NaN, 50, 'AT_OR_ABOVE')).toBe(false);
  });
});

describe('Daily Helper sweep', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function setup(opts: {
    currencies?: unknown[];
    golds?: unknown[];
    reminders?: unknown[];
    expiries?: unknown[];
    fx?: unknown;
    gold?: unknown;
    sent?: boolean;
  }) {
    const prisma = {
      subscriptionReminder: {
        findMany: jest.fn().mockResolvedValue(opts.reminders ?? []),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      expiryReminder: {
        findMany: jest.fn().mockResolvedValue(opts.expiries ?? []),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      currencyWatch: {
        findMany: jest.fn().mockResolvedValue(opts.currencies ?? []),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      goldWatch: {
        findMany: jest.fn().mockResolvedValue(opts.golds ?? []),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const fx = {
      getQuotes: jest.fn().mockResolvedValue(
        opts.fx ?? {
          stale: false,
          error: null,
          rates: { USD: 54.1, EUR: 57.8, SAR: 14.4 },
        },
      ),
    };
    const gold = {
      getQuotes: jest.fn().mockResolvedValue(
        opts.gold ?? {
          stale: false,
          error: null,
          updatedAt: '2026-12-21T06:50:00.000Z',
          prices: [
            { karat: 18, egpPerGram: 4700 },
            { karat: 21, egpPerGram: 5500 },
            { karat: 24, egpPerGram: 6300 },
          ],
        },
      ),
      priceFor: jest.fn(
        (
          quotes: { prices: { karat: number; egpPerGram: number }[] },
          karat: number,
        ) => quotes.prices.find((row) => row.karat === karat)?.egpPerGram ?? null,
      ),
    };
    const push = {
      deliverToUser: jest.fn().mockResolvedValue(opts.sent ?? true),
    };
    const service = new HelperSweepService(
      prisma as unknown as PrismaService,
      push as unknown as PushService,
      fx as unknown as FxRateService,
      gold as unknown as GoldPriceService,
    );
    return { service, prisma, fx, gold, push };
  }

  it('skips network calls when no eligible subscriber is waiting', async () => {
    const { service, fx, gold } = setup({});
    await service.sweep(new Date('2026-12-21T07:00:00.000Z'));
    expect(fx.getQuotes).not.toHaveBeenCalled();
    expect(gold.getQuotes).not.toHaveBeenCalled();
  });

  it('shares one FX request across five users and stores success only after push', async () => {
    const currencies = ['a', 'b', 'c', 'd', 'e'].map((id) => watch(id));
    const { service, fx, push, prisma } = setup({ currencies, sent: true });
    await service.sweep(new Date('2026-12-21T07:00:00.000Z'));
    expect(fx.getQuotes).toHaveBeenCalledTimes(1);
    expect(push.deliverToUser).toHaveBeenCalledTimes(5);
    expect(push.deliverToUser).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({
        url: '/profile/helpers/currency',
        kind: 'CURRENCY_WATCH',
      }),
    );
    const calls = prisma.currencyWatch.updateMany.mock.calls as Array<
      [{ data?: { notifiedAt?: Date } }]
    >;
    const success = calls.find((call) => call[0]?.data?.notifiedAt);
    expect(success?.[0].data?.notifiedAt).toBeInstanceOf(Date);
  });

  it('skips stale or invalid quotes and does not notify', async () => {
    const { service, push } = setup({
      currencies: [watch('a')],
      fx: { stale: true, error: 'down', rates: { USD: 54, EUR: 57, SAR: 14 } },
    });
    await service.sweep(new Date('2026-12-21T07:00:00.000Z'));
    expect(push.deliverToUser).not.toHaveBeenCalled();
  });

  it('releases a failed send so the next sweep can retry', async () => {
    const { service, prisma } = setup({
      currencies: [watch('a')],
      sent: false,
    });
    await service.sweep(new Date('2026-12-21T07:00:00.000Z'));
    expect(prisma.currencyWatch.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { claimedAt: null } }),
    );
  });

  it('claims only rows that are still unnotified so a stale read cannot send twice', async () => {
    const { service, prisma, push } = setup({
      currencies: [watch('a')],
      sent: true,
    });
    prisma.currencyWatch.updateMany.mockResolvedValueOnce({ count: 0 });
    await service.sweepMarkets(new Date('2026-12-21T07:00:00.000Z'));
    expect(push.deliverToUser).not.toHaveBeenCalled();
    expect(prisma.currencyWatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'a',
          notifiedAt: null,
        }),
      }),
    );
  });

  it('claims a monthly reminder only when that renewal month is still unnotified', async () => {
    const reminders = [
      {
        id: 'r1',
        userId: 'u1',
        name: 'Netflix',
        renewalDay: 31,
        firstRenewsOn: '2026-12-31',
        leadDays: 3,
        notifiedPeriod: null,
        claimedAt: null,
        user,
      },
    ];
    const { service, prisma } = setup({ reminders });
    await service.sweepReminders(new Date('2026-12-28T07:00:00.000Z'));
    expect(prisma.subscriptionReminder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'r1',
          OR: expect.arrayContaining([
            { notifiedPeriod: null },
            { notifiedPeriod: { not: '2026-12' } },
          ]),
        }),
      }),
    );
  });

  it('does not fetch gold when quotes are unused, and isolates a gold failure', async () => {
    const { service, gold, push } = setup({
      currencies: [watch('fx-user')],
      golds: [watch('gold-user')],
    });
    gold.getQuotes.mockRejectedValue(new Error('gold down'));
    await service.sweep(new Date('2026-12-21T07:00:00.000Z'));
    expect(gold.getQuotes).toHaveBeenCalledTimes(1);
    expect(push.deliverToUser).toHaveBeenCalledTimes(1);
    expect(push.deliverToUser).toHaveBeenCalledWith(
      'fx-user',
      expect.objectContaining({ kind: 'CURRENCY_WATCH' }),
    );
  });

  it('sends a Cairo 9am subscription reminder once per renewal month', async () => {
    const reminders = [
      {
        id: 'r1',
        userId: 'u1',
        name: 'Netflix',
        renewalDay: 31,
        firstRenewsOn: '2026-12-31',
        leadDays: 3,
        notifiedPeriod: null,
        claimedAt: null,
        user,
      },
    ];
    const { service, push, prisma } = setup({ reminders });
    await service.sweep(new Date('2026-12-28T07:00:00.000Z'));
    expect(push.deliverToUser).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        url: '/profile/helpers/subscriptions',
        kind: 'SUBSCRIPTION_REMINDER',
      }),
    );
    const calls = prisma.subscriptionReminder.updateMany.mock.calls as Array<
      [{ data?: { notifiedPeriod?: string } }]
    >;
    const success = calls.find((call) => call[0]?.data?.notifiedPeriod);
    expect(success?.[0].data?.notifiedPeriod).toBe('2026-12');
  });

  it('does not remind before a future first renewal date', async () => {
    const reminders = [
      {
        id: 'r1',
        userId: 'u1',
        name: 'Netflix',
        renewalDay: 31,
        firstRenewsOn: '2027-03-31',
        leadDays: 7,
        notifiedPeriod: null,
        claimedAt: null,
        user,
      },
    ];
    const { service, push } = setup({ reminders });
    await service.sweepReminders(new Date('2026-12-28T07:00:00.000Z'));
    expect(push.deliverToUser).not.toHaveBeenCalled();
  });

  it('skips stale or non-positive gold quotes', async () => {
    const stale = setup({
      golds: [watch('g1')],
      gold: {
        stale: false,
        error: null,
        updatedAt: '2026-12-21T03:00:00.000Z',
        prices: [{ karat: 21, egpPerGram: 5500 }],
      },
    });
    await stale.service.sweepMarkets(new Date('2026-12-21T07:00:00.000Z'));
    expect(stale.push.deliverToUser).not.toHaveBeenCalled();

    const zero = setup({
      golds: [watch('g1')],
      gold: {
        stale: false,
        error: null,
        updatedAt: '2026-12-21T06:50:00.000Z',
        prices: [{ karat: 21, egpPerGram: 0 }],
      },
    });
    await zero.service.sweepMarkets(new Date('2026-12-21T07:00:00.000Z'));
    expect(zero.push.deliverToUser).not.toHaveBeenCalled();
  });
});
