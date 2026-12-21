import { IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class TeamDto {
  /** Nombre de la empresa, como lo verán sus técnicos y sus clientes. */
  @trim() @IsString() @MinLength(2) @MaxLength(120)
  name: string;
}

export class CreateInvitationDto {
  /** UUID generado en la app: reintentar no crea otra. */
  @IsUUID()
  id: string;

  /** A quién se la manda, para reconocerla en la lista. */
  @IsOptional() @trim() @IsString() @MaxLength(80)
  note?: string;
}

export class JoinDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'La invitación no es válida' })
  token: string;
}
