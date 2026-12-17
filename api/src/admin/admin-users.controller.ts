import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth-user';
import { AppAdminGuard } from './app-admin.guard';
import { AdminUsersService } from './admin-users.service';
import { ConfirmUserActionDto } from './dto/confirm-user-action.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, AppAdminGuard)
export class AdminUsersController {
  constructor(private admin: AdminUsersService) {}

  @Get('overview')
  overview(@Query('period') period?: string) {
    return this.admin.overview(period);
  }

  @Get('users')
  list(@CurrentUser() user: AuthUser) {
    return this.admin.listUsers(user.id);
  }

  @Get('users/:userId')
  detail(@CurrentUser() user: AuthUser, @Param('userId') userId: string) {
    return this.admin.userDetail(user.id, userId);
  }

  @Post('users/:userId/wipe')
  wipe(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: ConfirmUserActionDto,
  ) {
    return this.admin.wipeUserData(user.id, userId, dto.confirmEmail);
  }

  @Delete('users/:userId')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('userId') userId: string,
    @Body() dto: ConfirmUserActionDto,
  ) {
    return this.admin.deleteUser(user.id, userId, dto.confirmEmail);
  }
}
