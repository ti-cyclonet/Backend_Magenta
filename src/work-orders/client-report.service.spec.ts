import { ConflictException, GoneException, NotFoundException } from '@nestjs/common';
import { ClientReportService, REPORT_LINK_DAYS, newReportToken } from './client-report.service';

const TECH = 'tech-1';
const WO = 'wo-1';
const TOKEN = newReportToken();
const DAY = 24 * 60 * 60 * 1000;

function order(over: Record<string, unknown> = {}) {
  return {
    id: WO,
    technicianId: TECH,
    code: 'MGT-001-00001',
    title: 'Mantenimiento preventivo',
    description: 'Nota interna del técnico',
    kind: 'PREVENTIVE',
    source: 'DIRECT',
    status: 'COMPLETED',
    startedAt: new Date(),
    completedAt: new Date(),
    address: 'Cra 45 # 26-85',
    chargedAmount: 180000,
    checklist: { filtros: true, presion: 118, nota: '' },
    findings: 'Filtros sucios',
    recommendations: null,
    signedByName: 'Marta Gómez',
    signatureUrl: 'https://res.cloudinary.com/x/firma.png',
    reportToken: TOKEN,
    reportTokenExpiresAt: new Date(Date.now() + 10 * DAY),
    clientRating: null,
    clientRatingComment: null,
    clientRatedAt: null,
    technician: { displayName: 'Carlos Rodríguez', phone: '3104567890' },
    client: { name: 'Restaurante La Fogata' },
    equipment: {
      name: 'Aire del comedor', brand: 'LG', model: 'Dual Inverter', serial: null, location: 'Comedor', status: 'OPERATIVE', nextMaintenanceAt: null,
      type: {
        name: 'Aire acondicionado', icon: 'snow',
        checklist: [
          { key: 'filtros', label: 'Limpieza de filtros', type: 'check' },
          { key: 'presion', label: 'Presión', type: 'number', unit: 'psi' },
          { key: 'nota', label: 'Nota', type: 'text' },
          { key: 'foto', label: 'Foto final', type: 'photo' },
        ],
      },
    },
    evidence: [
      { id: 'e1', stage: 'BEFORE', url: 'u1', caption: null, takenAt: null, checklistKey: null },
      { id: 'e2', stage: 'AFTER', url: 'u2', caption: null, takenAt: null, checklistKey: 'foto' },
    ],
    ...over,
  };
}

function setup(wo: any = order()) {
  const prisma: any = {
    workOrder: {
      findFirst: jest.fn(async () => wo),
      findUnique: jest.fn(async () => wo),
      update: jest.fn(async (args) => ({ ...wo, ...args.data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  return { service: new ClientReportService(prisma), prisma };
}

describe('ClientReportService.issue', () => {
  it('devuelve el enlace vigente sin cambiarlo', async () => {
    const { service, prisma } = setup();
    await expect(service.issue(TECH, WO)).resolves.toMatchObject({ token: TOKEN });
    expect(prisma.workOrder.update).not.toHaveBeenCalled();
  });

  it(`si no tiene o venció, crea uno nuevo por ${REPORT_LINK_DAYS} días`, async () => {
    const { service, prisma } = setup(order({ reportToken: null, reportTokenExpiresAt: null }));
    const res = await service.issue(TECH, WO);
    expect(res.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const days = (res.expiresAt.getTime() - Date.now()) / DAY;
    expect(Math.round(days)).toBe(REPORT_LINK_DAYS);
    expect(prisma.workOrder.update).toHaveBeenCalled();

    const expired = setup(order({ reportTokenExpiresAt: new Date(Date.now() - 1000) }));
    expect((await expired.service.issue(TECH, WO)).token).not.toBe(TOKEN);
  });

  it('solo para órdenes terminadas', async () => {
    const { service } = setup(order({ status: 'IN_PROGRESS' }));
    await expect(service.issue(TECH, WO)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('ClientReportService.view', () => {
  it('no lleva el valor cobrado, los costos ni la nota interna', async () => {
    const { service } = setup();
    const report = await service.view(TOKEN);
    const json = JSON.stringify(report);
    expect(json).not.toContain('180000');
    expect(report).not.toHaveProperty('chargedAmount');
    expect(report).not.toHaveProperty('description');
    expect(json).not.toContain('Nota interna');
  });

  it('arma el checklist con sus etiquetas y separa las fotos de ítem', async () => {
    const { service } = setup();
    const report = await service.view(TOKEN);
    expect(report.checklist).toEqual([
      { key: 'filtros', label: 'Limpieza de filtros', type: 'check', unit: null, value: true },
      { key: 'presion', label: 'Presión', type: 'number', unit: 'psi', value: 118 },
    ]);
    expect(report.checklistPhotos).toEqual([{ key: 'foto', label: 'Foto final', photos: [expect.objectContaining({ id: 'e2' })] }]);
    expect(report.photos.map((p) => p.id)).toEqual(['e1']);
    expect(report.canRate).toBe(true);
  });

  it('un token con otro formato o desactivado no existe', async () => {
    await expect(setup().service.view('abc')).rejects.toBeInstanceOf(NotFoundException);
    await expect(setup(null).service.view(TOKEN)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('un enlace vencido avisa que venció', async () => {
    const { service } = setup(order({ reportTokenExpiresAt: new Date(Date.now() - 1000) }));
    await expect(service.view(TOKEN)).rejects.toBeInstanceOf(GoneException);
  });
});

describe('ClientReportService.rate', () => {
  it('guarda la calificación una sola vez', async () => {
    const { service, prisma } = setup();
    await service.rate(TOKEN, { score: 5, comment: '  Muy puntual ' });
    expect(prisma.workOrder.updateMany).toHaveBeenCalledWith({
      where: { id: WO, clientRating: null },
      data: expect.objectContaining({ clientRating: 5, clientRatingComment: 'Muy puntual' }),
    });

    prisma.workOrder.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.rate(TOKEN, { score: 4 })).rejects.toBeInstanceOf(ConflictException);
  });

  it('los trabajos de Shotra se califican en Shotra', async () => {
    const { service } = setup(order({ source: 'SHOTRA' }));
    await expect(service.rate(TOKEN, { score: 5 })).rejects.toThrow('Shotra');
    expect((await service.view(TOKEN)).canRate).toBe(false);
  });
});
