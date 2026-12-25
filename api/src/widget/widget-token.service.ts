import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

const TOKEN_PATTERN = /^fvw_[A-Za-z0-9_-]{43}$/;

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class WidgetTokenService {
  constructor(private prisma: PrismaService) {}

  async status(userId: string) {
    const row = await this.prisma.widgetToken.findUnique({
      where: { userId },
      select: { createdAt: true },
    });
    return { active: Boolean(row), createdAt: row?.createdAt ?? null };
  }

  /** Replaces any earlier token. The raw value is returned only here. */
  async create(userId: string) {
    const token = `fvw_${randomBytes(32).toString('base64url')}`;
    const tokenHash = hashToken(token);
    const row = await this.prisma.widgetToken.upsert({
      where: { userId },
      create: { userId, tokenHash },
      update: { tokenHash, createdAt: new Date() },
      select: { createdAt: true },
    });
    return { token, createdAt: row.createdAt };
  }

  async revoke(userId: string) {
    await this.prisma.widgetToken.deleteMany({ where: { userId } });
    return { active: false, createdAt: null };
  }

  /** Owner of the token in an Authorization header, or null. */
  async resolve(authorization?: string) {
    const token = /^Bearer +(\S+)$/i.exec(authorization ?? '')?.[1];
    if (!token || !TOKEN_PATTERN.test(token)) return null;
    const tokenHash = hashToken(token);
    const row = await this.prisma.widgetToken.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    return row ? { userId: row.userId, tokenHash } : null;
  }
}
