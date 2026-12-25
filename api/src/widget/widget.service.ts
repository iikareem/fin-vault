import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { nonPeriodCashFlowCategoryFilter } from '../categories/non-spend-categories';
import {
  budgetMonthRange,
  clampBudgetStartDay,
  dateOnlyUtc,
  isoFromDbDate,
} from '../common/calendar';
import { cairoDayKey, cairoLocalDate } from '../push/cairo';
import { WidgetRateLimitException } from './widget-error.filter';
import {
  addDays,
  buildWidgetSummary,
  type WidgetSummary,
} from './widget-summary';

const CACHE_MS = 5 * 60_000;
const WINDOW_MS = 60 * 60_000;
const MAX_PER_WINDOW = 60;
/** Today plus the two full weeks the change compares. */
const HISTORY_DAYS = 14;

@Injectable()
export class WidgetService {
  // Per process: enough for a single API instance. Keyed by token hash.
  private readonly cache = new Map<
    string,
    { expiresAt: number; summary: WidgetSummary }
  >();
  private readonly windows = new Map<
    string,
    { resetAt: number; count: number }
  >();

  constructor(
    private prisma: PrismaService,
    private subscriptions: SubscriptionsService,
  ) {}

  async summary(userId: string, tokenHash: string): Promise<WidgetSummary> {
    const now = new Date();
    this.dropExpired(now.getTime());
    this.countRequest(tokenHash, now.getTime());

    const hit = this.cache.get(tokenHash);
    if (hit) return hit.summary;

    const summary = await this.load(userId, now);
    this.cache.set(tokenHash, {
      expiresAt: now.getTime() + CACHE_MS,
      summary,
    });
    return summary;
  }

  private dropExpired(at: number) {
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= at) this.cache.delete(key);
    }
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= at) this.windows.delete(key);
    }
  }

  private countRequest(tokenHash: string, at: number) {
    const window = this.windows.get(tokenHash) ?? {
      resetAt: at + WINDOW_MS,
      count: 0,
    };
    if (window.count >= MAX_PER_WINDOW) {
      throw new WidgetRateLimitException(
        Math.ceil((window.resetAt - at) / 1000),
      );
    }
    window.count += 1;
    this.windows.set(tokenHash, window);
  }

  /**
   * Reads only. Deliberately not MonthSoftLimitsService.getStatus, which can
   * move last month's savings between wallets.
   */
  private async load(userId: string, now: Date): Promise<WidgetSummary> {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, household: { kind: 'PERSONAL' } },
      orderBy: { createdAt: 'asc' },
      select: {
        householdId: true,
        household: { select: { currency: true } },
        user: { select: { locale: true, budgetMonthStartDay: true } },
      },
    });
    if (!membership) throw new ForbiddenException();

    const { householdId, user } = membership;
    const today = cairoDayKey(now);
    const period = budgetMonthRange(
      cairoLocalDate(now),
      clampBudgetStartDay(user.budgetMonthStartDay),
    );
    const until = dateOnlyUtc(today);
    const inPeriod = { gte: dateOnlyUtc(period.from), lte: until };
    // Same wallet and category rules as the month plan: income counts on every
    // cash wallet, outflow only on Current.
    const wallet = { archived: false, type: 'CASH' as const };
    const base = { householdId, category: nonPeriodCashFlowCategoryFilter };
    const outflow = {
      ...base,
      type: { in: ['EXPENSE' as const, 'REIMBURSEMENT' as const] },
      account: { ...wallet, name: { in: ['Current', 'Cash'] } },
    };

    const [income, spent, days, plan, bills] = await Promise.all([
      this.prisma.transaction.aggregate({
        where: {
          ...base,
          type: 'INCOME',
          account: wallet,
          occurredOn: inPeriod,
        },
        _sum: { amount: true },
      }),
      this.prisma.transaction.aggregate({
        where: { ...outflow, occurredOn: inPeriod },
        _sum: { amount: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['occurredOn'],
        where: {
          ...outflow,
          subscriptionPayment: { is: null },
          occurredOn: {
            gte: dateOnlyUtc(addDays(today, -HISTORY_DAYS)),
            lte: until,
          },
        },
        _sum: { amount: true },
      }),
      this.prisma.monthSoftLimit.findUnique({
        where: {
          householdId_periodKey: { householdId, periodKey: period.key },
        },
        select: { saveTargetAmount: true },
      }),
      this.subscriptions.summary(householdId, userId, period.key, today),
    ]);

    return buildWidgetSummary({
      now,
      today,
      periodTo: period.to,
      locale: user.locale === 'ar' ? 'ar' : 'en',
      currency: membership.household.currency,
      webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
      income: Number(income._sum.amount ?? 0),
      saveTarget: Number(plan?.saveTargetAmount ?? 0),
      outflow: Number(spent._sum.amount ?? 0),
      everydayByDay: Object.fromEntries(
        days.map((d) => [
          isoFromDbDate(d.occurredOn),
          Number(d._sum.amount ?? 0),
        ]),
      ),
      bills: bills.subscriptions
        .filter(
          (b) => b.active && (b.status === 'due' || b.status === 'overdue'),
        )
        .map((b) => ({
          id: b.id,
          name: b.name,
          amount: b.amount,
          dueOn: b.dueOn,
          fromSavings: b.account.name === 'Savings',
        })),
    });
  }
}
