/**
 * Plantillas de los tipos de equipo: campos de la hoja de vida y checklist de
 * la OT. Un solo motor para cualquier insumo (aire, ascensor, bomba...).
 * Funciones puras: las usan los servicios y las cubren los tests.
 */

export const FIELD_TYPES = ['text', 'number', 'select', 'date'] as const;
export const CHECKLIST_TYPES = ['check', 'number', 'text', 'photo'] as const;

export interface FieldDef {
  key: string;
  label: string;
  type: (typeof FIELD_TYPES)[number];
  options?: string[];
  unit?: string;
}

export interface ChecklistItemDef {
  key: string;
  label: string;
  type: (typeof CHECKLIST_TYPES)[number];
  required?: boolean;
  unit?: string;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function isBlank(value: unknown) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

/**
 * Errores de los atributos de un equipo frente a los campos de su tipo:
 * claves que el tipo no define, números que no lo son, opciones que no están
 * en la lista y fechas que no se pueden leer. Los campos vacíos se permiten.
 */
export function attributeErrors(fieldDefs: unknown, attributes: Record<string, unknown>): string[] {
  const defs = new Map(asArray<FieldDef>(fieldDefs).map((d) => [d.key, d]));
  const errors: string[] = [];
  for (const [key, value] of Object.entries(attributes ?? {})) {
    const def = defs.get(key);
    if (!def) {
      errors.push(`"${key}" no es un campo de este tipo de equipo`);
      continue;
    }
    if (isBlank(value)) continue;
    if (def.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      errors.push(`${def.label} debe ser un número`);
    } else if (def.type === 'select' && !(def.options ?? []).includes(value as string)) {
      errors.push(`${def.label} debe ser una de: ${(def.options ?? []).join(', ')}`);
    } else if (def.type === 'date' && (typeof value !== 'string' || Number.isNaN(Date.parse(value)))) {
      errors.push(`${def.label} debe ser una fecha`);
    } else if (def.type === 'text' && typeof value !== 'string') {
      errors.push(`${def.label} debe ser texto`);
    }
  }
  return errors;
}

/**
 * Ítems obligatorios del checklist sin responder. Un ítem "check" obligatorio
 * debe quedar marcado (true); uno "photo", tener al menos una evidencia ligada
 * a su clave (`photoKeys`).
 */
export function missingRequiredItems(
  checklistDefs: unknown,
  answers: Record<string, unknown>,
  photoKeys: Iterable<string> = [],
): string[] {
  const photos = new Set(photoKeys);
  return asArray<ChecklistItemDef>(checklistDefs)
    .filter((item) => item.required)
    .filter((item) => {
      if (item.type === 'photo') return !photos.has(item.key);
      const value = answers?.[item.key];
      return item.type === 'check' ? value !== true : isBlank(value);
    })
    .map((item) => item.label);
}

/** Ítem "photo" del checklist con esa clave, o null. */
export function photoItem(checklistDefs: unknown, key: string): ChecklistItemDef | null {
  return asArray<ChecklistItemDef>(checklistDefs).find((i) => i.key === key && i.type === 'photo') ?? null;
}

/** 'Aire acondicionado' → 'aire-acondicionado'. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
