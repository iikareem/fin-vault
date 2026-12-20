import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { cairoNow } from './vox';
import { VoxService } from './vox.service';
import { HelperSweepService } from './helper-sweep.service';
import {
  cairoClock,
  nextSubscriptionRenewal,
  reminderDue,
  reminderExpiresAt,
  reminderStartAt,
  addCalendarDays,
} from './helper-calendar';

export const VOX_MS = 2 * 60 * 1000;
export const MARKET_MS = 30 * 60 * 1000;
export const RETRY_MS = 60 * 1000;
const LEASE_MS = 10 * 60 * 1000;
export const MAX_TIMEOUT_MS = 6 * 60 * 60 * 1000;
const MIN_DELAY_MS = 1000;

type Lane = 'vox' | 'market' | 'reminder';

type Plan = {
  vox: boolean;
  market: boolean;
  reminderAt: number | null;
};

@Injectable()
export class HelperScheduler implements OnModuleInit, OnModuleDestroy {
  private log = new Logger(HelperScheduler.name);
  private timers: Partial<Record<Lane, NodeJS.Timeout>> = {};
  private dueAt: Partial<Record<Lane, number>> = {};
  private recoverTimer: NodeJS.Timeout | null = null;
  private seq = 0;
  private chain: Promise<void> = Promise.resolve();
  private stopped = false;
  voxArms = 0;
  marketArms = 0;
  reminderArms = 0;

  constructor(
    private prisma: PrismaService,
    private vox: VoxService,
    private helpers: HelperSweepService,
  ) {}

  onModuleInit() {
    void this.reschedule('startup');
  }

  onModuleDestroy() {
    this.stopped = true;
    this.clearAll();
    this.clearRecover();
  }

  reschedule(_reason = 'change') {
    if (this.stopped) return this.chain;
    const id = ++this.seq;
    const startup = _reason === 'startup';
    this.clearAll();
    this.clearRecover();
    this.chain = this.chain
      .then(async () => {
        if (this.stopped || id !== this.seq) return;
        try {
          await this.armAll(id, startup, !startup);
        } catch (error) {
          this.recover(id, startup, error);
        }
      })
      .catch((error) => this.recover(id, startup, error));
    return this.chain;
  }

  private recover(id: number, startup: boolean, error: unknown) {
    this.log.warn(error);
    if (this.stopped || id !== this.seq) return;
    this.clearRecover();
    this.recoverTimer = setTimeout(() => {
      this.recoverTimer = null;
      if (this.stopped || id !== this.seq) return;
      this.chain = this.chain
        .then(async () => {
          if (this.stopped || id !== this.seq) return;
          try {
            await this.armAll(id, true, false);
          } catch (retryError) {
            this.recover(id, startup, retryError);
          }
        })
        .catch((retryError) => this.recover(id, startup, retryError));
    }, RETRY_MS);
  }

  private clearRecover() {
    if (this.recoverTimer) clearTimeout(this.recoverTimer);
    this.recoverTimer = null;
  }

  private clearAll() {
    for (const lane of ['vox', 'market', 'reminder'] as Lane[]) {
      this.clearLane(lane);
    }
  }

  private clearLane(lane: Lane) {
    const timer = this.timers[lane];
    if (timer) clearTimeout(timer);
    delete this.timers[lane];
  }

  private async armAll(id: number, startup: boolean, preserve: boolean) {
    const plan = await this.plan(new Date());
    if (this.stopped || id !== this.seq) return;
    this.armFromPlan(id, plan, startup, false, undefined, preserve);
  }

  private remainingDelay(lane: Lane, fallback: number, preserve: boolean) {
    if (!preserve) return fallback;
    const due = this.dueAt[lane];
    if (due == null) return fallback;
    const remaining = due - Date.now();
    if (remaining <= 0) return 0;
    return remaining;
  }

