import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { InternalKeyGuard } from '../common/internal-key.guard';
import { ShotraBridgeService } from './shotra-bridge.service';
import { ShotraContractDto } from './shotra-contract.dto';

/**
 * Rutas entre backends (no para la app): con la clave INTERNAL_API_KEY en la
 * cabecera x-internal-key, no con JWT. La clave se revisa antes que el cuerpo.
 */
@ApiExcludeController()
@Public()
@UseGuards(InternalKeyGuard)
@Controller('internal')
export class InternalController {
  constructor(private readonly bridge: ShotraBridgeService) {}

  /** Tipos de equipo de Magenta: Shotra los ofrece al publicar un mantenimiento. */
  @Get('equipment-types')
  equipmentTypes() {
    return this.bridge.equipmentTypes();
  }

  /** Shotra avisa un contrato firmado: se crea la OT del ofertante (una por contrato). */
  @Post('shotra/contracts')
  receiveContract(@Body() dto: ShotraContractDto) {
    return this.bridge.receiveContract(dto);
  }
}
