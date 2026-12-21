import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MembershipContext } from '../households/membership-context';
import { actorForSpace, HOUSE_ACTOR } from '../households/house-actor';
import {
  budgetMonthKey,
  budgetMonthKeyFromDbDate,
  budgetMonthRange,
  clampBudgetStartDay,
  dateOnlyUtc,
  isoFromDbDate,
  isoLocal,
} from '../common/calendar';
import {
  NON_SPEND_CATEGORY_NAMES,
  isNonPeriodIncomeCategory,
  nonPeriodCashFlowCategoryFilter,
  nonPeriodIncomeCategoryFilter,
  nonSpendCategoryFilter,
} from '../categories/non-spend-categories';
import { MonthSoftLimitsService } from '../month-soft-limits/month-soft-limits.service';
import { attachmentMetaList } from '../transactions/attachment.constants';
import { isInvestmentSpend } from './investment-spend';

@Injectable()
export class AnalyticsService {
  constructor(
    private prisma: PrismaService,
    private softLimits: MonthSoftLimitsService,
  ) {}

  private pick(
    rows: { type: string; _sum: { amount: unknown } }[],
    type: string,
  ) {
    return Number(rows.find((r) => r.type === type)?._sum.amount ?? 0);
  }

  /** True spend (excludes wallet transfer + cash withdrawal). */
  private isSpendTx(tx: { type: string; category?: { name: string } | null }) {
    if (
      tx.type !== 'EXPENSE' &&
      tx.type !== 'REIMBURSEMENT' &&
      tx.type !== 'TRACK'
    ) {
      return false;
    }
    const name = tx.category?.name;
    if (name && (NON_SPEND_CATEGORY_NAMES as readonly string[]).includes(name)) {
      return false;
    }
    return true;
  }

