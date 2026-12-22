import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInvitationDto } from './team.dto';

const DAY_MS = 24 * 60 * 60 * 1000;
export const INVITATION_DAYS = 7;
/** Invitaciones sin usar a la vez: suficiente para un equipo, sin repartir enlaces sin control. */
export const MAX_OPEN_INVITATIONS = 20;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

const openInvitation = (now = new Date()): Prisma.TeamInvitationWhereInput => ({ usedAt: null, revokedAt: null, expiresAt: { gt: now } });

/**
 * Equipo de trabajo. Una empresa es una cuenta de Magenta con `teamName`: sus
 * técnicos entran por invitación, con su propia cuenta, y solo ven las órdenes
 * que ella les asigna. Ver docs/EMPRESAS.md.
 */
@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  /** Lo que ve cada uno: la empresa, su equipo; el técnico, a qué empresa pertenece. */
  async get(technicianId: string) {
    const [me, membership] = await Promise.all([
      this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId }, select: { teamName: true } }),
      this.prisma.teamMember.findUnique({
        where: { activeTechnicianId: technicianId },
        select: { joinedAt: true, company: { select: { teamName: true, phone: true } } },
      }),
    ]);
    const company = membership ? { name: membership.company.teamName, phone: membership.company.phone, joinedAt: membership.joinedAt } : null;
    if (!me.teamName) return { name: null, members: [], invitations: [], company };

    const [members, invitations, open] = await Promise.all([
      this.prisma.teamMember.findMany({
        where: { companyId: technicianId, status: 'ACTIVE' },
        orderBy: { joinedAt: 'asc' },
        select: { joinedAt: true, technician: { select: { id: true, displayName: true, email: true, phone: true } } },
      }),
      this.prisma.teamInvitation.findMany({
        where: { companyId: technicianId, ...openInvitation() },
        orderBy: { createdAt: 'desc' },
        select: { id: true, token: true, note: true, expiresAt: true },
      }),
      this.prisma.workOrder.groupBy({
        by: ['assignedTechnicianId'],
        where: { technicianId, assignedTechnicianId: { not: null }, status: { in: ['SCHEDULED', 'IN_PROGRESS', 'ON_HOLD'] } },
        _count: { _all: true },
      }),
    ]);
    const openBy = new Map(open.map((o) => [o.assignedTechnicianId, o._count._all]));
    return {
      name: me.teamName,
      members: members.map((m) => ({ ...m.technician, joinedAt: m.joinedAt, openOrders: openBy.get(m.technician.id) ?? 0 })),
      invitations,
      company,
    };
  }

  /** Activa el equipo de trabajo o le cambia el nombre a la empresa. */
  async save(technicianId: string, name: string) {
    await this.prisma.$transaction(async (tx) => {
      // Primero la fila propia: bloquea un «unirse» simultáneo de esta misma cuenta.
      await tx.technician.update({ where: { id: technicianId }, data: { teamName: name } });
      if (await tx.teamMember.findUnique({ where: { activeTechnicianId: technicianId } })) {
        throw new ConflictException('Usted está en el equipo de una empresa. Retírese de ella antes de crear el suyo.');
      }
    });
    return this.get(technicianId);
  }

  /** Deja de ser empresa: solo sin técnicos. Sus clientes y órdenes no cambian. */
  async close(technicianId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.technician.update({ where: { id: technicianId }, data: { teamName: null } });
      if (await tx.teamMember.count({ where: { companyId: technicianId, status: 'ACTIVE' } })) {
        throw new ConflictException('Retire primero a los técnicos de su equipo');
      }
      await tx.teamInvitation.updateMany({ where: { companyId: technicianId, ...openInvitation() }, data: { revokedAt: new Date() } });
      await tx.maintenancePlan.updateMany({ where: { technicianId }, data: { assignedTechnicianId: null } });
    });
    return this.get(technicianId);
  }

  async invite(technicianId: string, dto: CreateInvitationDto) {
    const existing = await this.prisma.teamInvitation.findUnique({ where: { id: dto.id } });
    if (existing) {
      if (existing.companyId !== technicianId) throw new ConflictException('Ese id ya está en uso');
      return pick(existing);
    }
    const me = await this.prisma.technician.findUniqueOrThrow({ where: { id: technicianId }, select: { teamName: true } });
    if (!me.teamName) throw new ConflictException('Escriba primero el nombre de su empresa');
    if ((await this.prisma.teamInvitation.count({ where: { companyId: technicianId, ...openInvitation() } })) >= MAX_OPEN_INVITATIONS) {
      throw new ConflictException(`Tiene ${MAX_OPEN_INVITATIONS} invitaciones sin usar. Anule alguna para crear otra.`);
    }
    try {
      return pick(await this.prisma.teamInvitation.create({
        data: {
          id: dto.id,
          companyId: technicianId,
          token: randomBytes(32).toString('base64url'),
          note: dto.note || null,
          expiresAt: new Date(Date.now() + INVITATION_DAYS * DAY_MS),
        },
      }));
    } catch (err) {
      // Doble envío del mismo id: vale la que quedó.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const again = await this.prisma.teamInvitation.findUnique({ where: { id: dto.id } });
        if (again?.companyId === technicianId) return pick(again);
      }
      throw err;
    }
  }

  async revokeInvitation(technicianId: string, id: string) {
    const { count } = await this.prisma.teamInvitation.updateMany({
      where: { id, companyId: technicianId, usedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { revoked: count > 0 };
  }

  /** Página del enlace, sin sesión: solo quién invita y hasta cuándo. */
  async preview(token: string) {
    const inv = TOKEN_FORMAT.test(token || '')
      ? await this.prisma.teamInvitation.findUnique({ where: { token }, include: { company: { select: { teamName: true } } } })
      : null;
    this.assertUsable(inv);
    return { companyName: inv!.company.teamName!, expiresAt: inv!.expiresAt };
  }

  private assertUsable(inv: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date; company: { teamName: string | null } } | null) {
    if (!inv || inv.revokedAt || !inv.company.teamName) throw new NotFoundException('Esta invitación no existe o la empresa la anuló');
    if (inv.usedAt) throw new GoneException('Esta invitación ya se usó. Pídale otra a la empresa.');
    if (inv.expiresAt.getTime() <= Date.now()) throw new GoneException('Esta invitación venció. Pídale otra a la empresa.');
  }

  /** El técnico acepta con su propia cuenta. Aceptar dos veces la misma no falla. */
  async join(technicianId: string, token: string) {
    await this.prisma.$transaction(async (tx) => {
      const inv = await tx.teamInvitation.findUnique({ where: { token }, include: { company: { select: { id: true, teamName: true } } } });
      const current = await tx.teamMember.findUnique({ where: { activeTechnicianId: technicianId } });
      if (inv?.usedById === technicianId && current?.companyId === inv.companyId) return;
      this.assertUsable(inv);
      const companyId = inv!.companyId;
      if (companyId === technicianId) throw new ConflictException('Esta invitación es de su propia empresa: envíesela a su técnico');

      // Las dos cuentas se bloquean en el mismo orden siempre (por id): la
      // empresa no se cierra y el técnico no crea la suya mientras entra.
      const locked = await tx.$queryRaw<{ id: string; teamName: string | null }[]>`
        SELECT id, "teamName" FROM technicians WHERE id IN (${companyId}, ${technicianId}) ORDER BY id FOR UPDATE`;
      if (locked.find((t) => t.id === technicianId)?.teamName) {
        throw new ConflictException('Su cuenta tiene su propio equipo de trabajo. Ciérrelo antes de entrar a otra empresa.');
      }
      if (!locked.find((t) => t.id === companyId)?.teamName) throw new NotFoundException('Esta invitación no existe o la empresa la anuló');
      const active = await tx.teamMember.findUnique({ where: { activeTechnicianId: technicianId } });
      if (active) {
        throw new ConflictException(active.companyId === companyId
          ? 'Usted ya está en el equipo de esta empresa'
          : 'Usted ya está en el equipo de otra empresa. Retírese de ella para aceptar esta.');
      }
      const { count } = await tx.teamInvitation.updateMany({
        where: { id: inv!.id, ...openInvitation() },
        data: { usedAt: new Date(), usedById: technicianId },
      });
      if (!count) throw new GoneException('Esta invitación ya se usó. Pídale otra a la empresa.');
      await tx.teamMember.upsert({
        where: { companyId_technicianId: { companyId, technicianId } },
        create: { companyId, technicianId, activeTechnicianId: technicianId },
        update: { status: 'ACTIVE', activeTechnicianId: technicianId, joinedAt: new Date(), removedAt: null },
      });
    });
    return this.get(technicianId);
  }

  /** La empresa retira a un técnico. */
  async remove(companyId: string, technicianId: string) {
    await this.endMembership(companyId, technicianId, 'Tiene una orden en curso o en pausa. Reasígnela o termínela antes de retirarlo.');
    return this.get(companyId);
  }

  /** El técnico se retira de la empresa. */
  async leave(technicianId: string) {
    const current = await this.prisma.teamMember.findUnique({ where: { activeTechnicianId: technicianId } });
    if (current) {
      await this.endMembership(current.companyId, technicianId,
        'Tiene una orden de la empresa en curso o en pausa. Termínela o pida que la reasignen antes de retirarse.');
    }
    return this.get(technicianId);
  }

  private async endMembership(companyId: string, technicianId: string, busyMessage: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.teamMember.updateMany({
        where: { companyId, activeTechnicianId: technicianId },
        data: { status: 'REMOVED', activeTechnicianId: null, removedAt: new Date() },
      });
      if (!count) return; // ya estaba fuera
      const mine = { technicianId: companyId, assignedTechnicianId: technicianId };
      if (await tx.workOrder.count({ where: { ...mine, status: { in: ['IN_PROGRESS', 'ON_HOLD'] } } })) throw new ConflictException(busyMessage);
      // Las programadas quedan sin asignar; las terminadas conservan su nombre.
      await tx.workOrder.updateMany({ where: { ...mine, status: 'SCHEDULED' }, data: { assignedTechnicianId: null } });
      // Y sus mantenimientos recurrentes, sin técnico fijo.
      await tx.maintenancePlan.updateMany({ where: mine, data: { assignedTechnicianId: null } });
    });
  }
}

const pick = (i: { id: string; token: string; note: string | null; expiresAt: Date }) => ({ id: i.id, token: i.token, note: i.note, expiresAt: i.expiresAt });
