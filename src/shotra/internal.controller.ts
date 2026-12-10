import { Body, Controller, Headers, Post, UnauthorizedException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { validInternalKey } from '../common/internal-key';
import { ShotraBridgeService } from './shotra-bridge.service';
import { ShotraContractDto } from './shotra-contract.dto';

/**
 * Rutas entre backends (no para la app): con la clave INTERNAL_API_KEY en la
 * cabecera x-internal-key, no con JWT.
 */
@ApiExcludeController()
@Public()
@Controller('internal')
export class InternalController {
  constructor(private readonly bridge: ShotraBridgeService) {}

  /** Shotra avisa un contrato firmado: se crea la OT del ofertante (una por contrato). */
  @Post('shotra/contracts')
  receiveContract(@Headers('x-internal-key') key: string | undefined, @Body() dto: ShotraContractDto) {
    if (!validInternalKey(key)) throw new UnauthorizedException();
    return this.bridge.receiveContract(dto);
  }
}
