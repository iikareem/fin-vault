import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { WidgetModule } from '../src/widget/widget.module';
import { WidgetTokenService } from '../src/widget/widget-token.service';
import type { WidgetSummary } from '../src/widget/widget-summary';
import { purgeUserData } from '../src/admin/user-data-purge';

/** Needs a disposable database in DATABASE_URL with migrations applied. */
describe('Widget summary (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  beforeAll(async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-10T10:00:00.000Z'),
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'performance',
        'hrtime',
      ],
    });
    process.env.WEB_ORIGIN = 'https://vault.example';
    const ref = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        WidgetModule,
      ],
    }).compile();
    app = ref.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
    jest.useRealTimers();
  });

  async function account(label: string) {
    const user = await prisma.user.create({
      data: {
        name: label,
        email: `${label}-${process.hrtime.bigint()}@example.com`,
        passwordHash: 'x',
      },
    });
    const home = await prisma.household.create({
      data: {
        name: label,
        kind: 'PERSONAL',
        memberships: { create: { userId: user.id, role: 'ADMIN' } },
        accounts: { create: [{ name: 'Current' }, { name: 'Savings' }] },
      },
      include: { accounts: true },
    });
    const wallet = (name: string) =>
      home.accounts.find((a) => a.name === name)!.id;
    const category = async (name: string, kind: 'EXPENSE' | 'INCOME') =>
      (await prisma.category.findFirst({
        where: { householdId: home.id, name, kind },
      })) ??
      prisma.category.create({ data: { householdId: home.id, name, kind } });
    const tx = async (
      type: 'EXPENSE' | 'INCOME' | 'TRACK',
      amount: number,
      on: string,
      categoryName = 'General',
      from = 'Current',
    ) => {
      const cat = await category(
        categoryName,
        type === 'INCOME' ? 'INCOME' : 'EXPENSE',
      );
      return prisma.transaction.create({
        data: {
          householdId: home.id,
          accountId: wallet(from),
          categoryId: cat.id,
          userId: user.id,
          type,
          amount,
          occurredOn: day(on),
        },
      });
    };
    const bill = async (
      name: string,
      amount: number,
      billingDay: number,
      over: { from?: string; startPeriodKey?: string; active?: boolean } = {},
    ) =>
      prisma.subscription.create({
        data: {
          householdId: home.id,
          userId: user.id,
          name,
          amount,
          billingDay,
          startPeriodKey: over.startPeriodKey ?? '2026-12',
          active: over.active ?? true,
          categoryId: (await category('General', 'EXPENSE')).id,
          accountId: wallet(over.from ?? 'Current'),
        },
      });
    const { token } = await app.get(WidgetTokenService).create(user.id);
    return { user, home, tx, bill, token };
  }

  const get = async (token: string) =>
    (
      await request(app.getHttpServer())
        .get('/v1/widget-summary')
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body as WidgetSummary;

  it('follows the money rules, isolates accounts and writes nothing', async () => {
    const a = await account('a');
    const b = await account('b');

    await a.tx('INCOME', 5000, '2026-11-05'); // would trigger the savings sweep
    await a.tx('INCOME', 20000, '2026-12-01');
    await a.tx('EXPENSE', 3000, '2026-12-02');
    await a.tx('EXPENSE', 200, '2026-12-05', 'Cash withdrawal');
    await a.tx('EXPENSE', 120, '2026-12-10');
    // None of these may count.
    await a.tx('EXPENSE', 4000, '2026-12-03', 'Wallet transfer');
    await a.tx('EXPENSE', 700, '2026-12-04', 'General', 'Savings');
    await a.tx('TRACK', 500, '2026-12-06');
    await a.tx('INCOME', 900, '2026-12-06', 'Loan collected');
    await a.tx('EXPENSE', 900, '2026-12-15');

    const rent = await a.bill('Rent', 1000, 10);
    const rentTx = await a.tx('EXPENSE', 1000, '2026-12-10');
    await prisma.subscriptionPayment.create({
      data: {
        subscriptionId: rent.id,
        periodKey: '2026-12',
        amount: 1000,
        paidOn: day('2026-12-10'),
        transactionId: rentTx.id,
      },
    });
    const gym = await a.bill('Gym', 600, 11);
    await prisma.subscriptionSkip.create({
      data: { subscriptionId: gym.id, periodKey: '2026-12' },
    });
    const internet = await a.bill('Internet', 800, 12);
    const cloud = await a.bill('Cloud', 250, 11, { from: 'Savings' });
    await a.bill('Next month', 500, 11, { startPeriodKey: '2027-01' });
    await a.bill('Closed', 300, 11, { active: false });

    await prisma.monthSoftLimit.create({
      data: {
        householdId: a.home.id,
        periodKey: '2026-12',
        saveTargetAmount: 5000,
      },
    });

    const rows = async () => ({
      txs: await prisma.transaction.count(),
      plans: await prisma.monthSoftLimit.findMany({ orderBy: { id: 'asc' } }),
      tokens: await prisma.widgetToken.findMany({ orderBy: { id: 'asc' } }),
    });
    const before = await rows();
    const mine = await get(a.token);
    const theirs = await get(b.token);
    expect(await rows()).toEqual(before);

    // (20,000 - 5,000 - 4,200 - 800) / 22 days = 454.55, less 120 today.
    expect(mine.main).toMatchObject({ value: 334.55, goal: 454.55 });
    expect(mine.status?.level).toBe('ok');
    expect(mine.trend.map((p) => p.value)).toEqual([0, 200, 0, 0, 0, 0, 120]);
    expect(mine.change).toMatchObject({ percent: -93.3, good: true });
    expect(mine.items.map((i) => [i.id, i.status])).toEqual([
      [cloud.id, 'warning'],
      [internet.id, 'ok'],
    ]);
    expect(Buffer.byteLength(JSON.stringify(mine))).toBeLessThan(20_000);

    expect(theirs.main).toMatchObject({ value: 0, goal: null });
    expect(theirs.items).toEqual([]);
    expect(theirs.change).toBeNull();
  });

  it('honours a custom budget start day', async () => {
    const c = await account('c');
    await prisma.user.update({
      where: { id: c.user.id },
      data: { budgetMonthStartDay: 25, locale: 'ar' },
    });
    await c.tx('INCOME', 1500, '2026-11-25');
    await c.tx('INCOME', 9000, '2026-11-24'); // previous budget month
    const s = await get(c.token);
    expect(s.main.goal).toBe(100); // 15 days: 10 to 24 December
    expect(s.locale).toBe('ar');
  });

  it('drops the token when an admin clears the account’s data', async () => {
    const d = await account('d');
    await prisma.$transaction((tx) => purgeUserData(tx, d.user.id));
    await request(app.getHttpServer())
      .get('/v1/widget-summary')
      .set('Authorization', `Bearer ${d.token}`)
      .expect(401);
  });
});
