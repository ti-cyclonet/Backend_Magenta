import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthUser } from '../auth/jwt.strategy';
import { TechniciansService } from '../technicians/technicians.service';
import { CreatePartOrderDto, PartQuoteDto, SearchPartsQuery } from './parts.dto';
import { PartsService } from './parts.service';

@ApiTags('parts')
@ApiBearerAuth()
@Controller()
export class PartsController {
  constructor(private readonly parts: PartsService, private readonly technicians: TechniciansService) {}

  @Get('parts/availability')
  async availability(@CurrentUser() user: AuthUser) {
    return this.parts.availability(await this.technicians.idFor(user));
  }

  @Get('parts')
  async search(@CurrentUser() user: AuthUser, @Query() query: SearchPartsQuery) {
    return this.parts.search(await this.technicians.idFor(user), query);
  }

  @Post('parts/quote')
  @HttpCode(200)
  quote(@Body() dto: PartQuoteDto) {
    return this.parts.quote(dto);
  }

  @Get('work-orders/:id/part-orders')
  async list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.parts.list(await this.technicians.idFor(user), id);
  }

  @Post('work-orders/:id/part-orders')
  async create(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreatePartOrderDto, @Req() req: Request) {
    // Detrás de nginx la dirección real viene en X-Forwarded-For (la guarda el almacén con la aceptación).
    const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    return this.parts.create(await this.technicians.idFor(user), id, dto, { ip: forwarded || req.ip, userAgent: req.headers['user-agent'] });
  }

  @Post('work-orders/:id/part-orders/:partOrderId/received')
  @HttpCode(200)
  async receive(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('partOrderId', ParseUUIDPipe) partOrderId: string,
  ) {
    return this.parts.receive(await this.technicians.idFor(user), id, partOrderId);
  }
}
