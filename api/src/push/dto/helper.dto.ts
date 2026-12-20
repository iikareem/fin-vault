import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const day = /^\d{4}-\d{2}-\d{2}$/;

function trim(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export class CreateSubscriptionReminderDto {
  @Transform(({ value }) => trim(value))
  @IsString()
  @Matches(/[\p{L}\p{N}]/u)
  @MaxLength(80)
  name: string;

  @IsDateString({ strict: true })
  @Matches(day)
  renewsOn: string;

  @IsInt()
  @IsIn([1, 3, 7])
  leadDays: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  subscriptionId?: string;
}

export class CreateExpiryReminderDto {
  @Transform(({ value }) => trim(value))
  @IsString()
  @Matches(/[\p{L}\p{N}]/u)
  @MaxLength(40)
  label: string;

  @IsDateString({ strict: true })
  @Matches(day)
  expiresOn: string;

  @IsInt()
  @Min(1)
  @Max(30)
  leadDays: number;
}

export class CreateCurrencyWatchDto {
  @IsIn(['USD', 'EUR', 'SAR'])
  currency: 'USD' | 'EUR' | 'SAR';

  @IsIn(['AT_OR_ABOVE', 'AT_OR_BELOW'])
  direction: 'AT_OR_ABOVE' | 'AT_OR_BELOW';

  @IsNumber()
  @Min(0.0001)
  @Max(1000000)
  targetEgp: number;
}

export class CreateGoldWatchDto {
  @IsIn([18, 21, 24])
  karat: 18 | 21 | 24;

  @IsIn(['AT_OR_ABOVE', 'AT_OR_BELOW'])
  direction: 'AT_OR_ABOVE' | 'AT_OR_BELOW';

  @IsNumber()
  @Min(0.0001)
  @Max(1000000)
  targetEgp: number;
}
