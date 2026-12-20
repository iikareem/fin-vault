import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { HouseholdKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GoldPriceService } from '../gold/gold-price.service';
import { FxRateService } from './fx-rate.service';
import { cairoClock, nextSubscriptionRenewal } from './helper-calendar';
import { HelperScheduler } from './helper-scheduler.service';
import {
  CreateCurrencyWatchDto,
  CreateExpiryReminderDto,
  CreateGoldWatchDto,
  CreateSubscriptionReminderDto,
} from './dto/helper.dto';

const CAP = 40;

function money(value: Prisma.Decimal | number | null) {
  if (value == null) return null;
  return Math.round(Number(value) * 10000) / 10000;
}

function conflict(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class HelperService {
  constructor(
    private prisma: PrismaService,
    private fx: FxRateService,
    private gold: GoldPriceService,
    private scheduler: HelperScheduler,
  ) {}

  async status(userId: string) {
    const now = cairoClock();
    const [subscriptions, expiries, currency, gold, vox] = await Promise.all([
      this.prisma.subscriptionReminder.count({ where: { userId } }),
      this.prisma.expiryReminder.count({
        where: { userId, notifiedAt: null, expiresOn: { gt: now.day } },
      }),
      this.prisma.currencyWatch.count({
        where: { userId, notifiedAt: null },
      }),
      this.prisma.goldWatch.count({ where: { userId, notifiedAt: null } }),
      this.prisma.voxAlert.count({
        where: {
          userId,
          notifiedAt: null,
          OR: [
            { day: { gt: now.day } },
            { day: now.day, end: { gt: now.time } },
          ],
        },
      }),
    ]);
    return {
      now,
      active: subscriptions + expiries + currency + gold + vox > 0,
      counts: { subscriptions, expiries, currency, gold, vox },
    };
  }

  async listSubscriptions(userId: string) {
    const now = cairoClock();
    const [items, prefill] = await Promise.all([
      this.prisma.subscriptionReminder.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.subscription.findMany({
        where: {
          userId,
          active: true,
          household: { kind: HouseholdKind.PERSONAL },
        },
        select: { id: true, name: true, billingDay: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return {
      now,
      reminderHour: '09:00',
      prefill,
      items: items.map((row) => {
        const nextRenewal = nextSubscriptionRenewal(
          now.day,
          row.renewalDay,
          row.firstRenewsOn,
        );
        const period = nextRenewal.slice(0, 7);
        return {
          id: row.id,
          name: row.name,
          renewalDay: row.renewalDay,
          firstRenewsOn: row.firstRenewsOn,
          leadDays: row.leadDays,
          subscriptionId: row.subscriptionId,
          nextRenewal,
          notified: row.notifiedPeriod === period,
        };
      }),
    };
  }

  async createSubscription(userId: string, dto: CreateSubscriptionReminderDto) {
    await this.assertCap(
      this.prisma.subscriptionReminder.count({ where: { userId } }),
    );
    const now = cairoClock();
    if (dto.renewsOn < now.day) {
      throw new BadRequestException(
        'Choose a current or future renewal date in Cairo',
      );
    }
    const renewalDay = Number(dto.renewsOn.slice(8, 10));
    if (renewalDay < 1 || renewalDay > 31) {
      throw new BadRequestException('Choose a valid renewal date');
    }
    let subscriptionId: string | undefined;
    if (dto.subscriptionId) {
      const linked = await this.prisma.subscription.findFirst({
        where: {
          id: dto.subscriptionId,
          userId,
          household: { kind: HouseholdKind.PERSONAL },
        },
        select: { id: true },
      });
      if (!linked) {
        throw new BadRequestException('Linked subscription was not found');
      }
      subscriptionId = linked.id;
    }
    try {
      const created = await this.prisma.subscriptionReminder.create({
        data: {
          userId,
          name: dto.name,
          renewalDay,
          firstRenewsOn: dto.renewsOn,
          leadDays: dto.leadDays,
          subscriptionId,
        },
      });
      void this.scheduler.reschedule('create');
      return created;
    } catch (error) {
      if (conflict(error)) {
        throw new ConflictException('This reminder already exists');
      }
      throw error;
    }
  }

  async removeSubscription(userId: string, id: string) {
    const result = await this.prisma.subscriptionReminder.deleteMany({
      where: { id, userId },
    });
    void this.scheduler.reschedule('delete');
    return result;
  }

  async listExpiries(userId: string) {
    const now = cairoClock();
    const items = await this.prisma.expiryReminder.findMany({
      where: { userId },
      orderBy: [{ expiresOn: 'asc' }, { createdAt: 'desc' }],
    });
    return {
      now,
      reminderHour: '09:00',
      items: items.map((row) => ({
        id: row.id,
        label: row.label,
        expiresOn: row.expiresOn,
        leadDays: row.leadDays,
        notified: Boolean(row.notifiedAt),
        expired: row.expiresOn <= now.day,
      })),
    };
  }

  async createExpiry(userId: string, dto: CreateExpiryReminderDto) {
    await this.assertCap(
      this.prisma.expiryReminder.count({ where: { userId } }),
    );
    const now = cairoClock();
    if (dto.expiresOn <= now.day) {
      throw new BadRequestException('Choose a future expiry date in Cairo');
    }
    try {
      const created = await this.prisma.expiryReminder.create({
        data: {
          userId,
          label: dto.label,
          expiresOn: dto.expiresOn,
          leadDays: dto.leadDays,
        },
      });
      void this.scheduler.reschedule('create');
      return created;
    } catch (error) {
      if (conflict(error)) {
        throw new ConflictException('This reminder already exists');
      }
      throw error;
    }
  }

  async removeExpiry(userId: string, id: string) {
    const result = await this.prisma.expiryReminder.deleteMany({
      where: { id, userId },
    });
    void this.scheduler.reschedule('delete');
    return result;
  }

  async listCurrency(userId: string) {
    const [items, quotes] = await Promise.all([
      this.prisma.currencyWatch.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.fx.getQuotes(),
    ]);
    return {
      cadenceMinutes: 30,
      quotes: this.publicFx(quotes),
      items: items.map((row) => ({
        id: row.id,
        currency: row.currency,
        direction: row.direction,
        targetEgp: money(row.targetEgp),
        notified: Boolean(row.notifiedAt),
        lastQuote: money(row.lastQuote),
      })),
    };
  }

  async createCurrency(userId: string, dto: CreateCurrencyWatchDto) {
    await this.assertCap(
      this.prisma.currencyWatch.count({ where: { userId } }),
    );
    try {
      const created = await this.prisma.currencyWatch.create({
        data: {
          userId,
          currency: dto.currency,
          direction: dto.direction,
          targetEgp: dto.targetEgp,
        },
      });
      void this.scheduler.reschedule('create');
      return created;
    } catch (error) {
      if (conflict(error)) {
        throw new ConflictException('This watch already exists');
      }
      throw error;
    }
  }

  async removeCurrency(userId: string, id: string) {
    const result = await this.prisma.currencyWatch.deleteMany({
      where: { id, userId },
    });
    void this.scheduler.reschedule('delete');
    return result;
  }

  async listGold(userId: string) {
    const [items, quotes] = await Promise.all([
      this.prisma.goldWatch.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }),
      this.gold.getQuotes(),
    ]);
    return {
      cadenceMinutes: 30,
      quotes: {
        source: 'Naharda',
        sourceUrl: 'https://api.naharda.com/v1/gold',
        unit: quotes.unit || 'EGP per gram',
        cadence: 'cached about 20 minutes; checked every 30 minutes',
        prices: quotes.prices.filter(
          (row) => Number.isFinite(row.egpPerGram) && row.egpPerGram > 0,
        ),
        updatedAt: quotes.updatedAt,
        stale:
          quotes.stale ||
          !quotes.updatedAt ||
          Date.now() - Date.parse(quotes.updatedAt) > 2 * 60 * 60 * 1000,
        error: quotes.error,
      },
      items: items.map((row) => ({
        id: row.id,
        karat: row.karat,
        direction: row.direction,
        targetEgp: money(row.targetEgp),
        notified: Boolean(row.notifiedAt),
        lastQuote: money(row.lastQuote),
      })),
    };
  }

  async createGold(userId: string, dto: CreateGoldWatchDto) {
    await this.assertCap(this.prisma.goldWatch.count({ where: { userId } }));
    try {
      const created = await this.prisma.goldWatch.create({
        data: {
          userId,
          karat: dto.karat,
          direction: dto.direction,
          targetEgp: dto.targetEgp,
        },
      });
      void this.scheduler.reschedule('create');
      return created;
    } catch (error) {
      if (conflict(error)) {
        throw new ConflictException('This watch already exists');
      }
      throw error;
    }
  }

  async removeGold(userId: string, id: string) {
    const result = await this.prisma.goldWatch.deleteMany({
      where: { id, userId },
    });
    void this.scheduler.reschedule('delete');
    return result;
  }

  private publicFx(quotes: Awaited<ReturnType<FxRateService['getQuotes']>>) {
    const usable =
      !quotes.stale &&
      quotes.rates.USD > 0 &&
      quotes.rates.EUR > 0 &&
      quotes.rates.SAR > 0;
    return {
      source: quotes.source,
      sourceUrl: quotes.sourceUrl,
      attribution: quotes.attribution,
      attributionUrl: quotes.attributionUrl,
      unit: quotes.unit,
      cadence: 'Daily reference rates, checked every 30 minutes',
      rates: usable ? quotes.rates : null,
      updatedAt: quotes.updatedAt || null,
      nextUpdateAt: quotes.nextUpdateAt || null,
      stale: quotes.stale || !usable,
      error: quotes.error,
    };
  }

  private async assertCap(count: Promise<number>) {
    if ((await count) >= CAP) {
      throw new BadRequestException(
        'You already have the maximum number of items',
      );
    }
  }
}
