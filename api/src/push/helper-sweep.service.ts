import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { GoldPriceService } from '../gold/gold-price.service';
import { PushService } from './push.service';
import { FxRateService, type FxCurrency } from './fx-rate.service';
import {
  cairoClock,
  nextSubscriptionRenewal,
  reminderDue,
} from './helper-calendar';
import { quoteMeets } from './helper-watch';
import {
  currencyWatchNotice,
  expiryReminderNotice,
  goldWatchNotice,
  subscriptionReminderNotice,
} from './helper-copy';

const LEASE_MS = 10 * 60 * 1000;
const GOLD_MAX_AGE_MS = 2 * 60 * 60 * 1000;

type NotifyUser = {
  locale: string;
  name: string;
  nameAr: string;
};

type SweepResult = { sent: number; failed: number };

@Injectable()
export class HelperSweepService {
  private log = new Logger(HelperSweepService.name);

  constructor(
    private prisma: PrismaService,
    private push: PushService,
    private fx: FxRateService,
    private gold: GoldPriceService,
  ) {}

  async sweep(now = new Date()) {
    const reminders = await this.sweepReminders(now);
    const markets = await this.sweepMarkets(now);
    return {
      sent: reminders.sent + markets.sent,
      failed: reminders.failed + markets.failed,
    };
  }

  async sweepReminders(now = new Date()): Promise<SweepResult> {
    const clock = cairoClock(now);
    const staleClaim = new Date(now.getTime() - LEASE_MS);
    const eligibleUser = { pushSubscriptions: { some: {} } };
    const freeClaim = {
      OR: [{ claimedAt: null }, { claimedAt: { lt: staleClaim } }],
    };
    const [reminders, expiries] = await Promise.all([
      this.prisma.subscriptionReminder.findMany({
        where: { user: eligibleUser, ...freeClaim },
        include: {
          user: { select: { locale: true, name: true, nameAr: true } },
        },
      }),
      this.prisma.expiryReminder.findMany({
        where: {
          notifiedAt: null,
          expiresOn: { gt: clock.day },
          user: eligibleUser,
          ...freeClaim,
        },
        include: {
          user: { select: { locale: true, name: true, nameAr: true } },
        },
      }),
    ]);

    const monthly = await this.deliverMonthly(reminders, now, staleClaim);
    const expiry = await this.deliverExpiries(expiries, now, staleClaim);
    return {
      sent: monthly.sent + expiry.sent,
      failed: monthly.failed + expiry.failed,
    };
  }

  async sweepMarkets(now = new Date()): Promise<SweepResult> {
    const staleClaim = new Date(now.getTime() - LEASE_MS);
    const eligibleUser = { pushSubscriptions: { some: {} } };
    const freeClaim = {
      OR: [{ claimedAt: null }, { claimedAt: { lt: staleClaim } }],
    };
    const [currencies, golds] = await Promise.all([
      this.prisma.currencyWatch.findMany({
        where: { notifiedAt: null, user: eligibleUser, ...freeClaim },
        include: {
          user: { select: { locale: true, name: true, nameAr: true } },
        },
      }),
      this.prisma.goldWatch.findMany({
        where: { notifiedAt: null, user: eligibleUser, ...freeClaim },
        include: {
          user: { select: { locale: true, name: true, nameAr: true } },
        },
      }),
    ]);

    let sent = 0;
    let failed = 0;
    if (currencies.length) {
      try {
        const quotes = await this.fx.getQuotes(now);
        if (!quotes.stale && !quotes.error) {
          for (const watch of currencies) {
            const quote = quotes.rates[watch.currency as FxCurrency];
            if (!Number.isFinite(quote) || quote <= 0) continue;
            if (!quoteMeets(quote, Number(watch.targetEgp), watch.direction)) {
              continue;
            }
            const result = await this.claimAndSend(
              'currency',
              watch.id,
              now,
              staleClaim,
              watch.userId,
              currencyWatchNotice(
                watch.user,
                watch.currency,
                quote,
                Number(watch.targetEgp),
                watch.direction,
              ),
              { lastQuote: quote, notifiedAt: now },
            );
            sent += result.sent;
            failed += result.failed;
          }
        }
      } catch (error) {
        this.log.warn(error);
      }
    }

    if (golds.length) {
      try {
        const quotes = await this.gold.getQuotes();
        if (this.goldQuotesUsable(quotes, now)) {
          for (const watch of golds) {
            const quote = this.gold.priceFor(
              quotes,
              watch.karat as 18 | 21 | 24,
            );
            if (quote == null || !Number.isFinite(quote) || quote <= 0) continue;
            if (!quoteMeets(quote, Number(watch.targetEgp), watch.direction)) {
              continue;
            }
            const result = await this.claimAndSend(
              'gold',
              watch.id,
              now,
              staleClaim,
              watch.userId,
              goldWatchNotice(
                watch.user,
                watch.karat,
                quote,
                Number(watch.targetEgp),
                watch.direction,
              ),
              { lastQuote: quote, notifiedAt: now },
            );
            sent += result.sent;
            failed += result.failed;
          }
        }
      } catch (error) {
        this.log.warn(error);
      }
    }

    return { sent, failed };
  }

