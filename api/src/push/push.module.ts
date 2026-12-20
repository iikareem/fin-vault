import { VoxController } from './vox.controller';
import { VoxService } from './vox.service';
import { Module } from '@nestjs/common';
import { PushService } from './push.service';
import { PushController } from './push.controller';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { GoldModule } from '../gold/gold.module';
import { HelperController } from './helper.controller';
import { HelperService } from './helper.service';
import { HelperSweepService } from './helper-sweep.service';
import { HelperScheduler } from './helper-scheduler.service';
import { FxRateService } from './fx-rate.service';

@Module({
  imports: [SubscriptionsModule, GoldModule],
  providers: [
    PushService,
    VoxService,
    HelperService,
    HelperSweepService,
    HelperScheduler,
    FxRateService,
  ],
  controllers: [PushController, VoxController, HelperController],
  exports: [PushService],
})
export class PushModule {}
