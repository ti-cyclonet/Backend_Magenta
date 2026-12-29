import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { InternalKeyGuard } from '../common/internal-key.guard';
import { BusyQuery, KotizaAppointmentDto } from './kotiza-appointment.dto';
import { KotizaBridgeService } from './kotiza-bridge.service';

/** Rutas para el backend de Kotiza: con INTERNAL_API_KEY en x-internal-key, no con JWT. */
@ApiExcludeController()
@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal/kotiza')
export class KotizaController {
  constructor(private readonly bridge: KotizaBridgeService) {}

  @Get('accounts/:authorizaUserId')
  account(@Param('authorizaUserId', ParseUUIDPipe) id: string) {
    return this.bridge.account(id);
  }

  @Get('accounts/:authorizaUserId/busy')
  busy(@Param('authorizaUserId', ParseUUIDPipe) id: string, @Query() q: BusyQuery) {
    return this.bridge.busy(id, new Date(q.from), new Date(q.to));
  }

  @Put('appointments/:id')
  sync(@Param('id', ParseUUIDPipe) id: string, @Body() dto: KotizaAppointmentDto) {
    return this.bridge.syncAppointment(id, dto);
  }
}
