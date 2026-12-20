import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import * as cron from 'node-cron';
import { PrismaService } from '../prisma/prisma.service';
import { personFirstName, PushService } from './push.service';
import {
  cairoNow,
  cinemas,
  findMatch,
  scheduleUrl,
  sessions,
  type Session,
} from './vox';

@Injectable()
export class VoxService implements OnModuleInit, OnModuleDestroy {
  private job?: cron.ScheduledTask;
  private log = new Logger(VoxService.name);
  constructor(
    private prisma: PrismaService,
    private push: PushService,
  ) {}

  onModuleInit() {
    this.job = cron.schedule(
      '*/2 * * * *',
      async () => {
        try {
          await this.sweep();
        } catch (error) {
          this.log.error(error);
        }
      },
      { noOverlap: true },
    );
  }

  onModuleDestroy() {
    void this.job?.stop();
  }

  async sweep() {
    const now = cairoNow();
    const free = {
      notifiedAt: null,
      OR: [
        { claimedAt: null },
        { claimedAt: { lt: new Date(Date.now() - 600000) } },
      ],
    };
    const alerts = await this.prisma.voxAlert.findMany({
      where: {
        ...free,
        day: { gte: now.day },
        user: { pushSubscriptions: { some: {} } },
      },
      include: { user: { select: { locale: true, name: true, nameAr: true } } },
    });
    const schedules = new Map<string, Session[]>();
    for (const alert of alerts) {
      const { id, userId, cinema, day, end } = alert;
      if (day === now.day && end <= now.time) continue;
      const key = cinema + '/' + day;
      try {
        if (!schedules.has(key)) {
          // Avoid repeating a failed upstream request for every matching alert.
          schedules.set(key, []);
          schedules.set(key, await loadSchedule(cinema, day));
        }
        const show = findMatch(schedules.get(key)!, alert);
        if (!show) continue;
        // Claim once across API replicas. A crashed worker's lease expires after ten minutes.
        const claimedAt = new Date();
        const claim = await this.prisma.voxAlert.updateMany({
          where: { id, ...free },
          data: { claimedAt },
        });
        if (!claim.count) continue;
        const sent = await this.push.deliverToUser(
          userId,
          voxNotification(alert, show),
        );
        await this.prisma.voxAlert.updateMany({
          where: { id, claimedAt },
          data: sent
            ? {
                claimedAt: null,
                notifiedAt: new Date(),
                booking: show.booking,
                matchedTime: show.time,
              }
            : { claimedAt: null },
        });
      } catch (error) {
        this.log.warn(error);
      }
    }
  }
}

function isSession(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<Session>;
  return (
    typeof s.title === 'string' &&
    s.title.length > 0 &&
    typeof s.time === 'string' &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) &&
    typeof s.booking === 'string' &&
    /^https:\/\/egy\.voxcinemas\.com\/booking\/\d+-\d+$/.test(s.booking)
  );
}

export async function loadSchedule(
  cinema: string,
  day: string,
  worker = process.env.VOX_WORKER_URL,
  token = process.env.VOX_WORKER_TOKEN,
): Promise<Session[]> {
  if (!worker && !token) {
    // Local development can query VOX directly.
    const response = await fetch(scheduleUrl(cinema, day), {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('VOX HTTP ' + response.status);
    return sessions(await response.text(), cinema, day);
  }
  if (!worker || !token) throw new Error('Incomplete VOX worker configuration');
  const url = new URL('/sessions', worker);
  url.search = new URLSearchParams({ cinema, day }).toString();
  const signal = AbortSignal.timeout(30000);
  const request = () =>
    fetch(url.toString(), {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal,
    });
  // Railway may wake a sleeping replica after the first connection has failed.
  // Retry the read only, sharing the deadline and never retrying push delivery.
  const response = await request().catch(async (error: unknown) => {
    if (!(error instanceof TypeError) || signal.aborted) throw error;
    await delay(1200, undefined, { signal });
    return request();
  });
  if (!response.ok) throw new Error('VOX worker HTTP ' + response.status);
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isSession))
    throw new Error('Invalid VOX worker response');
  return data;
}

export function voxNotification(
  alert: {
    cinema: string;
    day: string;
    user: Parameters<typeof personFirstName>[0];
  },
  show: Session,
) {
  const { user, cinema, day } = alert;
  const name = personFirstName(user);
  const ar = user.locale === 'ar';
  // VOX already gives Cairo wall time. Keep its date and hour on any host.
  const when = new Intl.DateTimeFormat(ar ? 'ar-EG' : 'en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  }).format(new Date(day + 'T' + show.time + ':00Z'));
  return {
    kind: 'VOX' as const,
    title: ar
      ? `يا ${name}، الحجز فتح! 🍿`
      : `Hey ${name}, tickets are available! 🍿`,
    body: `${show.title} · ${cinemas[cinema]}\n${when}`,
    url: scheduleUrl(cinema, day),
  };
}
