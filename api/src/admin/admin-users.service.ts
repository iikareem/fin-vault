import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { seedPersonalSpace } from '../households/space-defaults';
import { isAppAdminEmail, isMockUserEmail } from './app-admin';
import { deleteUserCompletely, purgeUserData } from './user-data-purge';

const MS_HOUR = 1000 * 60 * 60;
const MS_DAY = MS_HOUR * 24;
const CAIRO_TZ = 'Africa/Cairo';
const PURGE_TIMEOUT_MS = 120_000;

/** Matches the defaults a new registration gets (see AuthService.register). */
const FRESH_ACCOUNT_SETTINGS = {
  preferredCurrency: 'EGP',
  theme: 'light',
  budgetMonthStartDay: 1,
  showPersonalMonthSpend: false,
  hideBalances: false,
  reduceMotion: false,
  compactUi: false,
  largeText: false,
  showHomeTools: true,
  defaultAddType: 'EXPENSE',
  skipAddConfirm: false,
  notifyBillDue: false,
  notifyDailyLog: false,
};

export type OverviewPeriod = 'week' | 'month' | 'quarter';

function normalizePeriod(raw?: string): OverviewPeriod {
  if (raw === 'week' || raw === 'month' || raw === 'quarter') return raw;
  return 'month';
}

function periodDays(period: OverviewPeriod): number {
  if (period === 'week') return 7;
  if (period === 'month') return 30;
  return 90;
}

function cairoHour(d: Date): number {
  const h = new Intl.DateTimeFormat('en-GB', {
    timeZone: CAIRO_TZ,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(d);
  return Number(h) % 24;
}

function cairoWeekday(d: Date): number {
  const name = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TZ,
    weekday: 'short',
  }).format(d);
  return ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].indexOf(name);
}

function latest(...dates: (Date | null | undefined)[]): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d > best)) best = d;
  return best;
}

@Injectable()
export class AdminUsersService {
  constructor(private prisma: PrismaService) {}

  /** Users that count for analytics (no demo account). */
  private async realUsers() {
    const users = await this.prisma.user.findMany({
      select: {
        id: true,
        name: true,
        nameAr: true,
        email: true,
        createdAt: true,
        lastLoginAt: true,
        lastSeenAt: true,
      },
      orderBy: { name: 'asc' },
    });
    return users.filter((u) => !isMockUserEmail(u.email));
  }

