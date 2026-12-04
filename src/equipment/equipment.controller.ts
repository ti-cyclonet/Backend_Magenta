import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { CreateEquipmentDto, ListEquipmentQuery, UpdateEquipmentDto } from './dto/equipment.dto';
import { CreateEquipmentTypeDto, UpdateEquipmentTypeDto } from './dto/equipment-type.dto';
import { EquipmentService } from './equipment.service';
import { EquipmentTypesService } from './equipment-types.service';

@ApiTags('equipment-types')
@ApiBearerAuth()
@Controller('equipment-types')
export class EquipmentTypesController {
  constructor(
    private readonly types: EquipmentTypesService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    return this.types.list(await this.technicians.idFor(user));
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateEquipmentTypeDto) {
    return this.types.create(await this.technicians.idFor(user), dto);
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEquipmentTypeDto) {
    return this.types.update(await this.technicians.idFor(user), id, dto);
  }
}

@ApiTags('equipment')
@ApiBearerAuth()
@Controller('equipment')
export class EquipmentController {
  constructor(
    private readonly equipment: EquipmentService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() query: ListEquipmentQuery) {
    return this.equipment.list(await this.technicians.idFor(user), query);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.get(await this.technicians.idFor(user), id);
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateEquipmentDto) {
    return this.equipment.create(await this.technicians.idFor(user), dto);
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEquipmentDto) {
    return this.equipment.update(await this.technicians.idFor(user), id, dto);
  }

  @Delete(':id')
  async archive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.archive(await this.technicians.idFor(user), id);
  }
}
