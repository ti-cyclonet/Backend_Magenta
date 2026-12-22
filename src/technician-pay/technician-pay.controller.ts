import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { CreateSettlementDto, PayAmountDto, PayRateDto, SettlementPaidDto } from './technician-pay.dto';
import { TechnicianPayService } from './technician-pay.service';

/** Pago de la empresa a sus técnicos. Todo queda limitado a la cuenta de quien consulta. */
@ApiTags('technician-pay')
@ApiBearerAuth()
@Controller('technician-pay')
export class TechnicianPayController {
  constructor(
    private readonly pay: TechnicianPayService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get()
  async overview(@CurrentUser() user: AuthUser) {
    return this.pay.overview(await this.technicians.idFor(user));
  }

  /** Lo que ve el técnico: sus pagos por empresa. */
  @Get('mine')
  async mine(@CurrentUser() user: AuthUser) {
    return this.pay.mine(await this.technicians.idFor(user));
  }

  @Put('rate')
  async setRate(@CurrentUser() user: AuthUser, @Body() dto: PayRateDto) {
    return this.pay.setRate(await this.technicians.idFor(user), dto);
  }

  @Get('technicians/:id')
  async technician(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.pay.technician(await this.technicians.idFor(user), id);
  }

  @Put('technicians/:id/rate')
  async setTechnicianRate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PayRateDto) {
    return this.pay.setTechnicianRate(await this.technicians.idFor(user), id, dto);
  }

  @Put('orders/:workOrderId')
  async setAmount(@CurrentUser() user: AuthUser, @Param('workOrderId', ParseUUIDPipe) workOrderId: string, @Body() dto: PayAmountDto) {
    return this.pay.setAmount(await this.technicians.idFor(user), workOrderId, dto.amount);
  }

  @Post('settlements')
  async settle(@CurrentUser() user: AuthUser, @Body() dto: CreateSettlementDto) {
    return this.pay.settle(await this.technicians.idFor(user), dto);
  }

  @Get('settlements/:id')
  async settlement(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.pay.settlement(await this.technicians.idFor(user), id);
  }

  @Put('settlements/:id/paid')
  async paid(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SettlementPaidDto) {
    return this.pay.markPaid(await this.technicians.idFor(user), id, dto);
  }

  @Post('settlements/:id/void')
  async void(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.pay.void(await this.technicians.idFor(user), id);
  }
}
