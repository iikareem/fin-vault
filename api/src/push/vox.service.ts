import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import * as cron from 'node-cron';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from './push.service';
import { cairoNow, cinemas, findMatch, sessions } from './vox';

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
      include: { user: { select: { locale: true } } },
    });
    const schedules = new Map<string, ReturnType<typeof sessions>>();
    for (const alert of alerts) {
      const { id, userId, cinema, day, end } = alert;
      if (day === now.day && end <= now.time) continue;
      const url =
        'https://egy.voxcinemas.com/showtimes?c=' +
        encodeURIComponent(cinema) +
        '&d=' +
        day.replaceAll('-', '');
      try {
        if (!schedules.has(url)) {
          schedules.set(url, []);
          const response = await fetch(url, {
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) throw new Error('VOX HTTP ' + response.status);
          schedules.set(url, sessions(await response.text(), cinema, day));
        }
        const show = findMatch(schedules.get(url)!, alert);
        if (!show) continue;
        // Claim once across API replicas. A crashed worker's lease expires after ten minutes.
        const claimedAt = new Date();
        const claim = await this.prisma.voxAlert.updateMany({
          where: { id, ...free },
          data: { claimedAt },
        });
        if (!claim.count) continue;
        const sent = await this.push.deliverToUser(userId, {
          kind: 'VOX',
          title:
            alert.user.locale === 'ar'
              ? 'عرض متاح في VOX'
              : 'VOX showtime available',
          body: [show.title, cinemas[cinema], day, show.time].join(' · '),
          url: '/profile/helpers',
        });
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
