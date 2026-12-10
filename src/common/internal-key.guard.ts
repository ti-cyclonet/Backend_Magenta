import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { validInternalKey } from './internal-key';

/**
 * Rutas entre backends: exige la clave INTERNAL_API_KEY (cabecera
 * x-internal-key). Los guards corren antes que la validación del cuerpo, así
 * que sin clave la respuesta es siempre 401 y no se revela qué campos espera.
 */
@Injectable()
export class InternalKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const key = context.switchToHttp().getRequest().headers?.['x-internal-key'];
    if (!validInternalKey(Array.isArray(key) ? key[0] : key)) throw new UnauthorizedException();
    return true;
  }
}