  async overview(periodRaw?: string) {
    const period = normalizePeriod(periodRaw);
    const days = periodDays(period);
    const now = new Date();
    const start = new Date(now.getTime() - days * MS_DAY);
    const prevStart = new Date(start.getTime() - days * MS_DAY);

    const users = await this.realUsers();
    const ids = users.map((u) => u.id);
    const inUsers = { userId: { in: ids } };

    const [
      lastEntries,
      periodTxs,
      prevCount,
      allTimeCount,
      households,
      attachments,
      featureRows,
    ] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['userId'],
        where: inUsers,
        _max: { createdAt: true },
      }),
      this.prisma.transaction.findMany({
        where: { ...inUsers, createdAt: { gte: start } },
        select: {
          userId: true,
          createdAt: true,
          type: true,
          attachments: { select: { id: true } },
          household: { select: { kind: true } },
        },
      }),
      this.prisma.transaction.count({
        where: { ...inUsers, createdAt: { gte: prevStart, lt: start } },
      }),
      this.prisma.transaction.count({ where: inUsers }),
      this.prisma.household.groupBy({ by: ['kind'], _count: { _all: true } }),
      this.prisma.transactionAttachment.aggregate({
        _count: { _all: true },
        _sum: { sizeBytes: true },
      }),
      Promise.all([
        this.prisma.subscription.groupBy({ by: ['userId'], where: inUsers }),
        this.prisma.savingsGoal.groupBy({ by: ['userId'], where: inUsers }),
        this.prisma.goldHolding.groupBy({ by: ['userId'], where: inUsers }),
        this.prisma.outsideLoan.groupBy({ by: ['userId'], where: inUsers }),
        this.prisma.charityGift.groupBy({
          by: ['memberId'],
          where: { memberId: { in: ids } },
        }),
        this.prisma.membership.groupBy({
          by: ['userId'],
          where: {
            ...inUsers,
            household: { kind: 'PERSONAL', travels: { some: {} } },
          },
        }),
        this.prisma.membership.groupBy({
          by: ['userId'],
          where: { ...inUsers, household: { kind: 'HOUSE' } },
        }),
      ]),
    ]);

    const lastEntryBy = new Map(
      lastEntries.map((r) => [r.userId, r._max.createdAt]),
    );
    const activeWithin = (ms: number) =>
      users.filter((u) => {
        const at = latest(u.lastSeenAt, u.lastLoginAt, lastEntryBy.get(u.id));
        return at ? now.getTime() - at.getTime() <= ms : false;
      }).length;

    // Daily series over the period (oldest → newest).
    const entriesByDay = Array.from({ length: days }, () => 0);
    const activeUsersByDay = Array.from(
      { length: days },
      () => new Set<string>(),
    );
    const byHour = Array.from({ length: 24 }, () => 0);
    const byWeekday = Array.from({ length: 7 }, () => 0);
    const byType: Record<string, number> = {};
    let personalEntries = 0;
    let houseEntries = 0;
    let withReceipt = 0;
    const perUser = new Map<string, number>();

    for (const t of periodTxs) {
      const idx = Math.min(
        days - 1,
        Math.floor((t.createdAt.getTime() - start.getTime()) / MS_DAY),
      );
      if (idx >= 0) {
        entriesByDay[idx] += 1;
        activeUsersByDay[idx].add(t.userId);
      }
      byHour[cairoHour(t.createdAt)] += 1;
      const wd = cairoWeekday(t.createdAt);
      if (wd >= 0) byWeekday[wd] += 1;
      byType[t.type] = (byType[t.type] ?? 0) + 1;
      if (t.household.kind === 'HOUSE') houseEntries += 1;
      else personalEntries += 1;
      if (t.attachments.length) withReceipt += 1;
      perUser.set(t.userId, (perUser.get(t.userId) ?? 0) + 1);
    }

    const signupsByDay = Array.from({ length: days }, () => 0);
    for (const u of users) {
      const idx = Math.floor(
        (u.createdAt.getTime() - start.getTime()) / MS_DAY,
      );
      if (idx >= 0 && idx < days) signupsByDay[idx] += 1;
    }

    const nameOf = new Map(users.map((u) => [u.id, u]));
    const topUsers = [...perUser.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, entries]) => ({
        id,
        name: nameOf.get(id)?.name ?? '',
        nameAr: nameOf.get(id)?.nameAr ?? '',
        entries,
      }));

    const [subs, goals, gold, outside, charity, travel, house] = featureRows;
    const adoption = {
      house: house.length,
      commitments: subs.length,
      goals: goals.length,
      gold: gold.length,
      outsideLoans: outside.length,
      charity: charity.length,
      travel: travel.length,
    };

    const kindCount = (k: string) =>
      households.find((h) => h.kind === k)?._count._all ?? 0;

    return {
      period,
      periodStart: start.toISOString(),
      periodEnd: now.toISOString(),
      users: {
        total: users.length,
        newInPeriod: signupsByDay.reduce((a, b) => a + b, 0),
        activeDay: activeWithin(MS_DAY),
        activeWeek: activeWithin(7 * MS_DAY),
        activeMonth: activeWithin(30 * MS_DAY),
        loggingInPeriod: perUser.size,
      },
      entries: {
        inPeriod: periodTxs.length,
        previousPeriod: prevCount,
        allTime: allTimeCount,
        personal: personalEntries,
        house: houseEntries,
        withReceipt,
        byType,
        byHour,
        byWeekday,
      },
      series: {
        entries: entriesByDay,
        activeUsers: activeUsersByDay.map((s) => s.size),
        signups: signupsByDay,
      },
      households: {
        personal: kindCount('PERSONAL'),
        house: kindCount('HOUSE'),
      },
      storage: {
        receipts: attachments._count._all,
        bytes: attachments._sum.sizeBytes ?? 0,
      },
      adoption,
      topUsers,
    };
  }

  async listUsers(viewerId: string) {
    const users = await this.realUsers();
    const ids = users.map((u) => u.id);
    const [counts, lastEntries, memberships] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['userId'],
        where: { userId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['userId'],
        where: { userId: { in: ids } },
        _max: { createdAt: true },
      }),
      this.prisma.membership.groupBy({
        by: ['userId'],
        where: { userId: { in: ids }, household: { kind: 'HOUSE' } },
        _count: { _all: true },
      }),
    ]);
    const countBy = new Map(counts.map((c) => [c.userId, c._count._all]));
    const lastBy = new Map(
      lastEntries.map((c) => [c.userId, c._max.createdAt]),
    );
    const housesBy = new Map(memberships.map((c) => [c.userId, c._count._all]));

    return users.map((u) => {
      const lastActive = latest(u.lastSeenAt, u.lastLoginAt, lastBy.get(u.id));
      return {
        id: u.id,
        name: u.name,
        nameAr: u.nameAr,
        email: u.email,
        createdAt: u.createdAt.toISOString(),
        lastActiveAt: lastActive?.toISOString() ?? null,
        entries: countBy.get(u.id) ?? 0,
        houses: housesBy.get(u.id) ?? 0,
        isAppAdmin: isAppAdminEmail(u.email),
        isYou: u.id === viewerId,
      };
    });
  }

  async userDetail(viewerId: string, userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        nameAr: true,
        email: true,
        relation: true,
        locale: true,
        theme: true,
        preferredCurrency: true,
        notifyBillDue: true,
        notifyDailyLog: true,
        createdAt: true,
        lastLoginAt: true,
        lastSeenAt: true,
        memberships: {
          select: {
            role: true,
            household: {
              select: {
                id: true,
                name: true,
                kind: true,
                _count: { select: { memberships: true } },
              },
            },
          },
        },
        _count: {
          select: {
            txs: true,
            claims: true,
            covers: true,
            loansGiven: true,
            loansReceived: true,
            charityGifts: true,
            payoutsReceived: true,
            goldHoldings: true,
            outsideLoans: true,
            savingsGoals: true,
            subscriptions: true,
            pushSubscriptions: true,
          },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setUTCDate(1);
    sixMonthsAgo.setUTCHours(0, 0, 0, 0);
    sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 5);

    const [recent, lastEntry, receipts, travels] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { userId, createdAt: { gte: sixMonthsAgo } },
        select: { createdAt: true },
      }),
      this.prisma.transaction.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      this.prisma.transactionAttachment.aggregate({
        where: { transaction: { userId } },
        _count: { _all: true },
        _sum: { sizeBytes: true },
      }),
      this.prisma.travel.count({
        where: {
          household: { kind: 'PERSONAL', memberships: { some: { userId } } },
        },
      }),
    ]);

    const months: { key: string; entries: number }[] = [];
    for (let i = 0; i < 6; i += 1) {
      const d = new Date(sixMonthsAgo);
      d.setUTCMonth(d.getUTCMonth() + i);
      months.push({ key: d.toISOString().slice(0, 7), entries: 0 });
    }
    for (const r of recent) {
      const m = months.find(
        (x) => x.key === r.createdAt.toISOString().slice(0, 7),
      );
      if (m) m.entries += 1;
    }

    const c = user._count;
    const lastActive = latest(
      user.lastSeenAt,
      user.lastLoginAt,
      lastEntry?.createdAt,
    );

    return {
      id: user.id,
      name: user.name,
      nameAr: user.nameAr,
      email: user.email,
      relation: user.relation,
      locale: user.locale,
      theme: user.theme,
      currency: user.preferredCurrency,
      notifications: {
        billDue: user.notifyBillDue,
        dailyLog: user.notifyDailyLog,
        devices: c.pushSubscriptions,
      },
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      lastSeenAt: user.lastSeenAt?.toISOString() ?? null,
      lastEntryAt: lastEntry?.createdAt.toISOString() ?? null,
      lastActiveAt: lastActive?.toISOString() ?? null,
      isAppAdmin: isAppAdminEmail(user.email),
      isYou: user.id === viewerId,
      households: user.memberships.map((m) => ({
        id: m.household.id,
        name: m.household.name,
        kind: m.household.kind,
        role: m.role,
        members: m.household._count.memberships,
      })),
      counts: {
        entries: c.txs,
        receipts: receipts._count._all,
        receiptBytes: receipts._sum.sizeBytes ?? 0,
        claims: c.claims,
        covers: c.covers,
        peerLoans: c.loansGiven + c.loansReceived,
        payouts: c.payoutsReceived,
        charity: c.charityGifts,
        gold: c.goldHoldings,
        outsideLoans: c.outsideLoans,
        goals: c.savingsGoals,
        commitments: c.subscriptions,
        travels,
      },
      monthly: months,
    };
  }

  private async requireDeletableTarget(
    viewerId: string,
    userId: string,
    confirmEmail: string,
  ) {
    if (viewerId === userId) {
      throw new ForbiddenException('You cannot remove your own account here');
    }
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });
    if (!target) throw new NotFoundException('User not found');
    if (isAppAdminEmail(target.email)) {
      throw new ForbiddenException('Another admin cannot be removed');
    }
    if (
      confirmEmail.trim().toLowerCase() !== target.email.trim().toLowerCase()
    ) {
      throw new BadRequestException('Confirmation email does not match');
    }
    return target;
  }

  /**
   * "Delete data only": clears everything and resets settings so they start
   * from scratch, keeping their login, name, language and house memberships.
   */
  async wipeUserData(viewerId: string, userId: string, confirmEmail: string) {
    const target = await this.requireDeletableTarget(
      viewerId,
      userId,
      confirmEmail,
    );
    const result = await this.prisma.$transaction(
      async (tx) => {
        const purged = await purgeUserData(tx, target.id);
        // Back to brand-new-account settings. Login, name and language stay.
        await tx.pushSubscription.deleteMany({ where: { userId: target.id } });
        await tx.user.update({
          where: { id: target.id },
          data: FRESH_ACCOUNT_SETTINGS,
        });
        const stillPersonal = await tx.membership.count({
          where: { userId: target.id, household: { kind: 'PERSONAL' } },
        });
        if (!stillPersonal) {
          await seedPersonalSpace(tx, target.id, target.name);
        }
        return purged;
      },
      { timeout: PURGE_TIMEOUT_MS, maxWait: 10_000 },
    );
    return { ok: true, ...result };
  }

  /** Removes the user's login and all their data. */
  async deleteUser(viewerId: string, userId: string, confirmEmail: string) {
    const target = await this.requireDeletableTarget(
      viewerId,
      userId,
      confirmEmail,
    );
    const result = await this.prisma.$transaction(
      (tx) => deleteUserCompletely(tx, target.id, viewerId),
      { timeout: PURGE_TIMEOUT_MS, maxWait: 10_000 },
    );
    return { ok: true, ...result };
  }
}
