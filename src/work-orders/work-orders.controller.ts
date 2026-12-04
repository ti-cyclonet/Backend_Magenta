import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import {
  ChangeStatusDto, CompleteWorkOrderDto, CostDto, CreateWorkOrderDto, ListWorkOrdersQuery, SummaryQuery,
  UpdateCostDto, UpdateWorkOrderDto,
} from './dto/work-order.dto';
import { WorkOrdersService } from './work-orders.service';

@ApiTags('work-orders')
@ApiBearerAuth()
@Controller('work-orders')
export class WorkOrdersController {
  constructor(
    private readonly workOrders: WorkOrdersService,
    private readonly technicians: TechniciansService,
  ) {}

  private tech(user: AuthUser) {
    return this.technicians.idFor(user);
  }

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() query: ListWorkOrdersQuery) {
    return this.workOrders.list(await this.tech(user), query);
  }

  /** Resumen del mes: OT cerradas, ingresos, costos, comisión y utilidad. */
  @Get('summary')
  async summary(@CurrentUser() user: AuthUser, @Query() query: SummaryQuery) {
    return this.workOrders.summary(await this.tech(user), query.period);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.workOrders.get(await this.tech(user), id);
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkOrderDto) {
    return this.workOrders.create(await this.tech(user), dto);
  }

  @Patch(':id')
  async update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateWorkOrderDto) {
    return this.workOrders.update(await this.tech(user), id, dto);
  }

  @Post(':id/status')
  async changeStatus(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeStatusDto) {
    return this.workOrders.changeStatus(await this.tech(user), id, dto);
  }

  @Post(':id/complete')
  async complete(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteWorkOrderDto) {
    return this.workOrders.complete(await this.tech(user), id, dto);
  }

  @Post(':id/costs')
  async addCost(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CostDto) {
    return this.workOrders.addCost(await this.tech(user), id, dto);
  }

  @Patch(':id/costs/:costId')
  async updateCost(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('costId', ParseUUIDPipe) costId: string,
    @Body() dto: UpdateCostDto,
  ) {
    return this.workOrders.updateCost(await this.tech(user), id, costId, dto);
  }

  @Delete(':id/costs/:costId')
  async removeCost(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('costId', ParseUUIDPipe) costId: string,
  ) {
    return this.workOrders.removeCost(await this.tech(user), id, costId);
  }
}
