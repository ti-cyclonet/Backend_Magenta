import { Transform } from 'class-transformer';

/**
 * Booleano de query string: "true"/"1" → true, "false"/"0" → false.
 * (La conversión implícita del ValidationPipe convierte "false" en true.)
 */
export const ToBoolean = () =>
  Transform(({ obj, key }) => {
    const raw = obj[key];
    if (raw === true || raw === 'true' || raw === '1') return true;
    if (raw === false || raw === 'false' || raw === '0') return false;
    return raw;
  });
