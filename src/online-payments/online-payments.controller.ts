import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Equals } from 'class-validator';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { OnlineChargesService } from './online-charges.service';
import { PaymentAccountsService } from './payment-accounts.service';

export class ConnectDto {
  @Equals(true, { message: 'Acepte las tarifas para conectar su cuenta' })
  accept!: boolean;
}

/** Cobro en línea con Mercado Pago. Solo el dueño de la orden (técnico independiente o empresa). */
@ApiTags('online-payments')
@ApiBearerAuth()
@Controller()
export class OnlinePaymentsController {
  constructor(
    private readonly accounts: PaymentAccountsService,
    private readonly charges: OnlineChargesService,
    private readonly technicians: TechniciansService,
  ) {}

  @Get('online-payments')
  async status(@CurrentUser() user: AuthUser) {
    return this.accounts.status(await this.technicians.idFor(user));
  }

  @Post('online-payments/connect')
  @HttpCode(200)
  async connect(@CurrentUser() user: AuthUser, @Body() _dto: ConnectDto) {
    return this.accounts.connect(await this.technicians.idFor(user));
  }

  @Delete('online-payments/connection')
  async disconnect(@CurrentUser() user: AuthUser) {
    return this.accounts.disconnect(await this.technicians.idFor(user));
  }

  /** Un cobro inexistente responde { charge: null }: un cuerpo vacío no es JSON. */
  @Get('work-orders/:id/online-charge')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { charge: await this.charges.get(await this.technicians.idFor(user), id) };
  }

  @Post('work-orders/:id/online-charge')
  @HttpCode(200)
  async create(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { charge: await this.charges.create(await this.technicians.idFor(user), id) };
  }

  @Delete('work-orders/:id/online-charge')
  async cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return { charge: await this.charges.cancel(await this.technicians.idFor(user), id) };
  }
}

/** Lo que llama Mercado Pago: la vuelta de OAuth (state firmado) y los avisos (x-signature). */
@ApiTags('public')
@Public()
@Controller('online-payments')
export class MercadoPagoCallbacksController {
  constructor(
    private readonly accounts: PaymentAccountsService,
    private readonly charges: OnlineChargesService,
  ) {}

  @Get('callback')
  async callback(@Query('code') code: string | undefined, @Query('state') state: string | undefined, @Res() res: Response) {
    res.redirect(302, await this.accounts.callback({ code, state }));
  }

  @Post('webhook')
  @HttpCode(200)
  webhook(
    @Query() query: Record<string, unknown>,
    @Body() body: any,
    @Headers('x-signature') signature?: string,
    @Headers('x-request-id') requestId?: string,
  ) {
    return this.charges.webhook({ chargeId: query.c ? String(query.c) : undefined, signature, requestId, query, body });
  }
}
