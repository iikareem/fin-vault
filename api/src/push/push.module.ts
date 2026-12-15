import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PushService } from './push.service';
import { PushController } from './push.controller';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';

@Module({
  imports: [ScheduleModule.forRoot(), SubscriptionsModule],
  providers: [PushService],
  controllers: [PushController],
  exports: [PushService],
})
export class PushModule {}
