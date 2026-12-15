import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HouseholdKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { actorForSpace } from '../households/house-actor';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import {
  ATTACHMENT_MAX_COUNT,
  assertAttachmentFile,
  attachmentMeta,
  attachmentMetaList,
} from './attachment.constants';

const ATTACHMENT_META_SELECT = {
  id: true,
  filename: true,
  mimeType: true,
  sizeBytes: true,
} as const;

const ATTACHMENTS_INCLUDE = {
  attachments: {
    select: ATTACHMENT_META_SELECT,
    orderBy: { createdAt: 'asc' as const },
  },
};

@Injectable()
export class TransactionsService {
  constructor(private prisma: PrismaService) {}

  async list(householdId: string, kind: HouseholdKind, day?: string) {
    const rows = await this.prisma.transaction.findMany({
      where: {
        householdId,
        ...(day ? { occurredOn: new Date(day) } : {}),
      },
      include: {
        account: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, nameAr: true, color: true, kind: true } },
        user: { select: { id: true, name: true, nameAr: true } },
        travel: { select: { id: true, name: true } },
        ...ATTACHMENTS_INCLUDE,
      },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      take: day ? 200 : 80,
    });
    return rows.map((row) => {
      const shaped = actorForSpace(kind, row);
      return {
        ...shaped,
        travel: row.travel
          ? { id: row.travel.id, name: row.travel.name }
          : null,
        attachments: attachmentMetaList(row.attachments),
      };
    });
  }

  async create(
    householdId: string,
    kind: HouseholdKind,
    userId: string,
    dto: CreateTransactionDto,
  ) {
    if (dto.type === 'TRACK' && kind !== 'PERSONAL') {
      throw new BadRequestException('Track-only spend is for personal books');
    }
    const category = await this.prisma.category.findFirst({
      where: { id: dto.categoryId, householdId },
    });
    if (!category) throw new BadRequestException('Unknown category');
    if (
      (dto.type === 'EXPENSE' || dto.type === 'TRACK') &&
      category.kind !== 'EXPENSE'
    ) {
      throw new BadRequestException('Pick an expense category');
    }
    if (dto.type === 'INCOME' && category.kind !== 'INCOME') {
      throw new BadRequestException('Pick an income category');
    }

    let accountId = dto.accountId;
    if (!accountId) {
      if (dto.type !== 'TRACK') {
        throw new BadRequestException('Pick a wallet');
      }
      const cash = await this.prisma.account.findFirst({
        where: {
          householdId,
          archived: false,
          type: 'CASH',
          name: { in: ['Current', 'Cash'] },
        },
      });
      if (!cash) throw new BadRequestException('No cash wallet');
      accountId = cash.id;
    } else {
      const account = await this.prisma.account.findFirst({
        where: { id: accountId, householdId },
      });
      if (!account) throw new BadRequestException('Unknown account');
    }

    const created = await this.prisma.transaction.create({
      data: {
        householdId,
        userId,
        accountId,
        categoryId: dto.categoryId,
        type: dto.type,
        amount: new Prisma.Decimal(dto.amount),
        occurredOn: new Date(dto.occurredOn),
        note: dto.note ?? '',
      },
      include: {
        account: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, nameAr: true, color: true, kind: true } },
        user: { select: { id: true, name: true, nameAr: true } },
        ...ATTACHMENTS_INCLUDE,
      },
    });
    const shaped = actorForSpace(kind, created);
    return {
      ...shaped,
      attachments: attachmentMetaList(created.attachments),
    };
  }

  async update(
    householdId: string,
    kind: HouseholdKind,
    id: string,
    dto: UpdateTransactionDto,
  ) {
    const tx = await this.prisma.transaction.findFirst({
      where: { id, householdId },
      include: {
        payoutHouse: true,
        payoutPersonal: true,
        charityGift: true,
        charityHouseGift: true,
        claimPersonal: true,
        coverHouse: true,
      },
    });
    if (!tx) throw new NotFoundException();
    if (tx.type === 'REIMBURSEMENT') {
      throw new BadRequestException('Edit the payback from the home list');
    }

    const data: Prisma.TransactionUpdateInput = {};
    if (dto.amount !== undefined) data.amount = new Prisma.Decimal(dto.amount);
    if (dto.note !== undefined) data.note = dto.note;
    if (dto.occurredOn) data.occurredOn = new Date(dto.occurredOn);
    if (dto.accountId) {
      const account = await this.prisma.account.findFirst({
        where: { id: dto.accountId, householdId },
      });
      if (!account) throw new BadRequestException('Unknown account');
      data.account = { connect: { id: dto.accountId } };
    }
    if (dto.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, householdId },
      });
      if (!category) throw new BadRequestException('Unknown category');
      data.category = { connect: { id: dto.categoryId } };
    }

    await this.prisma.$transaction(async (db) => {
      await db.transaction.update({ where: { id }, data });
      if (dto.amount !== undefined) {
        if (tx.payoutHouse) {
          await db.transaction.update({
            where: { id: tx.payoutHouse.personalTxId },
            data: { amount: new Prisma.Decimal(dto.amount) },
          });
          await db.housePayout.update({
            where: { id: tx.payoutHouse.id },
            data: { amount: new Prisma.Decimal(dto.amount) },
          });
        }
        if (tx.charityGift) {
          await db.charityGift.update({
            where: { id: tx.charityGift.id },
            data: { amount: new Prisma.Decimal(dto.amount) },
          });
        }
        if (tx.charityHouseGift) {
          await db.charityGift.update({
            where: { id: tx.charityHouseGift.id },
            data: { amount: new Prisma.Decimal(dto.amount) },
          });
        }
        if (tx.claimPersonal && tx.claimPersonal.status === 'OPEN') {
          await db.houseClaim.update({
            where: { id: tx.claimPersonal.id },
            data: { amount: new Prisma.Decimal(dto.amount) },
          });
        }
        if (tx.coverHouse && tx.coverHouse.status === 'OPEN') {
          await db.houseCover.update({
            where: { id: tx.coverHouse.id },
            data: { amount: new Prisma.Decimal(dto.amount) },
          });
        }
      }
      if (dto.occurredOn) {
        const on = new Date(dto.occurredOn);
        if (tx.payoutHouse) {
          await db.transaction.update({
            where: { id: tx.payoutHouse.personalTxId },
            data: { occurredOn: on },
          });
          await db.housePayout.update({
            where: { id: tx.payoutHouse.id },
            data: { occurredOn: on },
          });
        }
        if (tx.charityGift) {
          await db.charityGift.update({
            where: { id: tx.charityGift.id },
            data: { occurredOn: on },
          });
        }
        if (tx.charityHouseGift) {
          await db.charityGift.update({
            where: { id: tx.charityHouseGift.id },
            data: { occurredOn: on },
          });
        }
        if (tx.claimPersonal && tx.claimPersonal.status === 'OPEN') {
          await db.houseClaim.update({
            where: { id: tx.claimPersonal.id },
            data: { occurredOn: on },
          });
        }
        if (tx.coverHouse && tx.coverHouse.status === 'OPEN') {
          await db.houseCover.update({
            where: { id: tx.coverHouse.id },
            data: { occurredOn: on },
          });
        }
      }
    });

    const updated = await this.prisma.transaction.findFirstOrThrow({
      where: { id },
      include: {
        account: { select: { id: true, name: true, type: true } },
        category: { select: { id: true, name: true, nameAr: true, color: true, kind: true } },
        user: { select: { id: true, name: true, nameAr: true } },
        ...ATTACHMENTS_INCLUDE,
      },
    });
    const shaped = actorForSpace(kind, updated);
    return {
      ...shaped,
      attachments: attachmentMetaList(updated.attachments),
    };
  }

  private throwAttachmentFileError(e: unknown): never {
    const code = e instanceof Error ? e.message : '';
    if (code === 'NO_FILE') throw new BadRequestException('Choose a file');
    if (code === 'BAD_MIME') {
      throw new BadRequestException('Only images (JPEG, PNG, WebP) or PDF');
    }
    if (code === 'TOO_LARGE') {
      throw new BadRequestException('File must be 5 MB or smaller');
    }
    throw new BadRequestException('Invalid file');
  }

  async addAttachment(
    householdId: string,
    transactionId: string,
    file: Express.Multer.File | undefined,
  ) {
    try {
      assertAttachmentFile(file);
    } catch (e) {
      this.throwAttachmentFileError(e);
    }
    const safe = file!;

    const tx = await this.prisma.transaction.findFirst({
      where: { id: transactionId, householdId },
      select: {
        id: true,
        _count: { select: { attachments: true } },
      },
    });
    if (!tx) throw new NotFoundException();
    if (tx._count.attachments >= ATTACHMENT_MAX_COUNT) {
      throw new BadRequestException(
        `At most ${ATTACHMENT_MAX_COUNT} attachments per entry`,
      );
    }

    const filename = (safe.originalname || 'attachment')
      .replace(/[/\\]/g, '_')
      .slice(0, 180);

    const row = await this.prisma.transactionAttachment.create({
      data: {
        transactionId,
        filename,
        mimeType: safe.mimetype,
        sizeBytes: safe.size,
        data: Uint8Array.from(safe.buffer),
      },
      select: ATTACHMENT_META_SELECT,
    });
    return attachmentMeta(row);
  }

  async getAttachment(
    householdId: string,
    transactionId: string,
    attachmentId: string,
  ) {
    const row = await this.prisma.transactionAttachment.findFirst({
      where: {
        id: attachmentId,
        transactionId,
        transaction: { householdId },
      },
      select: {
        filename: true,
        mimeType: true,
        sizeBytes: true,
        data: true,
      },
    });
    if (!row) throw new NotFoundException();
    return row;
  }

  async removeAttachment(
    householdId: string,
    transactionId: string,
    attachmentId: string,
  ) {
    const row = await this.prisma.transactionAttachment.findFirst({
      where: {
        id: attachmentId,
        transactionId,
        transaction: { householdId },
      },
      select: { id: true },
    });
    if (!row) throw new NotFoundException();
    await this.prisma.transactionAttachment.delete({ where: { id: row.id } });
    return { ok: true };
  }

  async remove(householdId: string, id: string) {
    const tx = await this.prisma.transaction.findFirst({
      where: { id, householdId },
      include: {
        payoutHouse: true,
        payoutPersonal: true,
        charityGift: true,
        charityHouseGift: true,
        claimPersonal: true,
        coverHouse: true,
        reimbursement: true,
      },
    });
    if (!tx) throw new NotFoundException();
    if (tx.reimbursement) {
      throw new BadRequestException('This payback is tied to a pocket payment');
    }

    await this.prisma.$transaction(async (db) => {
      if (tx.payoutHouse) {
        await db.housePayout.delete({ where: { id: tx.payoutHouse.id } });
        await db.transaction.delete({ where: { id: tx.payoutHouse.personalTxId } });
      }
      if (tx.payoutPersonal) {
        await db.housePayout.delete({ where: { id: tx.payoutPersonal.id } });
        await db.transaction.delete({
          where: { id: tx.payoutPersonal.houseTxId },
        });
      }
      if (tx.charityGift) {
        await db.charityGift.delete({ where: { id: tx.charityGift.id } });
      }
      if (tx.charityHouseGift) {
        await db.charityGift.delete({ where: { id: tx.charityHouseGift.id } });
      }
      if (tx.claimPersonal) {
        if (tx.claimPersonal.status !== 'OPEN') {
          throw new BadRequestException('This was already paid back');
        }
        await db.houseClaim.delete({ where: { id: tx.claimPersonal.id } });
      }
      if (tx.coverHouse) {
        if (tx.coverHouse.status !== 'OPEN') {
          throw new BadRequestException('This was already partly repaid');
        }
        await db.houseCover.delete({ where: { id: tx.coverHouse.id } });
      }
      await db.transaction.delete({ where: { id } });
    });
    return { ok: true };
  }
}