  goldQuotesUsable(
    quotes: {
      stale: boolean;
      error: string | null;
      prices: { karat: number; egpPerGram: number }[];
      updatedAt: string | null;
    },
    now = new Date(),
  ) {
    if (quotes.stale || quotes.error || !quotes.prices.length) return false;
    if (!quotes.updatedAt) return false;
    const age = now.getTime() - Date.parse(quotes.updatedAt);
    if (!Number.isFinite(age) || age < 0 || age > GOLD_MAX_AGE_MS) return false;
    return quotes.prices.some(
      (row) => Number.isFinite(row.egpPerGram) && row.egpPerGram > 0,
    );
  }

  private async deliverMonthly(
    reminders: Array<{
      id: string;
      userId: string;
      name: string;
      renewalDay: number;
      firstRenewsOn: string;
      leadDays: number;
      notifiedPeriod: string | null;
      user: NotifyUser;
    }>,
    now: Date,
    staleClaim: Date,
  ): Promise<SweepResult> {
    const clock = cairoClock(now);
    let sent = 0;
    let failed = 0;
    for (const reminder of reminders) {
      try {
        const eventOn = nextSubscriptionRenewal(
          clock.day,
          reminder.renewalDay,
          reminder.firstRenewsOn || '1970-01-01',
        );
        const period = eventOn.slice(0, 7);
        if (reminder.notifiedPeriod === period) continue;
        if (
          !reminderDue({
            now,
            eventOn,
            leadDays: reminder.leadDays,
          })
        ) {
          continue;
        }
        const result = await this.claimAndSend(
          'subscription',
          reminder.id,
          now,
          staleClaim,
          reminder.userId,
          subscriptionReminderNotice(reminder.user, reminder.name, eventOn),
          { notifiedPeriod: period },
        );
        sent += result.sent;
        failed += result.failed;
      } catch (error) {
        this.log.warn(error);
      }
    }
    return { sent, failed };
  }

  private async deliverExpiries(
    expiries: Array<{
      id: string;
      userId: string;
      label: string;
      expiresOn: string;
      leadDays: number;
      user: NotifyUser;
    }>,
    now: Date,
    staleClaim: Date,
  ): Promise<SweepResult> {
    let sent = 0;
    let failed = 0;
    for (const reminder of expiries) {
      try {
        if (
          !reminderDue({
            now,
            eventOn: reminder.expiresOn,
            leadDays: reminder.leadDays,
          })
        ) {
          continue;
        }
        const result = await this.claimAndSend(
          'expiry',
          reminder.id,
          now,
          staleClaim,
          reminder.userId,
          expiryReminderNotice(
            reminder.user,
            reminder.label,
            reminder.expiresOn,
          ),
          { notifiedAt: now },
        );
        sent += result.sent;
        failed += result.failed;
      } catch (error) {
        this.log.warn(error);
      }
    }
    return { sent, failed };
  }

  private async claimAndSend(
    kind: 'subscription' | 'expiry' | 'currency' | 'gold',
    id: string,
    now: Date,
    staleClaim: Date,
    userId: string,
    payload: {
      title: string;
      body: string;
      url: string;
      kind: string;
    },
    success: Record<string, unknown>,
  ): Promise<SweepResult> {
    const claimedAt = now;
    const period =
      typeof success.notifiedPeriod === 'string'
        ? success.notifiedPeriod
        : null;
    const free = {
      id,
      ...(kind === 'subscription'
        ? {
            OR: [
              { notifiedPeriod: null },
              { notifiedPeriod: { not: period } },
            ],
            AND: [
              {
                OR: [{ claimedAt: null }, { claimedAt: { lt: staleClaim } }],
              },
            ],
          }
        : {
            notifiedAt: null,
            OR: [{ claimedAt: null }, { claimedAt: { lt: staleClaim } }],
          }),
    };
    const claim = await this.updateMany(kind, free, { claimedAt });
    if (!claim.count) return { sent: 0, failed: 0 };
    let delivered = false;
    try {
      delivered = await this.push.deliverToUser(userId, payload as never);
    } catch (error) {
      this.log.warn(error);
    }
    await this.updateMany(
      kind,
      { id, claimedAt },
      delivered ? { claimedAt: null, ...success } : { claimedAt: null },
    );
    return delivered ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
  }

  private updateMany(
    kind: 'subscription' | 'expiry' | 'currency' | 'gold',
    where: Record<string, unknown>,
    data: Record<string, unknown>,
  ) {
    if (kind === 'subscription') {
      return this.prisma.subscriptionReminder.updateMany({
        where: where as never,
        data: data as never,
      });
    }
    if (kind === 'expiry') {
      return this.prisma.expiryReminder.updateMany({
        where: where as never,
        data: data as never,
      });
    }
    if (kind === 'currency') {
      return this.prisma.currencyWatch.updateMany({
        where: where as never,
        data: data as never,
      });
    }
    return this.prisma.goldWatch.updateMany({
      where: where as never,
      data: data as never,
    });
  }
}