  private armFromPlan(
    id: number,
    plan: Plan,
    startup: boolean,
    retry: boolean,
    only?: Lane,
    preserve = false,
  ) {
    if (this.stopped || id !== this.seq) return;
    const now = Date.now();
    if ((!only || only === 'vox') && plan.vox) {
      this.voxArms += 1;
      const delay = retry
        ? RETRY_MS
        : this.remainingDelay('vox', startup ? 0 : VOX_MS, preserve);
      this.dueAt.vox = now + delay;
      this.schedule('vox', id, delay, () => this.runVox(id));
    } else if (!only || only === 'vox') {
      this.clearLane('vox');
      delete this.dueAt.vox;
    }

    if ((!only || only === 'market') && plan.market) {
      this.marketArms += 1;
      const delay = retry
        ? RETRY_MS
        : this.remainingDelay('market', startup ? 0 : MARKET_MS, preserve);
      this.dueAt.market = now + delay;
      this.schedule('market', id, delay, () => this.runMarket(id));
    } else if (!only || only === 'market') {
      this.clearLane('market');
      delete this.dueAt.market;
    }

    if ((!only || only === 'reminder') && plan.reminderAt != null) {
      this.reminderArms += 1;
      let delay = retry ? RETRY_MS : Math.max(0, plan.reminderAt - now);
      if (!retry && delay === 0 && !startup) delay = RETRY_MS;
      this.dueAt.reminder = now + delay;
      this.schedule('reminder', id, delay, () => this.runReminder(id));
    } else if (!only || only === 'reminder') {
      this.clearLane('reminder');
      delete this.dueAt.reminder;
    }
  }

  private schedule(
    lane: Lane,
    id: number,
    delay: number,
    run: () => Promise<boolean>,
  ) {
    if (this.stopped || id !== this.seq) return;
    this.clearLane(lane);
    if (delay <= 0) {
      void this.fire(lane, id, run);
      return;
    }
    const wait = Math.min(Math.max(delay, MIN_DELAY_MS), MAX_TIMEOUT_MS);
    const chained = delay > MAX_TIMEOUT_MS;
    this.timers[lane] = setTimeout(() => {
      void this.fire(lane, id, run, chained);
    }, wait);
  }

  private scheduleRearm(
    lane: Lane,
    id: number,
    delay: number,
    retry: boolean,
  ) {
    if (this.stopped || id !== this.seq) return;
    this.clearLane(lane);
    this.timers[lane] = setTimeout(() => {
      void this.rearmOnly(lane, id, retry);
    }, delay);
  }

  private async rearmOnly(lane: Lane, id: number, retry: boolean) {
    if (this.stopped || id !== this.seq) return;
    try {
      await this.rearmLane(lane, id, retry);
    } catch (error) {
      this.log.warn(error);
      if (!this.stopped && id === this.seq) {
        this.scheduleRearm(lane, id, RETRY_MS, retry);
      }
    }
  }

  private async fire(
    lane: Lane,
    id: number,
    run: () => Promise<boolean>,
    chained = false,
  ) {
    if (this.stopped || id !== this.seq) return;
    if (chained) {
      const remaining = Math.max(
        0,
        (this.dueAt[lane] ?? Date.now()) - Date.now(),
      );
      this.schedule(lane, id, remaining, run);
      return;
    }
    let failed = false;
    try {
      failed = await run();
    } catch (error) {
      this.log.warn(error);
      failed = true;
    }
    if (this.stopped || id !== this.seq) return;
    try {
      await this.rearmLane(lane, id, failed);
    } catch (error) {
      this.log.warn(error);
      if (!this.stopped && id === this.seq) {
        this.scheduleRearm(lane, id, RETRY_MS, failed);
      }
    }
  }

  private async rearmLane(lane: Lane, id: number, retry: boolean) {
    const now = new Date();
    const plan: Plan = { vox: false, market: false, reminderAt: null };
    if (lane === 'vox') plan.vox = await this.planVox(now);
    if (lane === 'market') plan.market = await this.planMarket(now);
    if (lane === 'reminder') plan.reminderAt = await this.planReminder(now);
    if (this.stopped || id !== this.seq) return;
    this.armFromPlan(id, plan, false, retry, lane, false);
  }

  private async runVox(id: number) {
    if (id !== this.seq) return false;
    const result = await this.vox.sweep();
    return result.failed > 0;
  }

  private async runMarket(id: number) {
    if (id !== this.seq) return false;
    const result = await this.helpers.sweepMarkets();
    return result.failed > 0;
  }

