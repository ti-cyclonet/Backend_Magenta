import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEquipmentTypeDto, UpdateEquipmentTypeDto } from './dto/equipment-type.dto';
import { slugify } from './equipment-template';

function uniqueKeys(list: { key: string }[] | undefined, what: string) {
  const keys = (list ?? []).map((i) => i.key);
  const dup = keys.find((k, i) => keys.indexOf(k) !== i);
  if (dup) throw new BadRequestException(`${what}: la clave "${dup}" está repetida`);
}

/** Tipos globales (sembrados por CycloNet) más los propios del técnico. */
@Injectable()
export class EquipmentTypesService {
  constructor(private readonly prisma: PrismaService) {}

  list(technicianId: string) {
    return this.prisma.equipmentType.findMany({
      where: { OR: [{ technicianId: null }, { technicianId }] },
      orderBy: { name: 'asc' },
    });
  }

  /** Tipo visible para el técnico (global o propio) o 404. */
  async visible(technicianId: string, id: string) {
    const type = await this.prisma.equipmentType.findFirst({
      where: { id, OR: [{ technicianId: null }, { technicianId }] },
    });
    if (!type) throw new NotFoundException('Tipo de equipo no encontrado');
    return type;
  }

  async create(technicianId: string, dto: CreateEquipmentTypeDto) {
    uniqueKeys(dto.fields, 'Campos');
    uniqueKeys(dto.checklist, 'Checklist');
    const key = slugify(dto.name);
    if (!key) throw new BadRequestException('El nombre debe tener letras o números');
    try {
      return await this.prisma.equipmentType.create({
        data: {
          technicianId,
          key,
          name: dto.name,
          icon: dto.icon,
          fields: (dto.fields ?? []) as unknown as Prisma.InputJsonValue,
          checklist: (dto.checklist ?? []) as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Ya tiene un tipo de equipo con ese nombre');
      }
      throw err;
    }
  }

  /** Solo los tipos propios se pueden cambiar; los globales son de CycloNet. */
  async update(technicianId: string, id: string, dto: UpdateEquipmentTypeDto) {
    const type = await this.prisma.equipmentType.findFirst({ where: { id, technicianId } });
    if (!type) throw new NotFoundException('Tipo de equipo no encontrado o no es suyo');
    uniqueKeys(dto.fields, 'Campos');
    uniqueKeys(dto.checklist, 'Checklist');
    return this.prisma.equipmentType.update({
      where: { id },
      data: {
        name: dto.name,
        icon: dto.icon,
        fields: dto.fields as unknown as Prisma.InputJsonValue | undefined,
        checklist: dto.checklist as unknown as Prisma.InputJsonValue | undefined,
      },
    });
  }
}
