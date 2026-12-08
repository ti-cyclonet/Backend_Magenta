import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { EvidenceService, MAX_EVIDENCE_PER_ORDER } from './evidence.service';

const TECH = 'tech-1';
const WO = 'wo-1';
const EV = '11111111-1111-4111-8111-111111111111';

const jpeg = (size = 1000) => ({ buffer: Buffer.alloc(size, 1), mimetype: 'image/jpeg', size });

function setup(opts: { status?: string; existing?: any; count?: number; order?: any | null } = {}) {
  const order =
    opts.order === null
      ? null
      : {
          id: WO,
          technicianId: TECH,
          status: opts.status ?? 'IN_PROGRESS',
          equipment: {
            type: {
              checklist: [
                { key: 'foto-final', label: 'Foto final', type: 'photo', required: true },
                { key: 'filtros', label: 'Filtros', type: 'check' },
              ],
            },
          },
          ...opts.order,
        };
  const created: any[] = [];
  const prisma: any = {
    workOrder: {
      findFirst: jest.fn(async () => order),
      update: jest.fn(async (args) => args),
    },
    workOrderEvidence: {
      findUnique: jest.fn(async () => opts.existing ?? null),
      findFirst: jest.fn(async () => ({ id: EV, workOrderId: WO, publicId: 'magenta/x' })),
      count: jest.fn(async () => opts.count ?? 0),
      create: jest.fn(async (args) => {
        created.push(args.data);
        return args.data;
      }),
      delete: jest.fn(async () => ({})),
    },
  };
  const storage: any = {
    uploadImage: jest.fn(async (_buf: Buffer, publicId: string) => ({
      url: `https://res.cloudinary.com/demo/${publicId}.jpg`, publicId, bytes: 1000,
    })),
    remove: jest.fn(async () => undefined),
  };
  return { service: new EvidenceService(prisma, storage), prisma, storage, created };
}

describe('EvidenceService.add', () => {
  it('sube la foto con un id fijo por técnico, orden y evidencia', async () => {
    const { service, storage, created } = setup();
    const ev = await service.add(TECH, WO, { id: EV, stage: 'BEFORE', caption: ' Antes ' }, jpeg());

    expect(storage.uploadImage).toHaveBeenCalledWith(expect.any(Buffer), `magenta/evidencias/${TECH}/${WO}/${EV}`);
    expect(created[0]).toMatchObject({ id: EV, workOrderId: WO, stage: 'BEFORE', caption: 'Antes', checklistKey: null });
    expect(ev.url).toContain('res.cloudinary.com');
  });

  it('sin etapa, la foto es del después', async () => {
    const { service, created } = setup();
    await service.add(TECH, WO, { id: EV }, jpeg());
    expect(created[0].stage).toBe('AFTER');
  });

  it('un reintento con el mismo id devuelve la foto sin volver a subirla', async () => {
    const existing = { id: EV, workOrderId: WO, url: 'u' };
    const { service, storage } = setup({ existing });
    await expect(service.add(TECH, WO, { id: EV }, jpeg())).resolves.toBe(existing);
    expect(storage.uploadImage).not.toHaveBeenCalled();
  });

  it('el reintento que llega con la orden ya terminada igual devuelve la foto', async () => {
    const existing = { id: EV, workOrderId: WO, url: 'u' };
    const { service } = setup({ existing, status: 'COMPLETED' });
    await expect(service.add(TECH, WO, { id: EV }, jpeg())).resolves.toBe(existing);
  });

  it('un id de otra orden está tomado', async () => {
    const { service } = setup({ existing: { id: EV, workOrderId: 'otra' } });
    await expect(service.add(TECH, WO, { id: EV }, jpeg())).rejects.toBeInstanceOf(ConflictException);
  });

  it('una orden de otro técnico no existe', async () => {
    const { service } = setup({ order: null });
    await expect(service.add(TECH, WO, { id: EV }, jpeg())).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['COMPLETED', 'CANCELLED'])('en una orden %s no se agregan fotos', async (status) => {
    const { service, storage } = setup({ status });
    await expect(service.add(TECH, WO, { id: EV }, jpeg())).rejects.toBeInstanceOf(ConflictException);
    expect(storage.uploadImage).not.toHaveBeenCalled();
  });

  it('liga la foto a un ítem "photo" del checklist', async () => {
    const { service, created } = setup();
    await service.add(TECH, WO, { id: EV, checklistKey: 'foto-final' }, jpeg());
    expect(created[0].checklistKey).toBe('foto-final');
  });

  it('rechaza un ítem que no existe o que no es de foto', async () => {
    const { service } = setup();
    await expect(service.add(TECH, WO, { id: EV, checklistKey: 'filtros' }, jpeg())).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.add(TECH, WO, { id: EV, checklistKey: 'nada' }, jpeg())).rejects.toBeInstanceOf(BadRequestException);
  });

  it('exige una imagen', async () => {
    const { service } = setup();
    await expect(service.add(TECH, WO, { id: EV }, undefined)).rejects.toThrow('La foto no llegó');
    await expect(service.add(TECH, WO, { id: EV }, { ...jpeg(), mimetype: 'application/pdf' })).rejects.toThrow('debe ser una imagen');
  });

  it(`admite hasta ${MAX_EVIDENCE_PER_ORDER} fotos por orden`, async () => {
    const { service } = setup({ count: MAX_EVIDENCE_PER_ORDER });
    await expect(service.add(TECH, WO, { id: EV }, jpeg())).rejects.toThrow(`hasta ${MAX_EVIDENCE_PER_ORDER} fotos`);
  });

  it('rechaza una hora de foto en el futuro', async () => {
    const { service } = setup();
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await expect(service.add(TECH, WO, { id: EV, takenAt: future }, jpeg())).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('EvidenceService.remove', () => {
  it('borra el registro y el archivo', async () => {
    const { service, prisma, storage } = setup();
    await expect(service.remove(TECH, WO, EV)).resolves.toEqual({ deleted: true });
    expect(prisma.workOrderEvidence.delete).toHaveBeenCalledWith({ where: { id: EV } });
    expect(storage.remove).toHaveBeenCalledWith('magenta/x');
  });

  it('en una orden terminada no se borran fotos', async () => {
    const { service, prisma } = setup({ status: 'COMPLETED' });
    await expect(service.remove(TECH, WO, EV)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.workOrderEvidence.delete).not.toHaveBeenCalled();
  });
});

describe('EvidenceService.setSignature', () => {
  const png = (size = 2000) => ({ buffer: Buffer.alloc(size, 1), mimetype: 'image/png', size });

  it('guarda la firma con un id fijo por orden y reemplaza la anterior', async () => {
    const { service, storage, prisma } = setup();
    const res = await service.setSignature(TECH, WO, png());
    expect(storage.uploadImage).toHaveBeenCalledWith(
      expect.any(Buffer), `magenta/firmas/${TECH}/${WO}`, expect.objectContaining({ overwrite: true }),
    );
    expect(prisma.workOrder.update).toHaveBeenCalledWith({ where: { id: WO }, data: { signatureUrl: res.signatureUrl } });
  });

  it('rechaza una firma de más de 0,5 MB', async () => {
    const { service } = setup();
    await expect(service.setSignature(TECH, WO, png(600 * 1024))).rejects.toThrow('más de 0,5 MB');
  });

  it('en una orden terminada no se cambia la firma', async () => {
    const { service } = setup({ status: 'COMPLETED' });
    await expect(service.setSignature(TECH, WO, png())).rejects.toBeInstanceOf(ConflictException);
  });
});
