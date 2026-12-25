import {
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Post,
  UnauthorizedException,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth-user';
import { WidgetErrorFilter } from './widget-error.filter';
import { WidgetService } from './widget.service';
import { WidgetTokenService } from './widget-token.service';

/** Public as /api/v1/widget-summary through the web proxy. */
@Controller('v1/widget-summary')
@UseFilters(WidgetErrorFilter)
export class WidgetSummaryController {
  constructor(
    private tokens: WidgetTokenService,
    private widget: WidgetService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async summary(@Headers('authorization') authorization?: string) {
    // Checked before the cache, so a revoked token stops working at once.
    const owner = await this.tokens.resolve(authorization);
    if (!owner) throw new UnauthorizedException();
    return this.widget.summary(owner.userId, owner.tokenHash);
  }
}

/** Token management for the signed-in user. */
@Controller('widget-token')
@UseGuards(JwtAuthGuard)
export class WidgetTokenController {
  constructor(private tokens: WidgetTokenService) {}

  @Get()
  status(@CurrentUser() user: AuthUser) {
    return this.tokens.status(user.id);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(@CurrentUser() user: AuthUser) {
    return this.tokens.create(user.id);
  }

  @Delete()
  revoke(@CurrentUser() user: AuthUser) {
    return this.tokens.revoke(user.id);
  }
}