  private async walletTotal(householdId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { householdId, archived: false },
    });
    const sums = await this.prisma.transaction.groupBy({
      by: ['accountId', 'type'],
      where: { householdId },
      _sum: { amount: true },
    });
    let totalMoney = 0;
    for (const account of accounts) {
      const amt = (type: string) =>
        Number(
          sums.find((s) => s.accountId === account.id && s.type === type)?._sum
            .amount ?? 0,
        );
      totalMoney +=
        Number(account.openingBalance) +
        amt('INCOME') -
        amt('EXPENSE') -
        amt('REIMBURSEMENT');
    }
    return totalMoney;
  }

  /** Personal books use the user's payday; House always uses calendar months. */
  async resolveBudgetStartDay(
    membership: MembershipContext,
    userId: string,
  ) {
    if (membership.kind !== 'PERSONAL') return 1;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { budgetMonthStartDay: true },
    });
    return clampBudgetStartDay(user?.budgetMonthStartDay ?? 1);
  }

  private nextMonthKey(key: string) {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  private monthsThrough(fromKey: string, toKey: string) {
    const keys: string[] = [];
    let cur = fromKey;
    while (cur <= toKey) {
      keys.push(cur);
      cur = this.nextMonthKey(cur);
    }
    return keys;
  }

  async cashSavings(householdId: string, startDay = 1) {
    const day = clampBudgetStartDay(startDay);
    const accounts = await this.prisma.account.findMany({
      where: { householdId, archived: false, type: 'CASH' },
      select: { id: true, name: true, openingBalance: true },
    });
    const opening = accounts.reduce(
      (sum, account) => sum + Number(account.openingBalance),
      0,
    );
    const currentIds = new Set(
      accounts
        .filter((a) => a.name === 'Current' || a.name === 'Cash')
        .map((a) => a.id),
    );
    const ids = accounts.map((a) => a.id);
    const txs = ids.length
      ? await this.prisma.transaction.findMany({
          where: {
            householdId,
            accountId: { in: ids },
            category: nonPeriodCashFlowCategoryFilter,
          },
          select: { occurredOn: true, type: true, amount: true, accountId: true },
        })
      : [];

    // Match month-plan cashFlow: income on all cash wallets; "saved" outflow
    // only on Current/Cash. Spending from Savings must not reduce saved.
    // Real cash remaining still subtracts Savings spends.
    const byMonth = new Map<
      string,
      { income: number; expenseCurrent: number; expenseAll: number }
    >();
    for (const tx of txs) {
      const key = budgetMonthKeyFromDbDate(tx.occurredOn, day);
      const cur = byMonth.get(key) ?? {
        income: 0,
        expenseCurrent: 0,
        expenseAll: 0,
      };
      const amt = Number(tx.amount);
      if (tx.type === 'INCOME') {
        cur.income += amt;
      } else if (tx.type === 'EXPENSE' || tx.type === 'REIMBURSEMENT') {
        cur.expenseAll += amt;
        if (currentIds.has(tx.accountId)) cur.expenseCurrent += amt;
      }
      // TRACK is log-only and does not change cash.
      byMonth.set(key, cur);
    }

    const endKey = budgetMonthKey(new Date(), day);
    const activity = [...byMonth.keys()].sort();
    const startKey = activity[0] && activity[0] < endKey ? activity[0] : endKey;
    const months = this.monthsThrough(startKey, endKey).map((month) => {
      const flow = byMonth.get(month) ?? {
        income: 0,
        expenseCurrent: 0,
        expenseAll: 0,
      };
      return { month, ...flow };
    });

    let remaining = opening;
    const rows = months.map((m) => {
      const broughtForward = remaining;
      const saved = m.income - m.expenseCurrent;
      remaining = broughtForward + m.income - m.expenseAll;
      return {
        month: m.month,
        broughtForward,
        income: m.income,
        expense: m.expenseCurrent,
        saved,
        remaining,
      };
    });

    const current =
      rows.find((r) => r.month === endKey) ?? {
        month: endKey,
        broughtForward: opening,
        income: 0,
        expense: 0,
        saved: 0,
        remaining: opening,
      };

    return { opening, cashNow: remaining, current, months: rows, startDay: day };
  }

  async summary(membership: MembershipContext, userId: string) {
    const householdId = membership.householdId;
    const startDay = await this.resolveBudgetStartDay(membership, userId);
    // Run before balance reads so Home's parallel /accounts call can race-safe claim.
    if (membership.kind === 'PERSONAL') {
      await this.softLimits.applyMonthStartSaveSweep(householdId, userId);
    }
    const now = new Date();
    const today = dateOnlyUtc(isoLocal(now));
    const [totalMoney, cash, cashAccounts] = await Promise.all([
      this.walletTotal(householdId),
      this.cashSavings(householdId, startDay),
      this.prisma.account.findMany({
        where: { householdId, archived: false, type: 'CASH' },
        select: { id: true },
      }),
    ]);
    const cashIds = cashAccounts.map((a) => a.id);

    const todayAgg = cashIds.length
      ? await this.prisma.transaction.groupBy({
          by: ['type'],
          where: {
            householdId,
            accountId: { in: cashIds },
            occurredOn: today,
            category: nonSpendCategoryFilter,
          },
          _sum: { amount: true },
        })
      : [];

    // TRACK still counts as spending for today/month totals; wallets ignore it.
    // Cash withdrawal is excluded (money left Current, real spend is logged later via TRACK).
    const todayExpense =
      this.pick(todayAgg, 'EXPENSE') + this.pick(todayAgg, 'TRACK');

    let youOwe = 0;
    let youAreOwed = 0;
    let claimsWaiting = 0;
    let claimsPendingTotal = 0;
    let claimsPendingCount = 0;
    let coversWaiting = 0;
    let coversPendingTotal = 0;
    let coversPendingCount = 0;

    if (membership.kind === 'HOUSE') {
      const [loans, myClaims, openClaims, myCovers, openCovers] =
        await Promise.all([
          this.prisma.peerLoan.findMany({
            where: {
              householdId,
              status: 'OPEN',
              OR: [{ fromUserId: userId }, { toUserId: userId }],
            },
            include: { repayments: true },
          }),
          this.prisma.houseClaim.findMany({
            where: {
              householdId,
              memberId: userId,
              status: { not: 'REIMBURSED' },
            },
            include: { reimbursements: true },
          }),
          this.prisma.houseClaim.findMany({
            where: { householdId, status: { not: 'REIMBURSED' } },
            include: { reimbursements: true },
          }),
          this.prisma.houseCover.findMany({
            where: {
              householdId,
              memberId: userId,
              status: { not: 'SETTLED' },
            },
            include: { repayments: true },
          }),
          this.prisma.houseCover.findMany({
            where: { householdId, status: { not: 'SETTLED' } },
            include: { repayments: true },
          }),
        ]);
      for (const loan of loans) {
        const remaining =
          Number(loan.originalAmount) -
          loan.repayments.reduce((s, r) => s + Number(r.amount), 0);
        if (loan.toUserId === userId) youOwe += remaining;
        if (loan.fromUserId === userId) youAreOwed += remaining;
      }
      for (const claim of myClaims) {
        claimsWaiting +=
          Number(claim.amount) -
          claim.reimbursements.reduce((s, r) => s + Number(r.amount), 0);
      }
      for (const claim of openClaims) {
        const remaining =
          Number(claim.amount) -
          claim.reimbursements.reduce((s, r) => s + Number(r.amount), 0);
        if (remaining > 0.001) {
          claimsPendingTotal += remaining;
          claimsPendingCount += 1;
        }
      }
      for (const cover of myCovers) {
        coversWaiting +=
          Number(cover.amount) -
          cover.repayments.reduce((s, r) => s + Number(r.amount), 0);
      }
      for (const cover of openCovers) {
        const remaining =
          Number(cover.amount) -
          cover.repayments.reduce((s, r) => s + Number(r.amount), 0);
        if (remaining > 0.001) {
          coversPendingTotal += remaining;
          coversPendingCount += 1;
        }
      }
    } else {
      // Personal books: still show house debts both ways.
      const houseMembership = await this.prisma.membership.findFirst({
        where: { userId, household: { kind: 'HOUSE' } },
        select: { householdId: true },
      });
      if (houseMembership) {
        const [myClaims, myCovers] = await Promise.all([
          this.prisma.houseClaim.findMany({
            where: {
              householdId: houseMembership.householdId,
              memberId: userId,
              status: { not: 'REIMBURSED' },
            },
            include: { reimbursements: true },
          }),
          this.prisma.houseCover.findMany({
            where: {
              householdId: houseMembership.householdId,
              memberId: userId,
              status: { not: 'SETTLED' },
            },
            include: { repayments: true },
          }),
        ]);
        for (const claim of myClaims) {
          claimsWaiting +=
            Number(claim.amount) -
            claim.reimbursements.reduce((s, r) => s + Number(r.amount), 0);
        }
        for (const cover of myCovers) {
          coversWaiting +=
            Number(cover.amount) -
            cover.repayments.reduce((s, r) => s + Number(r.amount), 0);
        }
      }
    }

    const monthKey = cash.current.month;
    const range = budgetMonthRange(monthKey, startDay);
    const monthStart = dateOnlyUtc(range.from);
    const monthEnd = dateOnlyUtc(range.to);
    // Month "out" = real spend only (EXPENSE + TRACK), not cash withdrawal / transfers.
    const monthSpendAgg = await this.prisma.transaction.aggregate({
      where: {
        householdId,
        type: { in: ['EXPENSE', 'TRACK'] },
        occurredOn: { gte: monthStart, lte: monthEnd },
        category: nonSpendCategoryFilter,
      },
      _sum: { amount: true },
    });
    const monthExpense = Number(monthSpendAgg._sum.amount ?? 0);

    const softLimit =
      membership.kind === 'PERSONAL'
        ? await this.softLimits.getStatus(householdId, userId, monthKey)
        : null;

    return {
      totalMoney,
      cashNow: cash.cashNow,
      broughtForward: cash.current.broughtForward,
      savedThisMonth: cash.current.saved,
      monthIncome: cash.current.income,
      monthExpense,
      softLimit,
      todayIncome: this.pick(todayAgg, 'INCOME'),
      todayExpense,
      youOwe,
      youAreOwed,
      claimsWaiting,
      claimsPendingTotal,
      claimsPendingCount,
      coversWaiting,
      coversPendingTotal,
      coversPendingCount,
      budgetMonthStartDay: startDay,
      periodFrom: range.from,
      periodTo: range.to,
    };
  }

  async byDay(membership: MembershipContext, from: string, to: string) {
    const householdId = membership.householdId;
    const rows = await this.prisma.$queryRaw<
      {
        day: Date;
        type: string;
        accountName: string;
        categoryName: string;
        categoryNameAr: string;
        categorySeedKey: string | null;
        parentName: string | null;
        parentNameAr: string | null;
        parentSeedKey: string | null;
        total: unknown;
      }[]
    >`
      SELECT
        t."occurredOn" as day,
        t.type,
        a.name as "accountName",
        c.name as "categoryName",
        c."nameAr" as "categoryNameAr",
        c."seedKey" as "categorySeedKey",
        p.name as "parentName",
        p."nameAr" as "parentNameAr",
        p."seedKey" as "parentSeedKey",
        SUM(t.amount) as total
      FROM "Transaction" t
      INNER JOIN "Category" c ON c.id = t."categoryId"
      INNER JOIN "Account" a ON a.id = t."accountId"
      LEFT JOIN "Category" p ON p.id = c."parentId"
      WHERE t."householdId" = ${householdId}
        AND t."occurredOn" >= ${dateOnlyUtc(from)}
        AND t."occurredOn" <= ${dateOnlyUtc(to)}
        AND t.type IN ('INCOME', 'EXPENSE', 'TRACK')
        AND c.name NOT IN (
          'Wallet transfer',
          'Cash withdrawal',
          'Outside loan',
          'Loan repaid',
          'Loan collected',
          'Loan received'
        )
      GROUP BY
        t."occurredOn",
        t.type,
        a.name,
        c.name,
        c."nameAr",
        c."seedKey",
        p.name,
        p."nameAr",
        p."seedKey"
      ORDER BY t."occurredOn" ASC
    `;
    type DayAcc = {
      day: string;
      income: number;
      expense: number;
      invested: number;
      expenseFromCurrent: number;
      expenseFromSavings: number;
    };
    const emptyDay = (day: string): DayAcc => ({
      day,
      income: 0,
      expense: 0,
      invested: 0,
      expenseFromCurrent: 0,
      expenseFromSavings: 0,
    });
    const map = new Map<string, DayAcc>();
    for (const row of rows) {
      const key = isoFromDbDate(row.day);
      const cur = map.get(key) ?? emptyDay(key);
      const amount = Number(row.total);
      if (row.type === 'INCOME') {
        cur.income += amount;
      } else {
        // EXPENSE + TRACK (not cash withdraw)
        cur.expense += amount;
        if (
          isInvestmentSpend({
            name: row.categoryName,
            nameAr: row.categoryNameAr,
            seedKey: row.categorySeedKey,
            parent: {
              name: row.parentName,
              nameAr: row.parentNameAr,
              seedKey: row.parentSeedKey,
            },
          })
        ) {
          cur.invested += amount;
        }
        if (row.accountName === 'Savings') {
          cur.expenseFromSavings += amount;
        } else {
          cur.expenseFromCurrent += amount;
        }
      }
      map.set(key, cur);
    }
    if (membership.kind === 'HOUSE') {
      const claims = await this.prisma.houseClaim.findMany({
        where: {
          householdId,
          occurredOn: { gte: dateOnlyUtc(from), lte: dateOnlyUtc(to) },
        },
      });
      for (const claim of claims) {
        const key = isoFromDbDate(claim.occurredOn);
        const cur = map.get(key) ?? emptyDay(key);
        const amount = Number(claim.amount);
        cur.expense += amount;
        cur.expenseFromCurrent += amount;
        map.set(key, cur);
      }
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  async byCategory(
    membership: MembershipContext,
    from: string,
    to: string,
    opts: { excludeCommitments?: boolean } = {},
  ) {
    const householdId = membership.householdId;
    const excludeCommitments = Boolean(opts.excludeCommitments);
    const baseWhere = {
      householdId,
      type: { not: 'REIMBURSEMENT' as const },
      occurredOn: { gte: dateOnlyUtc(from), lte: dateOnlyUtc(to) },
      category: nonSpendCategoryFilter,
      ...(excludeCommitments ? { subscriptionPayment: { is: null } } : {}),
    };

    // Day-to-day: exclude travel-linked spend so it doesn't mix into Food/etc.
    const rows = await this.prisma.transaction.groupBy({
      by: ['categoryId', 'type'],
      where: { ...baseWhere, travelId: null },
      _sum: { amount: true },
    });

    // Travel: one chart group per trip, children = categories spent on that trip.
    const travelRows = await this.prisma.transaction.groupBy({
      by: ['travelId', 'categoryId', 'type'],
      where: { ...baseWhere, travelId: { not: null } },
      _sum: { amount: true },
    });

    const cats = await this.prisma.category.findMany({
      where: { householdId },
    });
    const hasSubs = new Set(
      cats.filter((c) => c.parentId).map((c) => c.parentId as string),
    );
    type ChildAcc = {
      categoryId: string;
      name: string;
      nameAr: string;
      emoji: string;
      total: number;
    };
    type GroupAcc = {
      categoryId: string;
      name: string;
      nameAr: string;
      color: string;
      emoji: string;
      type: string;
      total: number;
      childMap: Map<string, ChildAcc>;
      kind?: 'travel' | 'category';
    };
    const totals = new Map<string, GroupAcc>();

    const addAmount = (
      leafId: string,
      type: string,
      amount: number,
    ) => {
      if (amount === 0) return;
      const leaf = cats.find((c) => c.id === leafId);
      const group = leaf?.parentId
        ? cats.find((c) => c.id === leaf.parentId)
        : undefined;
      const bucket = group ?? leaf;
      const groupId = bucket?.id ?? leafId;
      const key = `${groupId}:${type}`;
      const cur =
        totals.get(key) ??
        ({
          categoryId: groupId,
          name: bucket?.name ?? 'Unknown',
          nameAr: bucket?.nameAr ?? '',
          color: bucket?.color ?? '#64748b',
          emoji: bucket?.emoji ?? '',
          type,
          total: 0,
          childMap: new Map(),
          kind: 'category',
        } satisfies GroupAcc);
      cur.total += amount;
      const childId = leaf?.id ?? leafId;
      const child =
        cur.childMap.get(childId) ??
        ({
          categoryId: childId,
          name: leaf?.name ?? 'Unknown',
          nameAr: leaf?.nameAr ?? '',
          emoji: leaf?.emoji ?? '',
          total: 0,
        } satisfies ChildAcc);
      child.total += amount;
      cur.childMap.set(childId, child);
      totals.set(key, cur);
    };

    for (const r of rows) {
      const type = r.type === 'TRACK' ? 'EXPENSE' : r.type;
      addAmount(r.categoryId, type, Number(r._sum.amount ?? 0));
    }

    if (travelRows.length > 0) {
      const travelIds = [
        ...new Set(
          travelRows
            .map((r) => r.travelId)
            .filter((id): id is string => !!id),
        ),
      ];
      const travels = await this.prisma.travel.findMany({
        where: { householdId, id: { in: travelIds } },
        select: { id: true, name: true, currency: true },
      });
      const travelName = new Map(travels.map((t) => [t.id, t.name]));

      for (const r of travelRows) {
        if (!r.travelId) continue;
        const amount = Number(r._sum.amount ?? 0);
        if (amount === 0) continue;
        const type = r.type === 'TRACK' ? 'EXPENSE' : r.type;
        const groupId = `travel:${r.travelId}`;
        const key = `${groupId}:${type}`;
        const name = travelName.get(r.travelId) ?? 'Travel';
        const cur =
          totals.get(key) ??
          ({
            categoryId: groupId,
            name,
            nameAr: name,
            color: '#0284c7',
            emoji: '✈',
            type,
            total: 0,
            childMap: new Map(),
            kind: 'travel',
          } satisfies GroupAcc);
        cur.total += amount;
        const leaf = cats.find((c) => c.id === r.categoryId);
        const child =
          cur.childMap.get(r.categoryId) ??
          ({
            categoryId: r.categoryId,
            name: leaf?.name ?? 'Unknown',
            nameAr: leaf?.nameAr ?? '',
            emoji: leaf?.emoji ?? '',
            total: 0,
          } satisfies ChildAcc);
        child.total += amount;
        cur.childMap.set(r.categoryId, child);
        totals.set(key, cur);
      }
    }

    if (membership.kind === 'HOUSE') {
      const claims = await this.prisma.houseClaim.groupBy({
        by: ['categoryId'],
        where: {
          householdId,
          occurredOn: { gte: dateOnlyUtc(from), lte: dateOnlyUtc(to) },
        },
        _sum: { amount: true },
      });
      for (const r of claims) {
        addAmount(r.categoryId, 'EXPENSE', Number(r._sum.amount ?? 0));
      }
    }

    return [...totals.values()]
      .map(({ childMap, kind, ...row }) => {
        const children = [...childMap.values()]
          .filter((c) => c.total > 0)
          .sort((a, b) => b.total - a.total);
        // Travel groups always expose their spend categories as children.
        // Category groups: only when the parent has subs or mixed leaves.
        const attach =
          kind === 'travel' ||
          hasSubs.has(row.categoryId) ||
          children.some((c) => c.categoryId !== row.categoryId);
        return attach
          ? { ...row, kind: kind ?? 'category', children }
          : { ...row, kind: kind ?? 'category' };
      })
      .sort((a, b) => b.total - a.total);
  }

  async byMember(membership: MembershipContext, from: string, to: string) {
    const householdId = membership.householdId;
    const members = await this.prisma.membership.findMany({
      where: { householdId },
      include: { user: { select: { id: true, name: true, nameAr: true } } },
    });
    const rows = await this.prisma.transaction.groupBy({
      by: ['userId', 'type'],
      where: {
        householdId,
        type: { not: 'REIMBURSEMENT' },
        occurredOn: { gte: dateOnlyUtc(from), lte: dateOnlyUtc(to) },
        category: nonSpendCategoryFilter,
      },
      _sum: { amount: true },
    });
    const out: { userId: string; name: string; type: string; total: number }[] =
      membership.kind === 'HOUSE'
        ? (() => {
            const totals = new Map<string, number>();
            for (const r of rows) {
              totals.set(
                r.type,
                (totals.get(r.type) ?? 0) + Number(r._sum.amount ?? 0),
              );
            }
            return [...totals.entries()].map(([type, total]) => ({
              userId: HOUSE_ACTOR.id,
              name: HOUSE_ACTOR.name,
              type,
              total,
            }));
          })()
        : rows.map((r) => ({
            userId: r.userId,
            name:
              members.find((m) => m.user.id === r.userId)?.user.name ??
              'Unknown',
            type: r.type === 'TRACK' ? 'EXPENSE' : r.type,
            total: Number(r._sum.amount ?? 0),
          }));
    if (membership.kind !== 'HOUSE') return out;
    const claims = await this.prisma.houseClaim.groupBy({
      by: ['memberId'],
      where: {
        householdId,
        occurredOn: { gte: dateOnlyUtc(from), lte: dateOnlyUtc(to) },
      },
      _sum: { amount: true },
    });
    for (const r of claims) {
      out.push({
        userId: r.memberId,
        name:
          members.find((m) => m.user.id === r.memberId)?.user.name ?? 'Unknown',
        type: 'EXPENSE',
        total: Number(r._sum.amount ?? 0),
      });
    }
    return out;
  }

  /**
   * Purchase-by-purchase log for selected category groups over a date range.
   * Expands each selected id to parent + children (matches byCategory rollup).
   * Synthetic ids `travel:{travelId}` load that trip's spends instead.
   */
  async categoryLog(
    membership: MembershipContext,
    from: string,
    to: string,
    categoryIds: string[],
    opts: { excludeCommitments?: boolean; leafCategoryIds?: string[] } = {},
  ) {
    const excludeCommitments = Boolean(opts.excludeCommitments);
    const ids = [...new Set(categoryIds.filter(Boolean))];
    if (ids.length === 0) {
      throw new BadRequestException('Pick at least one category');
    }

    const householdId = membership.householdId;
    const travelIds = ids
      .filter((id) => id.startsWith('travel:'))
      .map((id) => id.slice('travel:'.length))
      .filter(Boolean);
    const plainIds = ids.filter((id) => !id.startsWith('travel:'));

    const cats = await this.prisma.category.findMany({
      where: { householdId },
    });
    const selected = new Set(plainIds);
    const expanded = new Set<string>();
    for (const id of plainIds) expanded.add(id);
    for (const c of cats) {
      if (selected.has(c.id) || (c.parentId && selected.has(c.parentId))) {
        expanded.add(c.id);
      }
    }
    const expandedIds = [...expanded];

    const travels =
      travelIds.length > 0
        ? await this.prisma.travel.findMany({
            where: { householdId, id: { in: travelIds } },
            select: { id: true, name: true },
          })
        : [];
    const travelMeta = travels.map((t) => ({
      id: `travel:${t.id}`,
      name: t.name,
      nameAr: t.name,
      color: '#0284c7',
      emoji: '✈',
    }));

    const selectedCats = cats
      .filter((c) => selected.has(c.id))
      .map((c) => ({
        id: c.id,
        name: c.name,
        nameAr: c.nameAr,
        color: c.color,
        emoji: c.emoji,
      }));
    // Preserve request order for ids (travel groups + real categories).
    const categories = ids
      .map((id) => {
        if (id.startsWith('travel:')) {
          return travelMeta.find((t) => t.id === id);
        }
        return selectedCats.find((c) => c.id === id);
      })
      .filter((c): c is NonNullable<typeof c> => !!c);

    const ITEM_CAP = 500;
    const requestedLeaves = [
      ...new Set((opts.leafCategoryIds ?? []).map((s) => s.trim()).filter(Boolean)),
    ];
    const leafIds = requestedLeaves.filter(
      (id) => expanded.has(id) || selected.has(id),
    );
    const leafFilterOn = leafIds.length > 0;
    const plainCategoryFilter = leafFilterOn
      ? { categoryId: { in: leafIds } }
      : { categoryId: { in: expandedIds } };
    const travelLeafFilter = leafFilterOn
      ? { categoryId: { in: leafIds } }
      : {};

    const periodBounds = {
      gte: dateOnlyUtc(from),
      lte: dateOnlyUtc(to),
    };
    const commitFilter = excludeCommitments
      ? { subscriptionPayment: { is: null } as const }
      : {};

    // Full group scope (ignore leaf) — used to list only subs that appear in this period.
    const scopeBranches: Record<string, unknown>[] = [];
    if (expandedIds.length > 0) {
      scopeBranches.push({
        travelId: null,
        categoryId: { in: expandedIds },
      });
    }
    if (travelIds.length > 0) {
      scopeBranches.push({ travelId: { in: travelIds } });
    }
    if (scopeBranches.length === 0) {
      throw new BadRequestException('Pick at least one category');
    }

    const orBranches: Record<string, unknown>[] = [];
    if (expandedIds.length > 0) {
      orBranches.push({
        travelId: null,
        ...plainCategoryFilter,
      });
    }
    if (travelIds.length > 0) {
      orBranches.push({
        travelId: { in: travelIds },
        ...travelLeafFilter,
      });
    }

    const [usedCatRows, usedClaimRows, txs, claims] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['categoryId'],
        where: {
          householdId,
          type: { in: ['EXPENSE', 'TRACK'] },
          occurredOn: periodBounds,
          category: nonSpendCategoryFilter,
          OR: scopeBranches,
          ...commitFilter,
        },
        _sum: { amount: true },
      }),
      membership.kind === 'HOUSE' && expandedIds.length > 0
        ? this.prisma.houseClaim.groupBy({
            by: ['categoryId'],
            where: {
              householdId,
              occurredOn: periodBounds,
              categoryId: { in: expandedIds },
            },
            _sum: { amount: true },
          })
        : Promise.resolve([] as { categoryId: string }[]),
      this.prisma.transaction.findMany({
        where: {
          householdId,
          type: { in: ['EXPENSE', 'TRACK'] },
          occurredOn: periodBounds,
          category: nonSpendCategoryFilter,
          OR: orBranches,
          ...commitFilter,
        },
        include: {
          account: { select: { id: true, name: true } },
          category: {
            select: {
              id: true,
              name: true,
              nameAr: true,
              color: true,
              emoji: true,
              kind: true,
              parentId: true,
            },
          },
          user: { select: { id: true, name: true, nameAr: true } },
        },
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
        take: ITEM_CAP,
      }),
      membership.kind === 'HOUSE' && expandedIds.length > 0
        ? this.prisma.houseClaim.findMany({
            where: {
              householdId,
              occurredOn: periodBounds,
              ...(leafFilterOn
                ? { categoryId: { in: leafIds } }
                : { categoryId: { in: expandedIds } }),
            },
            include: {
              member: { select: { id: true, name: true, nameAr: true } },
              category: {
                select: {
                  id: true,
                  name: true,
                  nameAr: true,
                  color: true,
                  emoji: true,
                  parentId: true,
                },
              },
            },
            orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
            take: ITEM_CAP,
          })
        : Promise.resolve([]),
    ]);

    const usedIds = new Set<string>([
      ...usedCatRows.map((r) => r.categoryId),
      ...usedClaimRows.map((r) => r.categoryId),
    ]);
    // Keep selected leaf chips even if the period window has no rows for them.
    for (const id of leafIds) usedIds.add(id);

    const byId = new Map(cats.map((c) => [c.id, c]));
    const directCategoryIds = [...selected].filter((id) => usedIds.has(id));
    const travelOnly = travelIds.length > 0 && plainIds.length === 0;
    const subcategories = [...usedIds]
      .map((id) => byId.get(id))
      .filter((c): c is NonNullable<typeof c> => {
        if (!c) return false;
        if (travelOnly) return true;
        return !!c.parentId && selected.has(c.parentId);
      })
      .map((c) => ({
        id: c.id,
        name: c.name,
        nameAr: c.nameAr,
        color: c.color,
        emoji: c.emoji,
        parentId: (c.parentId ?? c.id) as string,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    type LogItem = {
      id: string;
      kind: 'tx' | 'claim';
      amount: number;
      note: string;
      type?: string;
      occurredOn: string;
      createdAt: number;
      category: {
        id: string;
        name: string;
        nameAr: string;
        color: string;
        emoji?: string;
        parentId?: string | null;
      };
      account?: { id: string; name: string };
      user?: { id: string; name: string };
    };

    const items: LogItem[] = [
      ...txs.map((t) => {
        const withActor = actorForSpace(membership.kind, t);
        return {
          id: t.id,
          kind: 'tx' as const,
          amount: Number(t.amount),
          note: t.note,
          type: t.type,
          occurredOn: isoFromDbDate(t.occurredOn),
          createdAt: t.createdAt.getTime(),
          category: t.category,
          account: t.account,
          user: withActor.user,
        };
      }),
      ...claims.map((c) => ({
        id: c.id,
        kind: 'claim' as const,
        amount: Number(c.amount),
        note: c.note,
        occurredOn: isoFromDbDate(c.occurredOn),
        createdAt: c.createdAt.getTime(),
        category: c.category,
        user: c.member,
      })),
    ];

    items.sort((a, b) => {
      const d = b.occurredOn.localeCompare(a.occurredOn);
      if (d !== 0) return d;
      return b.createdAt - a.createdAt;
    });

    const truncated = items.length >= ITEM_CAP;
    const capped = items.slice(0, ITEM_CAP);

    const dayMap = new Map<
      string,
      {
        date: string;
        total: number;
        items: Array<Omit<LogItem, 'occurredOn' | 'createdAt'> & { createdAt: string }>;
      }
    >();
    for (const item of capped) {
      const { occurredOn, createdAt, ...rest } = item;
      const cur = dayMap.get(occurredOn) ?? {
        date: occurredOn,
        total: 0,
        items: [],
      };
      cur.total += item.amount;
      cur.items.push({ ...rest, createdAt: new Date(createdAt).toISOString() });
      dayMap.set(occurredOn, cur);
    }

    const days = [...dayMap.values()].sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    const total = capped.reduce((s, i) => s + i.amount, 0);

    return {
      from,
      to,
      total,
      purchaseCount: capped.length,
      dayCount: days.length,
      truncated,
      categories,
      subcategories,
      directCategoryIds,
      leafCategoryIds: leafIds,
      days,
    };
  }

  async dayLog(membership: MembershipContext, date: string) {
    const householdId = membership.householdId;
    const day = new Date(date);
    const txs = await this.prisma.transaction.findMany({
      where: {
        householdId,
        occurredOn: day,
        // Wallet moves are not day "spends" — keep Days focused on real money in/out.
        category: { name: { not: 'Wallet transfer' } },
      },
      include: {
        account: { select: { id: true, name: true } },
        category: { select: { id: true, name: true, nameAr: true, color: true, emoji: true, kind: true } },
        user: { select: { id: true, name: true, nameAr: true } },
        travel: { select: { id: true, name: true } },
        attachments: {
          select: {
            id: true,
            filename: true,
            mimeType: true,
            sizeBytes: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    const claims =
      membership.kind === 'HOUSE'
        ? await this.prisma.houseClaim.findMany({
            where: { householdId, occurredOn: day },
            include: {
              member: { select: { id: true, name: true, nameAr: true } },
              category: { select: { id: true, name: true, nameAr: true, color: true, emoji: true } },
              reimbursements: true,
            },
            orderBy: { createdAt: 'asc' },
          })
        : [];
    const gifts =
      membership.kind === 'HOUSE'
        ? await this.prisma.charityGift.findMany({
            where: { householdId, occurredOn: day },
            include: {
              member: { select: { id: true, name: true, nameAr: true } },
              type: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'asc' },
          })
        : [];

    const income = txs
      .filter(
        (t) =>
          t.type === 'INCOME' && !isNonPeriodIncomeCategory(t.category?.name),
      )
      .reduce((s, t) => s + Number(t.amount), 0);
    // TRACK counts as spending; cash withdrawal / wallet transfer / outside loans do not.
    const expense =
      txs
        .filter((t) => this.isSpendTx(t))
        .reduce((s, t) => s + Number(t.amount), 0) +
      claims.reduce((s, c) => s + Number(c.amount), 0) +
      gifts.reduce(
        (s, g) => s + (g.houseTxId ? 0 : Number(g.amount)),
        0,
      );

    return {
      date,
      income,
      expense,
      txs: txs.map((t) => {
        const { travel, travelId, attachments, ...rest } = t;
        return {
          ...actorForSpace(membership.kind, rest),
          amount: Number(t.amount),
          travelId: travelId,
          travel: travel ? { id: travel.id, name: travel.name } : null,
          attachments: attachmentMetaList(attachments),
          createdAt: t.createdAt.toISOString(),
        };
      }),
      claims: claims.map((c) => {
        const reimbursed = c.reimbursements.reduce(
          (s, r) => s + Number(r.amount),
          0,
        );
        return {
          id: c.id,
          amount: Number(c.amount),
          remaining: Math.max(0, Number(c.amount) - reimbursed),
          note: c.note,
          status: c.status,
          member: c.member,
          category: c.category,
          categoryId: c.categoryId,
          memberId: c.memberId,
          createdAt: c.createdAt.toISOString(),
        };
      }),
      gifts: gifts.map((g) => ({
        id: g.id,
        amount: Number(g.amount),
        note: g.note,
        member: g.houseTxId ? { id: 'house', name: 'House' } : g.member,
        memberId: g.houseTxId ? 'house' : g.memberId,
        type: g.type,
        createdAt: g.createdAt.toISOString(),
      })),
    };
  }

  /** Spend paid from the Savings wallet in a from–to range, day by day. */
  async savingsLog(
    membership: MembershipContext,
    from: string,
    to: string,
  ) {
    const householdId = membership.householdId;
    const periodBounds = {
      gte: dateOnlyUtc(from),
      lte: dateOnlyUtc(to),
    };
    const ITEM_CAP = 500;

    const txs = await this.prisma.transaction.findMany({
      where: {
        householdId,
        type: { in: ['EXPENSE', 'TRACK'] },
        occurredOn: periodBounds,
        account: { name: 'Savings' },
        category: nonSpendCategoryFilter,
      },
      include: {
        account: { select: { id: true, name: true } },
        category: {
          select: {
            id: true,
            name: true,
            nameAr: true,
            color: true,
            emoji: true,
            parentId: true,
          },
        },
        user: { select: { id: true, name: true, nameAr: true } },
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      take: ITEM_CAP,
    });

    type DayGroup = {
      date: string;
      total: number;
      items: {
        id: string;
        kind: 'tx';
        amount: number;
        note: string;
        type: string;
        createdAt: string;
        category: {
          id: string;
          name: string;
          nameAr: string | null;
          color: string;
          emoji: string | null;
          parentId: string | null;
        };
        account: { id: string; name: string };
        user: { id: string; name: string; nameAr: string | null };
      }[];
    };

    const byDay = new Map<string, DayGroup>();
    for (const tx of txs) {
      const date = isoFromDbDate(tx.occurredOn);
      const cur =
        byDay.get(date) ?? ({ date, total: 0, items: [] } satisfies DayGroup);
      const amount = Number(tx.amount);
      cur.total += amount;
      cur.items.push({
        id: tx.id,
        kind: 'tx',
        amount,
        note: tx.note,
        type: tx.type,
        createdAt: tx.createdAt.toISOString(),
        category: {
          id: tx.category.id,
          name: tx.category.name,
          nameAr: tx.category.nameAr,
          color: tx.category.color,
          emoji: tx.category.emoji,
          parentId: tx.category.parentId,
        },
        account: tx.account,
        user: {
          id: tx.user.id,
          name: tx.user.name,
          nameAr: tx.user.nameAr,
        },
      });
      byDay.set(date, cur);
    }

    const days = [...byDay.values()].sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    const total = days.reduce((s, d) => s + d.total, 0);
    const purchaseCount = days.reduce((s, d) => s + d.items.length, 0);

    return {
      from,
      to,
      total,
      purchaseCount,
      dayCount: days.length,
      truncated: txs.length >= ITEM_CAP,
      days,
    };
  }

  /** Income entries in a payday (personal) or calendar (house) budget period. */
  async listPeriodIncome(
    membership: MembershipContext,
    userId: string,
    periodKey?: string,
  ) {
    const PERIOD_KEY_RE = /^\d{4}-\d{2}$/;
    if (periodKey && !PERIOD_KEY_RE.test(periodKey)) {
      throw new BadRequestException('Pick a valid month (YYYY-MM)');
    }
    const startDay = await this.resolveBudgetStartDay(membership, userId);
    const range = budgetMonthRange(periodKey ?? new Date(), startDay);

    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId: membership.householdId,
        type: 'INCOME',
        occurredOn: {
          gte: dateOnlyUtc(range.from),
          lte: dateOnlyUtc(range.to),
        },
        category: nonPeriodIncomeCategoryFilter,
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      take: 500,
      select: {
        id: true,
        amount: true,
        occurredOn: true,
        note: true,
        createdAt: true,
        category: {
          select: { id: true, name: true, nameAr: true, emoji: true, color: true },
        },
        account: { select: { id: true, name: true, type: true } },
      },
    });

    const items = rows.map((row) => ({
      id: row.id,
      amount: Number(row.amount),
      occurredOn: isoFromDbDate(row.occurredOn),
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      category: row.category,
      account: row.account,
    }));
    const total = items.reduce((s, row) => s + row.amount, 0);

    return {
      periodKey: range.key,
      periodFrom: range.from,
      periodTo: range.to,
      budgetMonthStartDay: startDay,
      total,
      count: items.length,
      items,
    };
  }
}
