import { IsIn, IsOptional } from 'class-validator';

export class TestPushDto {
  /** Delay before sending (server-side). Defaults to immediate via /push/test. */
  @IsOptional()
  @IsIn([5, 10])
  seconds?: 5 | 10;
}
