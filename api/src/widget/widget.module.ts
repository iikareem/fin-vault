import { Module } from '@nestjs/common';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { WidgetService } from './widget.service';
import { WidgetTokenService } from './widget-token.service';
import {
  WidgetSummaryController,
  WidgetTokenController,
} from './widget.controller';

@Module({
  imports: [SubscriptionsModule],
  providers: [WidgetService, WidgetTokenService],
  controllers: [WidgetSummaryController, WidgetTokenController],
})
export class WidgetModule {}
