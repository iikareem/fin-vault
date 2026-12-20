import {
  HelperScheduler,
  MARKET_MS,
  MAX_TIMEOUT_MS,
  RETRY_MS,
  VOX_MS,
} from './helper-scheduler.service';
import { PrismaService } from '../prisma/prisma.service';
import { VoxService } from './vox.service';
import { HelperSweepService } from './helper-sweep.service';

function emptyFind() {
  return {
    voxAlert: { findMany: jest.fn().mockResolvedValue([]) },
    currencyWatch: { count: jest.fn().mockResolvedValue(0) },
    goldWatch: { count: jest.fn().mockResolvedValue(0) },
    subscriptionReminder: { findMany: jest.fn().mockResolvedValue([]) },
    expiryReminder: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

describe('helper scheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  async function flush() {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  }

  function setup(prismaState: ReturnType<typeof emptyFind>) {
    const vox = { sweep: jest.fn().mockResolvedValue({ failed: 0 }) };
    const helpers = {
      sweepReminders: jest.fn().mockResolvedValue({ sent: 0, failed: 0 }),
      sweepMarkets: jest.fn().mockResolvedValue({ sent: 0, failed: 0 }),
    };
    const scheduler = new HelperScheduler(
      prismaState as unknown as PrismaService,
      vox as unknown as VoxService,
      helpers as unknown as HelperSweepService,
    );
    return { scheduler, vox, helpers, prisma: prismaState };
  }

  it('stays idle without timers, database sweeps or outbound work', async () => {
    jest.setSystemTime(new Date('2026-12-21T07:00:00.000Z'));
    const { scheduler, vox, helpers, prisma } = setup(emptyFind());
    scheduler.onModuleInit();
    await scheduler.reschedule('startup');
    await flush();
    expect(vox.sweep).not.toHaveBeenCalled();
    expect(helpers.sweepMarkets).not.toHaveBeenCalled();
    expect(helpers.sweepReminders).not.toHaveBeenCalled();
    prisma.voxAlert.findMany.mockClear();
    await jest.advanceTimersByTimeAsync(MARKET_MS + VOX_MS);
    await flush();
    expect(prisma.voxAlert.findMany).not.toHaveBeenCalled();
    expect(vox.sweep).not.toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });

  it('catches up eligible VOX and markets at startup, then waits the lane interval', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    prisma.voxAlert.findMany.mockResolvedValue([
      { day: '2026-12-21', end: '23:59', claimedAt: null },
    ]);
    prisma.currencyWatch.count.mockResolvedValue(1);
    const { scheduler, vox, helpers } = setup(prisma);
    scheduler.onModuleInit();
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(1);
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(VOX_MS - 1);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(MARKET_MS - VOX_MS);
    await flush();
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(2);
    scheduler.onModuleDestroy();
  });

  it('sleeps until the next Cairo 09:00 reminder instead of polling', async () => {
    // 21 Dec 2026 08:00 Cairo is 06:00 UTC in winter (UTC+2).
    jest.setSystemTime(new Date('2026-12-21T06:00:00.000Z'));
    const prisma = emptyFind();
    prisma.subscriptionReminder.findMany.mockResolvedValue([
      {
        renewalDay: 24,
        firstRenewsOn: '2026-12-24',
        leadDays: 3,
        notifiedPeriod: null,
        claimedAt: null,
      },
    ]);
    const { scheduler, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(59 * 60 * 1000);
    await flush();
    expect(helpers.sweepReminders).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(60 * 1000);
    await flush();
    expect(helpers.sweepReminders).toHaveBeenCalledTimes(1);
    scheduler.onModuleDestroy();
  });

  it('catches up a due reminder immediately on startup', async () => {
    jest.setSystemTime(new Date('2026-12-21T07:05:00.000Z'));
    const prisma = emptyFind();
    prisma.expiryReminder.findMany.mockResolvedValue([
      { expiresOn: '2026-12-24', leadDays: 3, claimedAt: null },
    ]);
    const { scheduler, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(helpers.sweepReminders).toHaveBeenCalledTimes(1);
    scheduler.onModuleDestroy();
  });

  it('retries a failed send after one minute and recovers a live claim lease', async () => {
    jest.setSystemTime(new Date('2026-12-21T07:05:00.000Z'));
    const prisma = emptyFind();
    prisma.currencyWatch.count.mockResolvedValue(1);
    const { scheduler, helpers } = setup(prisma);
    helpers.sweepMarkets.mockResolvedValueOnce({ sent: 0, failed: 1 });
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(RETRY_MS - 1);
    await flush();
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    await flush();
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(2);
    scheduler.onModuleDestroy();
  });

  it('waits out a live reminder claim instead of spinning', async () => {
    const claimedAt = new Date('2026-12-21T07:00:00.000Z');
    jest.setSystemTime(new Date('2026-12-21T07:05:00.000Z'));
    const prisma = emptyFind();
    prisma.expiryReminder.findMany.mockResolvedValue([
      { expiresOn: '2026-12-24', leadDays: 3, claimedAt },
    ]);
    const { scheduler, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(helpers.sweepReminders).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(5 * 60 * 1000);
    await flush();
    expect(helpers.sweepReminders).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1000);
    await flush();
    expect(helpers.sweepReminders).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(RETRY_MS - 1);
    await flush();
    expect(helpers.sweepReminders).toHaveBeenCalledTimes(1);
    scheduler.onModuleDestroy();
  });

  it('chains long waits without running a sweep early', async () => {
    jest.setSystemTime(new Date('2026-12-01T07:00:00.000Z'));
    const prisma = emptyFind();
    prisma.expiryReminder.findMany.mockResolvedValue([
      { expiresOn: '2026-12-24', leadDays: 3, claimedAt: null },
    ]);
    const { scheduler, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(MAX_TIMEOUT_MS);
    await flush();
    expect(helpers.sweepReminders).not.toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });

  it('keeps existing VOX and market deadlines after an unrelated push subscribe', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    prisma.voxAlert.findMany.mockResolvedValue([
      { day: '2026-12-21', end: '23:59', claimedAt: null },
    ]);
    prisma.currencyWatch.count.mockResolvedValue(1);
    const { scheduler, vox, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(1);
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(VOX_MS / 2);
    await flush();
    await scheduler.reschedule('push-subscribe');
    await flush();
    await jest.advanceTimersByTimeAsync(VOX_MS / 2);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(MARKET_MS - VOX_MS);
    await flush();
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(2);
    scheduler.onModuleDestroy();
  });

  it('rearms a VOX tick without reading market or reminder tables', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    prisma.voxAlert.findMany.mockResolvedValue([
      { day: '2026-12-21', end: '23:59', claimedAt: null },
    ]);
    prisma.currencyWatch.count.mockResolvedValue(1);
    prisma.subscriptionReminder.findMany.mockResolvedValue([
      {
        renewalDay: 31,
        firstRenewsOn: '2026-12-31',
        leadDays: 3,
        notifiedPeriod: null,
        claimedAt: null,
      },
    ]);
    const { scheduler, vox } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    prisma.voxAlert.findMany.mockClear();
    prisma.currencyWatch.count.mockClear();
    prisma.goldWatch.count.mockClear();
    prisma.subscriptionReminder.findMany.mockClear();
    prisma.expiryReminder.findMany.mockClear();
    await jest.advanceTimersByTimeAsync(VOX_MS);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(2);
    expect(prisma.voxAlert.findMany).toHaveBeenCalled();
    expect(prisma.currencyWatch.count).not.toHaveBeenCalled();
    expect(prisma.goldWatch.count).not.toHaveBeenCalled();
    expect(prisma.subscriptionReminder.findMany).not.toHaveBeenCalled();
    expect(prisma.expiryReminder.findMany).not.toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });

  it('chains a far reminder wait without reading the database', async () => {
    jest.setSystemTime(new Date('2026-12-01T07:00:00.000Z'));
    const prisma = emptyFind();
    prisma.expiryReminder.findMany.mockResolvedValue([
      { expiresOn: '2026-12-24', leadDays: 3, claimedAt: null },
    ]);
    const { scheduler, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    prisma.voxAlert.findMany.mockClear();
    prisma.currencyWatch.count.mockClear();
    prisma.goldWatch.count.mockClear();
    prisma.subscriptionReminder.findMany.mockClear();
    prisma.expiryReminder.findMany.mockClear();
    await jest.advanceTimersByTimeAsync(MAX_TIMEOUT_MS);
    await flush();
    expect(helpers.sweepReminders).not.toHaveBeenCalled();
    expect(prisma.voxAlert.findMany).not.toHaveBeenCalled();
    expect(prisma.currencyWatch.count).not.toHaveBeenCalled();
    expect(prisma.goldWatch.count).not.toHaveBeenCalled();
    expect(prisma.subscriptionReminder.findMany).not.toHaveBeenCalled();
    expect(prisma.expiryReminder.findMany).not.toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });

  it('retries after a reschedule database error instead of staying unarmed', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    prisma.currencyWatch.count
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue(1);
    const { scheduler, helpers } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(helpers.sweepMarkets).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(RETRY_MS);
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(helpers.sweepMarkets).toHaveBeenCalledTimes(1);
    scheduler.onModuleDestroy();
  });

  it('retries a failed lane rearm without leaking the rejection', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    prisma.voxAlert.findMany
      .mockResolvedValueOnce([
        { day: '2026-12-21', end: '23:59', claimedAt: null },
      ])
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue([
        { day: '2026-12-21', end: '23:59', claimedAt: null },
      ]);
    const { scheduler, vox } = setup(prisma);
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    await scheduler.reschedule('startup');
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(VOX_MS);
    await flush();
    await jest.advanceTimersByTimeAsync(RETRY_MS);
    await flush();
    expect(unhandled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(VOX_MS);
    await flush();
    expect(vox.sweep.mock.calls.length).toBeGreaterThanOrEqual(2);
    process.off('unhandledRejection', unhandled);
    scheduler.onModuleDestroy();
  });

  it('arms next month when today is the renewal day and this month was never notified', async () => {
    // 31 Dec 2026 10:00 Cairo is 08:00 UTC.
    jest.setSystemTime(new Date('2026-12-31T08:00:00.000Z'));
    const prisma = emptyFind();
    prisma.subscriptionReminder.findMany.mockResolvedValue([
      {
        renewalDay: 31,
        firstRenewsOn: '2026-12-31',
        leadDays: 3,
        notifiedPeriod: null,
        claimedAt: null,
      },
    ]);
    const { scheduler } = setup(prisma);
    const plan = await scheduler.plan(new Date('2026-12-31T08:00:00.000Z'));
    expect(plan.reminderAt).toBe(
      new Date('2027-01-28T07:00:00.000Z').getTime(),
    );
    scheduler.onModuleDestroy();
  });

  it('keeps a newer VOX timer when an older rearm lookup fails', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    const eligible = [{ day: '2026-12-21', end: '23:59', claimedAt: null }];
    let rejectOld: (error: Error) => void = () => undefined;
    let lookups = 0;
    prisma.voxAlert.findMany.mockImplementation(() => {
      lookups += 1;
      if (lookups === 2) {
        return new Promise((_, reject) => {
          rejectOld = reject;
        });
      }
      return Promise.resolve(eligible);
    });
    const { scheduler, vox } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(1);

    const created = scheduler.reschedule('create');
    await created;
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(2);

    rejectOld(new Error('stale vox lookup'));
    await flush();
    await jest.advanceTimersByTimeAsync(VOX_MS);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(3);
    scheduler.onModuleDestroy();
  });

  it('rearms once after a successful rearm retry', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    const eligible = [{ day: '2026-12-21', end: '23:59', claimedAt: null }];
    prisma.voxAlert.findMany
      .mockResolvedValueOnce(eligible)
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValue(eligible);
    const { scheduler, vox } = setup(prisma);
    await scheduler.reschedule('startup');
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(1);
    prisma.voxAlert.findMany.mockClear();
    await jest.advanceTimersByTimeAsync(RETRY_MS);
    await flush();
    expect(prisma.voxAlert.findMany).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(VOX_MS);
    await flush();
    expect(vox.sweep).toHaveBeenCalledTimes(2);
    scheduler.onModuleDestroy();
  });

  it('ignores a stale reschedule after a newer create or delete', async () => {
    jest.setSystemTime(new Date('2026-12-21T10:00:00.000Z'));
    const prisma = emptyFind();
    let release: () => void = () => undefined;
    prisma.currencyWatch.count.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(1);
        }),
    );
    const { scheduler, helpers } = setup(prisma);
    const first = scheduler.reschedule('create');
    prisma.currencyWatch.count.mockResolvedValue(0);
    const second = scheduler.reschedule('delete');
    release();
    await first;
    await second;
    await flush();
    await jest.advanceTimersByTimeAsync(0);
    await flush();
    expect(helpers.sweepMarkets).not.toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });
});
