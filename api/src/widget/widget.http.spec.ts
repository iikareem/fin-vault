import { Global, INestApplication, Logger, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../prisma/prisma.service';

process.env.JWT_SECRET = 'test-secret';
process.env.WEB_ORIGIN = 'https://vault.example';

/* eslint-disable @typescript-eslint/no-require-imports */
const { AuthModule } =
  require('../auth/auth.module') as typeof import('../auth/auth.module');
const { ConfigModule } =
  require('@nestjs/config') as typeof import('@nestjs/config');
const { WidgetModule } =
  require('./widget.module') as typeof import('./widget.module');
/* eslint-enable @typescript-eslint/no-require-imports */

type TokenRow = { userId: string; tokenHash: string; createdAt: Date };

function fakePrisma() {
  const tokens = new Map<string, TokenRow>();
  const incomeOf: Record<string, number> = { homeA: 3100, homeB: 6200 };
  return {
    tokens,
    user: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve({ id: where.id, budgetMonthStartDay: 1 }),
      ),
    },
    widgetToken: {
      findUnique: jest.fn(({ where }: { where: Partial<TokenRow> }) =>
        Promise.resolve(
          [...tokens.values()].find(
            (t) => t.userId === where.userId || t.tokenHash === where.tokenHash,
          ) ?? null,
        ),
      ),
      upsert: jest.fn(({ create }: { create: TokenRow }) => {
        const row = { ...create, createdAt: new Date() };
        tokens.set(row.userId, row);
        return Promise.resolve(row);
      }),
      deleteMany: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve({ count: Number(tokens.delete(where.userId)) }),
      ),
    },
    membership: {
      findFirst: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          where.userId === 'homeless'
            ? null
            : {
                householdId: where.userId === 'a' ? 'homeA' : 'homeB',
                household: { currency: 'EGP' },
                user: { locale: 'en', budgetMonthStartDay: 1 },
              },
        ),
      ),
    },
    transaction: {
      aggregate: jest.fn(
        ({ where }: { where: { householdId: string; type: unknown } }) =>
          Promise.resolve({
            _sum: {
              amount: where.type === 'INCOME' ? incomeOf[where.householdId] : 0,
            },
          }),
      ),
      groupBy: jest.fn(() => Promise.resolve([])),
    },
    monthSoftLimit: { findUnique: jest.fn(() => Promise.resolve(null)) },
    subscription: { findMany: jest.fn(() => Promise.resolve([])) },
  };
}

