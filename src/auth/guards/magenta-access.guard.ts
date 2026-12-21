import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Roles que Authoriza emite para la aplicación Magenta.
 * PENDIENTE: crear la aplicación "Magenta" y estos roles en Authoriza.
 * - tecnicoMagenta: técnico independiente (público del MVP).
 * - adminMagenta: reservado. Las empresas usan tecnicoMagenta: el equipo de
 *   trabajo se maneja en Magenta (docs/EMPRESAS.md).
 */
export const MAGENTA_ROLES = ['tecnicoMagenta', 'adminMagenta'];

/** Un token de otra app del ecosistema (p. ej. Shotra) no habilita el acceso a Magenta. */
@Injectable()
export class MagentaAccessGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const user = context.switchToHttp().getRequest().user;
    if (!user?.userId) return false;

    if (!user.rol || !MAGENTA_ROLES.includes(user.rol)) {
      throw new ForbiddenException('Este token no da acceso a Magenta. Inicie sesión en Magenta.');
    }
    return true;
  }
}
