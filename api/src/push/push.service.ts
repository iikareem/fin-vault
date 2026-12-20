import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HouseholdKind, PushKind, Prisma } from '@prisma/client';
import * as cron from 'node-cron';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { cairoDayKey, CAIRO_TZ } from './cairo';
import { SubscribePushDto } from './dto/subscribe-push.dto';

type PushPayload = {
  title: string;
  body: string;
  url: string;
  kind: PushKind | 'VOX';
};

/** web-push only accepts mailto: or https: subjects. */
function normalizeVapidSubject(raw: string): string {
  const s = raw.trim();
  if (!s) return 'mailto:support@fin-vault.local';
  if (s.startsWith('mailto:') || s.startsWith('https://')) return s;
  if (s.includes('@')) return `mailto:${s}`;
  if (s.startsWith('http://')) return `https://${s.slice('http://'.length)}`;
  return `https://${s.replace(/^\/\//, '')}`;
}

export function personFirstName(user: {
  name: string;
  nameAr?: string | null;
  locale?: string | null;
}) {
  const ar = user.locale === 'ar';
  const raw =
    ar && user.nameAr?.trim() ? user.nameAr.trim() : user.name.trim();
  if (!raw) return ar ? 'صديقنا' : 'there';
  return raw.split(/\s+/)[0] || raw;
}

