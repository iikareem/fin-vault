import { Module } from '@nestjs/common';
import { AdminActivityController } from './admin-activity.controller';
import { AdminActivityService } from './admin-activity.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { AppAdminGuard } from './app-admin.guard';

@Module({
  controllers: [AdminActivityController, AdminUsersController],
  providers: [AdminActivityService, AdminUsersService, AppAdminGuard],
})
export class AdminModule {}
