import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { TransactionsService } from './transactions.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { HouseholdGuard } from '../households/household.guard';
import { HouseholdAdminGuard } from '../households/household-admin.guard';
import { CurrentMembership } from '../households/current-membership.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthUser } from '../auth/auth-user';
import { MembershipContext } from '../households/membership-context';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { ATTACHMENT_MAX_BYTES } from './attachment.constants';

@Controller('households/:householdId/transactions')
@UseGuards(JwtAuthGuard, HouseholdGuard)
export class TransactionsController {
  constructor(private txs: TransactionsService) {}

  @Get()
  list(
    @CurrentMembership() membership: MembershipContext,
    @Query('day') day?: string,
  ) {
    return this.txs.list(membership.householdId, membership.kind, day);
  }

  @Post()
  @UseGuards(HouseholdAdminGuard)
  create(
    @CurrentMembership() membership: MembershipContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTransactionDto,
  ) {
    return this.txs.create(membership.householdId, membership.kind, user.id, dto);
  }

  @Patch(':id')
  @UseGuards(HouseholdAdminGuard)
  update(
    @CurrentMembership() membership: MembershipContext,
    @Param('id') id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.txs.update(membership.householdId, membership.kind, id, dto);
  }

  @Delete(':id')
  @UseGuards(HouseholdAdminGuard)
  remove(
    @CurrentMembership() membership: MembershipContext,
    @Param('id') id: string,
  ) {
    return this.txs.remove(membership.householdId, id);
  }

  @Post(':id/attachments')
  @UseGuards(HouseholdAdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: ATTACHMENT_MAX_BYTES },
    }),
  )
  uploadAttachment(
    @CurrentMembership() membership: MembershipContext,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.txs.addAttachment(membership.householdId, id, file);
  }

  @Get(':id/attachments/:attachmentId')
  async getAttachment(
    @CurrentMembership() membership: MembershipContext,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    const row = await this.txs.getAttachment(
      membership.householdId,
      id,
      attachmentId,
    );
    return new StreamableFile(Buffer.from(row.data), {
      type: row.mimeType,
      disposition: `inline; filename="${encodeURIComponent(row.filename)}"`,
      length: row.sizeBytes,
    });
  }

  @Delete(':id/attachments/:attachmentId')
  @UseGuards(HouseholdAdminGuard)
  removeAttachment(
    @CurrentMembership() membership: MembershipContext,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.txs.removeAttachment(
      membership.householdId,
      id,
      attachmentId,
    );
  }
}
