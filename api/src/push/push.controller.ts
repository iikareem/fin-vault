import { Body, Controller, Delete, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth-user';
import { PushService } from './push.service';
import { SubscribePushDto, UnsubscribePushDto } from './dto/subscribe-push.dto';
import { TestPushDto } from './dto/test-push.dto';
import { HelperScheduler } from './helper-scheduler.service';

@Controller('push')
@UseGuards(JwtAuthGuard)
export class PushController {
  constructor(
    private push: PushService,
    private scheduler: HelperScheduler,
  ) {}

  @Get('vapid-public-key')
  vapidPublicKey() {
    return this.push.vapidPublicKey();
  }

  @Post('subscribe')
  async subscribe(@CurrentUser() user: AuthUser, @Body() dto: SubscribePushDto) {
    const result = await this.push.subscribe(user.id, dto);
    void this.scheduler.reschedule('push-subscribe');
    return result;
  }

  @Delete('subscribe')
  async unsubscribe(
    @CurrentUser() user: AuthUser,
    @Body() dto: UnsubscribePushDto,
  ) {
    const result = await this.push.unsubscribe(user.id, dto.endpoint);
    void this.scheduler.reschedule('push-unsubscribe');
    return result;
  }

  /** Sends a one-off test notification to this user's devices. */
  @Post('test')
  test(@CurrentUser() user: AuthUser, @Body() dto: TestPushDto = {}) {
    const seconds = dto?.seconds;
    if (seconds === 5 || seconds === 10) {
      return this.push.scheduleTest(user.id, seconds);
    }
    return this.push.sendTest(user.id);
  }
}
