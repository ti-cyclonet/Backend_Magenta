import { Injectable } from '@nestjs/common';
import { Prisma, Technician } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/jwt.strategy';

/**
 * El técnico de Magenta extiende al usuario de Authoriza: se crea la primera
 * vez que entra con un token de Magenta (no hay registro aparte aquí; el
 * registro y la verificación de correo los hace Authoriza).
 */
@Injectable()
export class TechniciansService {
  /** userId de Authoriza → id del técnico (los ids no cambian). */
  private readonly ids = new Map<string, string>();

  constructor(private readonly prisma: PrismaService) {}

  /** Id del técnico del usuario autenticado; lo crea si es su primera vez. */
  async idFor(user: AuthUser): Promise<string> {
    const cached = this.ids.get(user.userId);
    if (cached) return cached;
    const technician = await this.ensure(user);
    this.ids.set(user.userId, technician.id);
    return technician.id;
  }

  async ensure(user: AuthUser): Promise<Technician> {
    const found = await this.prisma.technician.findUnique({ where: { authorizaUserId: user.userId } });
    if (found) return found;
    const email = (user.email || `${user.userId}@sin-correo.magenta`).toLowerCase();
    try {
      return await this.prisma.technician.create({
        data: { authorizaUserId: user.userId, email, displayName: email.split('@')[0] },
      });
    } catch (err) {
      // Dos peticiones a la vez en el primer ingreso: la otra ya lo creó.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return this.prisma.technician.findUniqueOrThrow({ where: { authorizaUserId: user.userId } });
      }
      throw err;
    }
  }

  update(id: string, data: { displayName?: string; phone?: string | null; city?: string | null }) {
    return this.prisma.technician.update({ where: { id }, data });
  }
}
