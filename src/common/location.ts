/** Punto en el mapa: las dos coordenadas, o ninguna. */
export interface Point {
  latitude: number | null;
  longitude: number | null;
}

type Input = { address?: string | null; latitude?: number | null; longitude?: number | null };

export const NO_POINT: Point = { latitude: null, longitude: null };

export const pointOf = (p: Input): Point =>
  p.latitude != null && p.longitude != null ? { latitude: p.latitude, longitude: p.longitude } : NO_POINT;

const clean = (s?: string | null) => (s ?? '').trim().toLowerCase();
export const sameAddress = (a?: string | null, b?: string | null): boolean => clean(a) === clean(b);

/**
 * Punto que se guarda al editar: el que se envía; si no se envía y cambió la
 * dirección, ninguno (el anterior era de la otra dirección). undefined = no cambia.
 */
export function editedPoint(dto: Input, currentAddress: string | null): Point | undefined {
  if (dto.latitude !== undefined || dto.longitude !== undefined) return pointOf(dto);
  if (dto.address !== undefined && !sameAddress(dto.address, currentAddress)) return NO_POINT;
  return undefined;
}
