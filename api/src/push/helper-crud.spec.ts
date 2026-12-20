import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { HelperService } from './helper.service';
import { PrismaService } from '../prisma/prisma.service';
import { FxRateService } from './fx-rate.service';
import { GoldPriceService } from '../gold/gold-price.service';
import { HelperScheduler } from './helper-scheduler.service';
import {
  CreateCurrencyWatchDto,
  CreateExpiryReminderDto,
  CreateGoldWatchDto,
  CreateSubscriptionReminderDto,
} from './dto/helper.dto';
import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

describe('helper input validation', () => {
  it('rejects malformed reminder and watch payloads', async () => {
    const reminder = plainToInstance(CreateSubscriptionReminderDto, {
      name: '   ',
      renewsOn: '31-12-2026',
      leadDays: 2,
    });
    expect((await validate(reminder)).length).toBeGreaterThan(0);

    const expiry = plainToInstance(CreateExpiryReminderDto, {
      label: 'Passport details that are way too long for a short label!!!!',
      expiresOn: '2026-13-40',
      leadDays: 0,
    });
    expect((await validate(expiry)).length).toBeGreaterThan(0);

    const currency = plainToInstance(CreateCurrencyWatchDto, {
      currency: 'GBP',
      direction: 'UP',
      targetEgp: -1,
    });
    expect((await validate(currency)).length).toBeGreaterThan(0);

    const gold = plainToInstance(CreateGoldWatchDto, {
      karat: 22,
      direction: 'AT_OR_ABOVE',
      targetEgp: 0,
    });
    expect((await validate(gold)).length).toBeGreaterThan(0);
  });

  it('accepts typed helper payloads', async () => {
    const reminder = plainToInstance(CreateSubscriptionReminderDto, {
      name: ' Netflix ',
      renewsOn: '2026-01-31',
      leadDays: 3,
    });
    expect(await validate(reminder)).toEqual([]);
    expect(reminder.name).toBe('Netflix');
  });
});

describe('helper ownership', () => {
  it('deletes only the signed-in user row and rejects a foreign linked subscription', async () => {
    const prisma = {
      subscriptionReminder: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      subscription: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      currencyWatch: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const scheduler = { reschedule: jest.fn() };
    const service = new HelperService(
      prisma as unknown as PrismaService,
      {} as FxRateService,
      {} as GoldPriceService,
      scheduler as unknown as HelperScheduler,
    );
    await expect(
      service.createSubscription('user-a', {
        name: 'Netflix',
        renewsOn: '2027-01-31',
        leadDays: 3,
        subscriptionId: 'sub-of-b',
      }),
    ).rejects.toThrow('Linked subscription was not found');
    expect(prisma.subscription.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'sub-of-b',
        userId: 'user-a',
        household: { kind: 'PERSONAL' },
      },
      select: { id: true },
    });
    await expect(
      service.removeCurrency('user-a', 'watch-of-b'),
    ).resolves.toEqual({ count: 0 });
    expect(prisma.currencyWatch.deleteMany).toHaveBeenCalledWith({
      where: { id: 'watch-of-b', userId: 'user-a' },
    });
  });

  it('turns a unique constraint into a duplicate conflict', async () => {
    const prisma = {
      currencyWatch: {
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('dup', {
            code: 'P2002',
            clientVersion: 'test',
          }),
        ),
      },
    };
    const scheduler = { reschedule: jest.fn() };
    const service = new HelperService(
      prisma as unknown as PrismaService,
      {} as FxRateService,
      {} as GoldPriceService,
      scheduler as unknown as HelperScheduler,
    );
    await expect(
      service.createCurrency('user-a', {
        currency: 'USD',
        direction: 'AT_OR_ABOVE',
        targetEgp: 50,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
