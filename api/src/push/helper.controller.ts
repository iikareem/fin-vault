import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth-user';
import { HelperService } from './helper.service';
import {
  CreateCurrencyWatchDto,
  CreateExpiryReminderDto,
  CreateGoldWatchDto,
  CreateSubscriptionReminderDto,
} from './dto/helper.dto';

@Controller('helpers')
@UseGuards(JwtAuthGuard)
export class HelperController {
  constructor(private helpers: HelperService) {}

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.helpers.status(user.id);
  }

  @Get('subscriptions')
  listSubscriptions(@CurrentUser() user: AuthUser) {
    return this.helpers.listSubscriptions(user.id);
  }

  @Post('subscriptions')
  createSubscription(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateSubscriptionReminderDto,
  ) {
    return this.helpers.createSubscription(user.id, dto);
  }

  @Delete('subscriptions/:id')
  removeSubscription(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.helpers.removeSubscription(user.id, id);
  }

  @Get('expiries')
  listExpiries(@CurrentUser() user: AuthUser) {
    return this.helpers.listExpiries(user.id);
  }

  @Post('expiries')
  createExpiry(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateExpiryReminderDto,
  ) {
    return this.helpers.createExpiry(user.id, dto);
  }

  @Delete('expiries/:id')
  removeExpiry(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.helpers.removeExpiry(user.id, id);
  }

  @Get('currency')
  listCurrency(@CurrentUser() user: AuthUser) {
    return this.helpers.listCurrency(user.id);
  }

  @Post('currency')
  createCurrency(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateCurrencyWatchDto,
  ) {
    return this.helpers.createCurrency(user.id, dto);
  }

  @Delete('currency/:id')
  removeCurrency(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.helpers.removeCurrency(user.id, id);
  }

  @Get('gold')
  listGold(@CurrentUser() user: AuthUser) {
    return this.helpers.listGold(user.id);
  }

  @Post('gold')
  createGold(@CurrentUser() user: AuthUser, @Body() dto: CreateGoldWatchDto) {
    return this.helpers.createGold(user.id, dto);
  }

  @Delete('gold/:id')
  removeGold(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.helpers.removeGold(user.id, id);
  }
}
