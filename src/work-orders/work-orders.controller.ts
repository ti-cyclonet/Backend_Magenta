import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes } from '@nestjs/swagger';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import {
  AssignDto, ChangeStatusDto, CompleteWorkOrderDto, CostDto, CreateWorkOrderDto, EvidenceDto, ListWorkOrdersQuery, SummaryQuery,
  UpdateCostDto, UpdateWorkOrderDto,
} from './dto/work-order.dto';
import { WorkOrdersService } from './work-orders.service';
import { EvidenceService, MAX_PHOTO_BYTES, MAX_SIGNATURE_BYTES, UploadedImage } from './evidence.service';
import { ClientReportService } from './client-report.service';

@ApiTags('work-orders')
@ApiBearerAuth()
@Controller('work-orders')
export class WorkOrdersController {
  constructor(
    private readonly workOrders: WorkOrdersService,
    private readonly evidence: EvidenceService,
    private readonly technicians: TechniciansService,
    private readonly reports: ClientReportService,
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

  /** Empresa: asigna la orden a un técnico de su equipo, o la deja sin asignar (null). */
  @Put(':id/assignment')
  async assign(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignDto) {
    return this.workOrders.assign(await this.tech(user), id, dto.technicianId);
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

  /** Foto de evidencia (multipart: "file" + campos de EvidenceDto). Reintentar con el mismo id no la duplica. */
  @Post(':id/evidence')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } }))
  async addEvidence(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EvidenceDto,
    @UploadedFile() file: UploadedImage | undefined,
  ) {
    return this.evidence.add(await this.tech(user), id, dto, file);
  }

  @Delete(':id/evidence/:evidenceId')
  async removeEvidence(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('evidenceId', ParseUUIDPipe) evidenceId: string,
  ) {
    return this.evidence.remove(await this.tech(user), id, evidenceId);
  }

  /** Firma del cliente (PNG, multipart "file"). Volver a firmar la reemplaza. */
  @Put(':id/signature')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_SIGNATURE_BYTES, files: 1 } }))
  async setSignature(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedImage | undefined,
  ) {
    return this.evidence.setSignature(await this.tech(user), id, file);
  }
  /** Enlace del informe para el cliente (sin el valor cobrado). Si ya tiene uno vigente, el mismo. */
  @Post(':id/report-link')
  async reportLink(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.issue(await this.tech(user), id);
  }

  /** Desactiva el enlace del informe. */
  @Delete(':id/report-link')
  async revokeReportLink(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.revoke(await this.tech(user), id);
  }
}