describe('widget endpoints', () => {
  let app: INestApplication<App>;
  let prisma: ReturnType<typeof fakePrisma>;
  let logged: jest.SpyInstance;

  beforeEach(async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-01T10:00:00.000Z'),
      doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'],
    });
    logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    prisma = fakePrisma();

    @Global()
    @Module({
      providers: [{ provide: PrismaService, useValue: prisma }],
      exports: [PrismaService],
    })
    class FakePrismaModule {}

    const ref = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        FakePrismaModule,
        AuthModule,
        WidgetModule,
      ],
    }).compile();
    app = ref.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    logged.mockRestore();
    jest.useRealTimers();
  });

  const login = (userId: string) =>
    `Bearer ${app.get(JwtService, { strict: false }).sign({ sub: userId })}`;
  const createToken = async (userId: string) => {
    const res = await request(app.getHttpServer())
      .post('/widget-token')
      .set('Authorization', login(userId))
      .expect(201);
    return (res.body as { token: string }).token;
  };
  const summary = (token?: string) => {
    const req = request(app.getHttpServer()).get('/v1/widget-summary');
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  it('serves a valid token and stores only its hash', async () => {
    const token = await createToken('a');
    const res = await summary(token).expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Object.keys(res.body as object).sort()).toEqual(
      [
        'change',
        'items',
        'locale',
        'main',
        'open_url',
        'status',
        'title',
        'trend',
        'updated_at',
        'version',
      ].sort(),
    );
    expect((res.body as { main: { goal: number } }).main.goal).toBe(100);
    expect(JSON.stringify([...prisma.tokens.values()])).not.toContain(token);
  });

  it.each([undefined, 'nope', `fvw_${'a'.repeat(43)}`])(
    'answers 401 for %s',
    async (token) => {
      const res = await summary(token).expect(401);
      expect(res.body).toEqual({
        error: {
          code: 'unauthorized',
          message: 'Missing or invalid widget token',
        },
      });
    },
  );

  it('keeps login tokens and widget tokens apart', async () => {
    await summary(login('a').slice(7)).expect(401);
    const token = await createToken('a');
    await request(app.getHttpServer())
      .get('/widget-token')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    await request(app.getHttpServer()).post('/widget-token').expect(401);
  });

  it('stops revoked and replaced tokens at once, even when cached', async () => {
    const first = await createToken('a');
    await summary(first).expect(200);
    const second = await createToken('a');
    await summary(first).expect(401);
    await summary(second).expect(200);
    await request(app.getHttpServer())
      .delete('/widget-token')
      .set('Authorization', login('a'))
      .expect(200);
    await summary(second).expect(401);
  });

  it('caches for 5 minutes per token and never across accounts', async () => {
    const [a, b] = [await createToken('a'), await createToken('b')];
    const goal = async (token: string) =>
      ((await summary(token).expect(200)).body as { main: { goal: number } })
        .main.goal;
    expect([await goal(a), await goal(b), await goal(a)]).toEqual([
      100, 200, 100,
    ]);
    expect(prisma.membership.findFirst).toHaveBeenCalledTimes(2);
    jest.setSystemTime(Date.now() + 5 * 60_000);
    await goal(a);
    expect(prisma.membership.findFirst).toHaveBeenCalledTimes(3);
  });

  it('ignores account ids sent by the caller', async () => {
    const token = await createToken('a');
    const res = await summary(token)
      .query({ userId: 'b', householdId: 'homeB' })
      .expect(200);
    expect((res.body as { main: { goal: number } }).main.goal).toBe(100);
  });

  it('allows 60 requests an hour, then 429 with Retry-After', async () => {
    const [a, b] = [await createToken('a'), await createToken('b')];
    for (let i = 0; i < 60; i++) await summary(a).expect(200);
    jest.setSystemTime(Date.now() + 10 * 60_000);
    const res = await summary(a).expect(429);
    expect(res.headers['retry-after']).toBe('3000');
    expect((res.body as { error: { code: string } }).error.code).toBe(
      'rate_limited',
    );
    await summary(b).expect(200);
    jest.setSystemTime(Date.now() + 50 * 60_000);
    await summary(a).expect(200);
  });

  it('uses the Cairo day and its budget month when the server is a day behind', async () => {
    jest.setSystemTime(new Date('2026-12-31T22:30:00.000Z'));
    const res = await summary(await createToken('a')).expect(200);
    const body = res.body as {
      main: { goal: number };
      trend: { date: string }[];
    };
    expect(body.trend[6].date).toBe('2027-01-01');
    expect(body.main.goal).toBe(100);
  });

  it('answers 403 without a personal space', async () => {
    const res = await summary(await createToken('homeless')).expect(403);
    expect((res.body as { error: { code: string } }).error.code).toBe(
      'forbidden',
    );
  });

  it('answers 500 in the contract shape without logging details', async () => {
    const token = await createToken('a');
    prisma.membership.findFirst.mockRejectedValue(
      new Error(`db failed for ${token}`),
    );
    const res = await summary(token).expect(500);
    expect(res.body).toEqual({
      error: { code: 'server_error', message: 'Something went wrong' },
    });
    expect(logged).toHaveBeenCalled();
    expect(JSON.stringify(logged.mock.calls)).not.toContain(token);
  });
});
