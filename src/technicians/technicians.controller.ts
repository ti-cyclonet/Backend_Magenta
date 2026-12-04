import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from './technicians.service';

export class UpdateTechnicianDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120)
  displayName?: string;

  @IsOptional() @IsString() @MaxLength(30)
  phone?: string;

  @IsOptional() @IsString() @MaxLength(80)
  city?: string;
}

@ApiTags('technicians')
@ApiBearerAuth()
@Controller('technicians')
export class TechniciansController {
  constructor(private readonly technicians: TechniciansService) {}

  /** Perfil del técnico; la primera llamada lo crea a partir del token. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.technicians.ensure(user);
  }

  @Patch('me')
  async update(@CurrentUser() user: AuthUser, @Body() dto: UpdateTechnicianDto) {
    return this.technicians.update(await this.technicians.idFor(user), dto);
  }
}
