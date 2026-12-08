import { attributeErrors, missingRequiredItems, slugify } from './equipment-template';

const fields = [
  { key: 'capacidadBtu', label: 'Capacidad', type: 'number' },
  { key: 'tipo', label: 'Tipo', type: 'select', options: ['Mini split', 'Central'] },
  { key: 'instalado', label: 'Instalado', type: 'date' },
  { key: 'notas', label: 'Notas', type: 'text' },
];

describe('attributeErrors', () => {
  it('acepta valores válidos y campos vacíos', () => {
    expect(attributeErrors(fields, { capacidadBtu: 12000, tipo: 'Central', instalado: '2025-03-01', notas: '' })).toEqual([]);
    expect(attributeErrors(fields, { tipo: null })).toEqual([]);
  });

  it('rechaza claves que el tipo no define', () => {
    expect(attributeErrors(fields, { color: 'rojo' })).toEqual(['"color" no es un campo de este tipo de equipo']);
  });

  it('rechaza números, opciones y fechas inválidos', () => {
    const errors = attributeErrors(fields, { capacidadBtu: '12000', tipo: 'Ventana', instalado: 'ayer', notas: 5 });
    expect(errors).toHaveLength(4);
  });

  it('tolera una plantilla mal formada', () => {
    expect(attributeErrors(null, { x: 1 })).toEqual(['"x" no es un campo de este tipo de equipo']);
  });
});

describe('missingRequiredItems', () => {
  const checklist = [
    { key: 'filtros', label: 'Limpieza de filtros', type: 'check', required: true },
    { key: 'presion', label: 'Presión', type: 'number', required: true },
    { key: 'drenaje', label: 'Drenaje', type: 'check' },
    { key: 'foto', label: 'Foto final', type: 'photo', required: true },
  ];

  it('lista los obligatorios sin responder; un check debe quedar marcado', () => {
    expect(missingRequiredItems(checklist, { filtros: false }, ['foto'])).toEqual(['Limpieza de filtros', 'Presión']);
  });

  it('una foto obligatoria exige una evidencia ligada a su clave', () => {
    expect(missingRequiredItems(checklist, { filtros: true, presion: 0 })).toEqual(['Foto final']);
    expect(missingRequiredItems(checklist, { filtros: true, presion: 0, foto: true })).toEqual(['Foto final']);
    expect(missingRequiredItems(checklist, { filtros: true, presion: 0 }, ['otra'])).toEqual(['Foto final']);
    expect(missingRequiredItems(checklist, { filtros: true, presion: 0 }, ['foto'])).toEqual([]);
  });

  it('sin plantilla no exige nada', () => {
    expect(missingRequiredItems(undefined, {})).toEqual([]);
  });
});

describe('slugify', () => {
  it('quita tildes y signos', () => {
    expect(slugify('  Planta Eléctrica / Diésel ')).toBe('planta-electrica-diesel');
  });
});
