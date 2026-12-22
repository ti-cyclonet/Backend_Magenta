import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Tipos de equipo globales (technicianId null). El técnico puede crear los suyos.
const equipmentTypes = [
  {
    key: 'aire-acondicionado',
    name: 'Aire acondicionado',
    icon: 'snow',
    fields: [
      { key: 'capacidadBtu', label: 'Capacidad', type: 'number', unit: 'BTU' },
      { key: 'tipo', label: 'Tipo', type: 'select', options: ['Mini split', 'Central', 'Ventana', 'Cassette', 'Piso techo'] },
      { key: 'refrigerante', label: 'Refrigerante', type: 'select', options: ['R-410A', 'R-22', 'R-32', 'Otro'] },
    ],
    checklist: [
      { key: 'limpiezaFiltros', label: 'Limpieza de filtros', type: 'check', required: true },
      { key: 'limpiezaSerpentines', label: 'Limpieza de serpentines', type: 'check' },
      { key: 'presionRefrigerante', label: 'Presión del refrigerante', type: 'number' },
      { key: 'drenaje', label: 'Revisión del drenaje', type: 'check' },
      { key: 'fotoFinal', label: 'Foto del equipo funcionando', type: 'photo', required: true },
    ],
  },
  {
    key: 'ascensor',
    name: 'Ascensor',
    icon: 'building-up',
    fields: [
      { key: 'paradas', label: 'Número de paradas', type: 'number' },
      { key: 'capacidadKg', label: 'Capacidad', type: 'number', unit: 'kg' },
    ],
    checklist: [
      { key: 'frenos', label: 'Prueba de frenos', type: 'check', required: true },
      { key: 'puertas', label: 'Revisión de puertas y sensores', type: 'check', required: true },
      { key: 'lubricacion', label: 'Lubricación de guías', type: 'check' },
    ],
  },
  {
    key: 'puerta-electrica',
    name: 'Puerta eléctrica',
    icon: 'door-closed',
    fields: [{ key: 'tipo', label: 'Tipo', type: 'select', options: ['Corrediza', 'Batiente', 'Enrollable', 'Levadiza'] }],
    checklist: [
      { key: 'motor', label: 'Revisión del motor', type: 'check' },
      { key: 'sensores', label: 'Prueba de sensores de seguridad', type: 'check', required: true },
      { key: 'controles', label: 'Prueba de controles', type: 'check' },
    ],
  },
  {
    key: 'bomba-agua',
    name: 'Bomba de agua',
    icon: 'droplet',
    fields: [{ key: 'potenciaHp', label: 'Potencia', type: 'number', unit: 'HP' }],
    checklist: [
      { key: 'presion', label: 'Presión de salida', type: 'number' },
      { key: 'fugas', label: 'Revisión de fugas', type: 'check', required: true },
      { key: 'consumo', label: 'Consumo eléctrico', type: 'number', unit: 'A' },
    ],
  },
  {
    key: 'compresor-aire',
    name: 'Bomba / compresor de aire',
    icon: 'wind',
    fields: [{ key: 'potenciaHp', label: 'Potencia', type: 'number', unit: 'HP' }],
    checklist: [
      { key: 'purga', label: 'Purga del tanque', type: 'check' },
      { key: 'aceite', label: 'Nivel de aceite', type: 'check' },
      { key: 'valvulaSeguridad', label: 'Prueba de válvula de seguridad', type: 'check', required: true },
    ],
  },
  {
    key: 'cctv',
    name: 'CCTV',
    icon: 'camera-video',
    fields: [{ key: 'camaras', label: 'Número de cámaras', type: 'number' }],
    checklist: [
      { key: 'grabacion', label: 'Verificación de grabación', type: 'check', required: true },
      { key: 'limpiezaLentes', label: 'Limpieza de lentes', type: 'check' },
    ],
  },
  {
    key: 'computador',
    name: 'Computador',
    icon: 'pc-display',
    fields: [{ key: 'sistemaOperativo', label: 'Sistema operativo', type: 'text' }],
    checklist: [
      { key: 'limpieza', label: 'Limpieza interna', type: 'check' },
      { key: 'actualizaciones', label: 'Actualizaciones', type: 'check' },
      { key: 'respaldo', label: 'Respaldo verificado', type: 'check' },
    ],
  },
  {
    key: 'vehiculo',
    name: 'Vehículo',
    icon: 'truck',
    fields: [
      { key: 'placa', label: 'Placa', type: 'text' },
      { key: 'kilometraje', label: 'Kilometraje', type: 'number', unit: 'km' },
    ],
    checklist: [
      { key: 'aceite', label: 'Cambio de aceite', type: 'check' },
      { key: 'frenos', label: 'Revisión de frenos', type: 'check', required: true },
      { key: 'llantas', label: 'Revisión de llantas', type: 'check' },
    ],
  },
  { key: 'otro', name: 'Otro', icon: 'tools', fields: [], checklist: [] },
];

async function main() {
  for (const t of equipmentTypes) {
    // findFirst + create: el unique (technicianId, key) no sirve para upsert con technicianId null.
    const existing = await prisma.equipmentType.findFirst({ where: { technicianId: null, key: t.key } });
    if (existing) {
      await prisma.equipmentType.update({ where: { id: existing.id }, data: t });
    } else {
      await prisma.equipmentType.create({ data: t });
    }
  }

  // Comisión de Magenta (valores propuestos, ver docs/PROPUESTA.md).
  const rule = await prisma.commissionRule.findFirst({ where: { planKey: 'BASE' } });
  if (!rule) {
    await prisma.commissionRule.create({
      data: { planKey: 'BASE', ratePercent: 2, minFee: 0, maxFee: 10000, monthlyCap: 50000 },
    });
  }

  console.log(`Seed listo: ${equipmentTypes.length} tipos de equipo y regla de comisión BASE.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
