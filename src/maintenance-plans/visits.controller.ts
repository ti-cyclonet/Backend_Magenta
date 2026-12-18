import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { MaintenancePlansService } from './maintenance-plans.service';

class VisitsQuery {
  @IsDateString()
  from: string;

  @IsDateString()
  to: string;
}

/** Visitas futuras de los mantenimientos recurrentes, para la agenda. */
@ApiTags('maintenance-plans')
@ApiBearerAuth()
@Controller('maintenance-plans')
export class VisitsController {
  constructor(
    private readonly plans: MaintenancePlansService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get('visits')
  async visits(@CurrentUser() user: AuthUser, @Query() q: VisitsQuery) {
    return this.plans.visits(await this.technicians.idFor(user), new Date(q.from), new Date(q.to));
  }
}