  private async runReminder(id: number) {
    if (id !== this.seq) return false;
    const result = await this.helpers.sweepReminders();
    return result.failed > 0;
  }

  async plan(now = new Date()): Promise<Plan> {
    const [vox, market, reminderAt] = await Promise.all([
      this.planVox(now),
      this.planMarket(now),
      this.planReminder(now),
    ]);
    return { vox, market, reminderAt };
  }

  private async planVox(now: Date) {
    const voxNow = cairoNow(now);
    const voxAlerts = await this.prisma.voxAlert.findMany({
      where: {
        notifiedAt: null,
        day: { gte: voxNow.day },
        user: { pushSubscriptions: { some: {} } },
      },
      select: { day: true, end: true, claimedAt: true },
    });
    return voxAlerts.some(
      (alert) =>
        alert.day > voxNow.day ||
        (alert.day === voxNow.day && alert.end > voxNow.time),
    );
  }

  private async planMarket(now: Date) {
    void now;
    const eligibleUser = { pushSubscriptions: { some: {} } };
    const [currencies, golds] = await Promise.all([
      this.prisma.currencyWatch.count({
        where: { notifiedAt: null, user: eligibleUser },
      }),
      this.prisma.goldWatch.count({
        where: { notifiedAt: null, user: eligibleUser },
      }),
    ]);
    return currencies + golds > 0;
  }

  private async planReminder(now: Date) {
    const clock = cairoClock(now);
    const staleClaim = new Date(now.getTime() - LEASE_MS);
    const eligibleUser = { pushSubscriptions: { some: {} } };
    const [reminders, expiries] = await Promise.all([
      this.prisma.subscriptionReminder.findMany({
        where: { user: eligibleUser },
        select: {
          renewalDay: true,
          firstRenewsOn: true,
          leadDays: true,
          notifiedPeriod: true,
          claimedAt: true,
        },
      }),
      this.prisma.expiryReminder.findMany({
        where: {
          notifiedAt: null,
          expiresOn: { gt: clock.day },
          user: eligibleUser,
        },
        select: {
          expiresOn: true,
          leadDays: true,
          claimedAt: true,
        },
      }),
    ]);

    let reminderAt: number | null = null;
    const consider = (at: number) => {
      if (reminderAt == null || at < reminderAt) reminderAt = at;
    };

    for (const reminder of reminders) {
      const eventOn = nextSubscriptionRenewal(
        clock.day,
        reminder.renewalDay,
        reminder.firstRenewsOn || '1970-01-01',
      );
      const period = eventOn.slice(0, 7);
      if (reminder.notifiedPeriod === period || clock.day >= eventOn) {
        const nextEvent = nextSubscriptionRenewal(
          addCalendarDays(eventOn, 1),
          reminder.renewalDay,
          reminder.firstRenewsOn || '1970-01-01',
        );
        const start = reminderStartAt(nextEvent, reminder.leadDays).getTime();
        if (start > now.getTime()) consider(start);
        continue;
      }
      const due = reminderDue({ now, eventOn, leadDays: reminder.leadDays });
      const claimed =
        reminder.claimedAt != null && reminder.claimedAt > staleClaim;
      if (claimed) {
        consider(reminder.claimedAt!.getTime() + LEASE_MS + 1000);
      } else if (due) {
        consider(now.getTime());
      } else {
        const start = reminderStartAt(eventOn, reminder.leadDays).getTime();
        if (start > now.getTime()) consider(start);
      }
    }

    for (const reminder of expiries) {
      const due = reminderDue({
        now,
        eventOn: reminder.expiresOn,
        leadDays: reminder.leadDays,
      });
      const claimed =
        reminder.claimedAt != null && reminder.claimedAt > staleClaim;
      if (claimed) {
        consider(reminder.claimedAt!.getTime() + LEASE_MS + 1000);
      } else if (due) {
        consider(now.getTime());
      } else {
        const start = reminderStartAt(
          reminder.expiresOn,
          reminder.leadDays,
        ).getTime();
        const expires = reminderExpiresAt(reminder.expiresOn).getTime();
        if (start > now.getTime() && start < expires) consider(start);
      }
    }

    return reminderAt;
  }
}
