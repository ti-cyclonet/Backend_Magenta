import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { CostPresetDto, UpdateCostPresetDto } from './cost-preset.dto';
import { CostPresetsService } from './cost-presets.service';

@ApiTags('cost-presets')
@ApiBearerAuth()
@Controller('cost-presets')
export class CostPresetsController {
  constructor(
    private readonly presets: CostPresetsService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    return this.presets.list(await this.technicians.idFor(user));
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CostPresetDto) {
    return this.presets.create(await this.technicians.idFor(user), dto);
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCostPresetDto) {
    return this.presets.update(await this.technicians.idFor(user), id, dto);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.presets.remove(await this.technicians.idFor(user), id);
  }
}
