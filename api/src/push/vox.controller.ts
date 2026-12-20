import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsDateString, IsIn, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { cairoNow, cinemas, scheduleUrl } from './vox';
import { HelperScheduler } from './helper-scheduler.service';

const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

class CreateAlert {
  @Matches(/[\p{L}\p{N}]/u) @MaxLength(120) movie: string;
  @IsIn(Object.keys(cinemas)) cinema: string;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) day: string;
  @Matches(clock) start: string;
  @Matches(clock) end: string;
}

@Controller('helpers/vox')
@UseGuards(JwtAuthGuard)
export class VoxController {
  constructor(
    private prisma: PrismaService,
    private scheduler: HelperScheduler,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const alerts = await this.prisma.voxAlert.findMany({
      where: { userId: user.id },
      orderBy: [{ day: 'desc' }, { start: 'asc' }],
    });
    const now = cairoNow();
    const active = alerts.some(
      (a) =>
        !a.notifiedAt &&
        (a.day > now.day || (a.day === now.day && a.end > now.time)),
    );
    return {
      cinemas,
      now,
      active,
      alerts: alerts.map((a) => ({
        ...a,
        scheduleUrl: scheduleUrl(a.cinema, a.day),
      })),
    };
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateAlert) {
    const now = cairoNow();
    if (
      dto.start > dto.end ||
      dto.day < now.day ||
      (dto.day === now.day && dto.end <= now.time)
    )
      throw new BadRequestException(
        'Choose a future VOX showtime in Cairo time',
      );
    const data = { ...dto, movie: dto.movie.trim(), userId: user.id };
    const created = await this.prisma.voxAlert.upsert({
      where: { userId_movie_cinema_day_start_end: data },
      create: data,
      update: {},
    });
    void this.scheduler.reschedule('vox-create');
    return created;
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const result = await this.prisma.voxAlert.deleteMany({
      where: { id, userId: user.id },
    });
    void this.scheduler.reschedule('vox-delete');
    return result;
  }
}
