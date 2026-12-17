import { IsEmail } from 'class-validator';

/** Destructive admin actions require typing the target's email. */
export class ConfirmUserActionDto {
  @IsEmail()
  confirmEmail: string;
}
