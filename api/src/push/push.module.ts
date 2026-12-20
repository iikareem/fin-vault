import { VoxController } from './vox.controller';
import { VoxService } from './vox.service';
import { Module } from '@nestjs/common';
import { PushService } from './push.service';
import { PushController } from './push.controller';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';

@Module({
  imports: [SubscriptionsModule],
  providers: [PushService, VoxService],
  controllers: [PushController, VoxController],
  exports: [PushService],
})
export class PushModule {}