@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PushService.name);
  private ready = false;
  private readonly jobs: cron.ScheduledTask[] = [];

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private subscriptions: SubscriptionsService,
  ) {}

  onModuleInit() {
    const publicKey = this.config.get<string>('VAPID_PUBLIC_KEY')?.trim();
    const privateKey = this.config.get<string>('VAPID_PRIVATE_KEY')?.trim();
    const subject = normalizeVapidSubject(
      this.config.get<string>('VAPID_SUBJECT')?.trim() ||
        this.config.get<string>('WEB_ORIGIN')?.trim() ||
        '',
    );
    if (!publicKey || !privateKey) {
      this.log.warn(
        'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY missing — push disabled',
      );
      this.ready = false;
    } else {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        this.ready = true;
        this.log.log(`Web Push ready (subject ${subject}, TZ ${CAIRO_TZ})`);
      } catch (e) {
        this.ready = false;
        this.log.error(
          `Web Push init failed — push disabled: ${
            e instanceof Error ? e.message : String(e)
          }`,
        );
      }
    }

    // node-cron (CJS) — @nestjs/schedule v12 is ESM-only and breaks Nest CJS builds.
    this.jobs.push(
      cron.schedule(
        '0 9 * * *',
        () => {
          void this.cronBillDue();
        },
        { timezone: CAIRO_TZ },
      ),
      cron.schedule(
        '0 21 * * *',
        () => {
          void this.cronDailyLog();
        },
        { timezone: CAIRO_TZ },
      ),
    );
  }

  onModuleDestroy() {
    for (const job of this.jobs) {
      try {
        job.stop();
      } catch {
        /* ignore */
      }
    }
  }

  vapidPublicKey() {
    const key = this.config.get<string>('VAPID_PUBLIC_KEY')?.trim();
    if (!key || !this.ready) {
      throw new ServiceUnavailableException(
        'Push notifications are not configured',
      );
    }
    return { publicKey: key };
  }

  async subscribe(userId: string, dto: SubscribePushDto) {
    if (!this.ready) {
      throw new ServiceUnavailableException(
        'Push notifications are not configured',
      );
    }
    if (!dto.endpoint?.startsWith('https://')) {
      throw new BadRequestException('Invalid push endpoint');
    }
    const row = await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: {
        userId,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        userAgent: (dto.userAgent ?? '').slice(0, 400),
      },
      update: {
        userId,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        userAgent: (dto.userAgent ?? '').slice(0, 400),
      },
      select: { id: true, endpoint: true },
    });
    return { ok: true, id: row.id };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return { ok: true };
  }

  private async loadNotifyUser(userId: string) {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, nameAr: true, locale: true },
    });
  }

  async sendTest(userId: string) {
    if (!this.ready) {
      throw new ServiceUnavailableException(
        'Push notifications are not configured',
      );
    }
    const user = await this.loadNotifyUser(userId);
    const name = personFirstName(user ?? { name: '', locale: 'en' });
    const ar = user?.locale === 'ar';
    const delivered = await this.deliverToUser(userId, {
      title: 'Fin Vault',
      body: ar
        ? `${name}، الإشعارات تعمل بشكل جيد.`
        : `${name}, notifications are working.`,
      url: '/profile/notifications',
      kind: PushKind.DAILY_LOG,
    });
    if (!delivered) {
      throw new BadRequestException(
        'No push subscription on this account — enable a notification toggle first',
      );
    }
    return { ok: true };
  }

  /**
   * Schedule a test push on the server so it still fires after leaving the app
   * (iOS suspends page timers).
   */
  scheduleTest(userId: string, seconds: number) {
    if (!this.ready) {
      throw new ServiceUnavailableException(
        'Push notifications are not configured',
      );
    }
    const delaySec = seconds === 10 ? 10 : 5;
    const delayMs = delaySec * 1000;
    setTimeout(() => {
      void (async () => {
        const user = await this.loadNotifyUser(userId);
        const name = personFirstName(user ?? { name: '', locale: 'en' });
        const ar = user?.locale === 'ar';
        await this.deliverToUser(userId, {
          title: 'Fin Vault',
          body: ar
            ? `${name}، هذا اختبار متأخر (${delaySec} ثوانٍ) — الإشعارات تعمل.`
            : `${name}, delayed test (${delaySec}s) — notifications work.`,
          url: '/profile/notifications',
          kind: PushKind.DAILY_LOG,
        });
      })().catch((e) =>
        this.log.warn(
          `Delayed test failed for ${userId}: ${
            e instanceof Error ? e.message : String(e)
          }`,
        ),
      );
    }, delayMs);
    return { ok: true, seconds: delaySec };
  }

  /** 09:00 Africa/Cairo — commitments due today. */
  async cronBillDue() {
    try {
      await this.runBillDueSweep();
    } catch (e) {
      this.log.error(
        `Bill due cron crashed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /** 21:00 Africa/Cairo — nothing logged today. */
  async cronDailyLog() {
    try {
      await this.runDailyLogSweep();
    } catch (e) {
      this.log.error(
        `Daily log cron crashed: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  async runBillDueSweep(now = new Date()) {
    if (!this.ready) return { sent: 0 };
    const dayKey = cairoDayKey(now);
    const users = await this.prisma.user.findMany({
      where: {
        notifyBillDue: true,
        pushSubscriptions: { some: {} },
      },
      select: {
        id: true,
        name: true,
        nameAr: true,
        locale: true,
        memberships: {
          where: { household: { kind: HouseholdKind.PERSONAL } },
          select: { householdId: true },
          take: 1,
        },
      },
    });

    let sent = 0;
    for (const user of users) {
      const householdId = user.memberships[0]?.householdId;
      if (!householdId) continue;
      if (await this.alreadySent(user.id, PushKind.BILL_DUE, dayKey)) continue;

      try {
        const summary = await this.subscriptions.summary(
          householdId,
          user.id,
          undefined,
          dayKey,
        );
        const dueToday = summary.subscriptions.filter(
          (s) => s.status === 'due' && s.dueOn === dayKey,
        );
        if (dueToday.length === 0) continue;

        const ar = user.locale === 'ar';
        const name = personFirstName(user);
        const first = dueToday[0].name;
        const body =
          dueToday.length === 1
            ? ar
              ? `${name}، ${first} مستحق اليوم`
              : `${name}, ${first} is due today`
            : ar
              ? `${name}، لديك ${dueToday.length} التزامات مستحقة اليوم`
              : `${name}, you have ${dueToday.length} commitments due today`;

        const ok = await this.claimAndSend(user.id, PushKind.BILL_DUE, dayKey, {
          title: ar ? 'Fin Vault — التزامات' : 'Fin Vault — Commitments',
          body,
          url: '/commitments',
          kind: PushKind.BILL_DUE,
        });
        if (ok) sent += 1;
      } catch (e) {
        this.log.warn(
          `Bill due sweep failed for ${user.id}: ${
            e instanceof Error ? e.message : String(e)
          }`,
        );
      }
    }
    return { sent };
  }

  async runDailyLogSweep(now = new Date()) {
    if (!this.ready) return { sent: 0 };
    const dayKey = cairoDayKey(now);
    const dayDate = new Date(`${dayKey}T00:00:00.000Z`);

    const users = await this.prisma.user.findMany({
      where: {
        notifyDailyLog: true,
        pushSubscriptions: { some: {} },
      },
      select: {
        id: true,
        name: true,
        nameAr: true,
        locale: true,
        memberships: {
          where: { household: { kind: HouseholdKind.PERSONAL } },
          select: { householdId: true },
          take: 1,
        },
      },
    });

    let sent = 0;
    for (const user of users) {
      const householdId = user.memberships[0]?.householdId;
      if (!householdId) continue;
      if (await this.alreadySent(user.id, PushKind.DAILY_LOG, dayKey)) continue;

      try {
        const count = await this.prisma.transaction.count({
          where: {
            householdId,
            userId: user.id,
            occurredOn: dayDate,
            type: { in: ['EXPENSE', 'INCOME', 'TRACK'] },
          },
        });
        if (count > 0) continue;

        const ar = user.locale === 'ar';
        const name = personFirstName(user);
        const ok = await this.claimAndSend(user.id, PushKind.DAILY_LOG, dayKey, {
          title: 'Fin Vault',
          body: ar
            ? `${name}، لا تنسَ تسجيل شيء اليوم`
            : `${name}, don't forget to log something today`,
          url: '/add',
          kind: PushKind.DAILY_LOG,
        });
        if (ok) sent += 1;
      } catch (e) {
        this.log.warn(
          `Daily log sweep failed for ${user.id}: ${
            e instanceof Error ? e.message : String(e)
          }`,
        );
      }
    }
    return { sent };
  }

  private async alreadySent(userId: string, kind: PushKind, dayKey: string) {
    const row = await this.prisma.pushDeliveryLog.findUnique({
      where: {
        userId_kind_dayKey: { userId, kind, dayKey },
      },
      select: { id: true },
    });
    return Boolean(row);
  }

  /** Insert delivery log first (unique) then send; roll back log if no delivery. */
  private async claimAndSend(
    userId: string,
    kind: PushKind,
    dayKey: string,
    payload: PushPayload,
  ) {
    try {
      await this.prisma.pushDeliveryLog.create({
        data: { userId, kind, dayKey },
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      ) {
        return false;
      }
      throw e;
    }

    const delivered = await this.deliverToUser(userId, payload);
    if (!delivered) {
      await this.prisma.pushDeliveryLog.deleteMany({
        where: { userId, kind, dayKey },
      });
      return false;
    }
    return true;
  }

  async deliverToUser(userId: string, payload: PushPayload) {
    if (!this.ready) return false;

    let subs: {
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    }[] = [];
    try {
      subs = await this.prisma.pushSubscription.findMany({
        where: { userId },
        select: {
          id: true,
          endpoint: true,
          p256dh: true,
          auth: true,
        },
      });
    } catch (e) {
      this.log.error(
        `Load subscriptions failed: ${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      return false;
    }
    if (subs.length === 0) return false;

    const body = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url,
      kind: payload.kind,
    });

    let anyOk = false;
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          body,
          { TTL: 60 * 60 * 12, urgency: 'normal' },
        );
        anyOk = true;
      } catch (e) {
        const status =
          e && typeof e === 'object' && 'statusCode' in e
            ? Number((e as { statusCode?: number }).statusCode)
            : 0;
        if (status === 404 || status === 410) {
          try {
            await this.prisma.pushSubscription.delete({
              where: { id: sub.id },
            });
          } catch {
            /* ignore */
          }
        } else {
          this.log.warn(
            `Push failed ${sub.id}: ${
              e instanceof Error ? e.message : String(e)
            }`,
          );
        }
      }
    }
    return anyOk;
  }
}
