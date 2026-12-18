import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { IndicatorsService } from './indicators.service';

class IndicatorsQuery {
  @IsOptional() @IsInt() @Min(1) @Max(12)
  months?: number;
}

@ApiTags('indicators')
@ApiBearerAuth()
@Controller('indicators')
export class IndicatorsController {
  constructor(
    private readonly indicators: IndicatorsService,
    private readonly technicians: TechniciansService,
  ) {}

  /** Indicadores del técnico: meses, a tiempo, respuesta, fallas repetidas, clientes y calificación. */
  @Get()
  async get(@CurrentUser() user: AuthUser, @Query() query: IndicatorsQuery) {
    return this.indicators.forTechnician(await this.technicians.idFor(user), query.months ?? 6);
  }
}
