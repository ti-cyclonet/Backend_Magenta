import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { MaintenancePlanDto } from './dto/plan.dto';
import { MaintenancePlansService } from './maintenance-plans.service';

/** Mantenimiento recurrente de un equipo (uno por equipo). */
@ApiTags('equipment')
@ApiBearerAuth()
@Controller('equipment/:id/plan')
export class MaintenancePlansController {
  constructor(
    private readonly plans: MaintenancePlansService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get()
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.plans.get(await this.technicians.idFor(user), id);
  }

  @Put()
  async save(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MaintenancePlanDto) {
    return this.plans.save(await this.technicians.idFor(user), id, dto);
  }

  @Delete()
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.plans.remove(await this.technicians.idFor(user), id);
  }
}
