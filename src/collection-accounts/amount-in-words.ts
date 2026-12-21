const UNITS = [
  '', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco',
  'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve',
];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = [
  '', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos',
];

function below1000(n: number): string {
  if (n === 100) return 'cien';
  const rest = n % 100;
  const tens = rest < 30 ? UNITS[rest] : TENS[Math.floor(rest / 10)] + (rest % 10 ? ` y ${UNITS[rest % 10]}` : '');
  return [HUNDREDS[Math.floor(n / 100)], tens].filter(Boolean).join(' ');
}

/** Delante de "mil", "millones" o "pesos": uno → un, veintiuno → veintiún. */
const shorten = (s: string) => s.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');

function below1M(n: number): string {
  const thousands = Math.floor(n / 1000);
  const head = thousands === 0 ? '' : thousands === 1 ? 'mil' : `${shorten(below1000(thousands))} mil`;
  return [head, below1000(n % 1000)].filter(Boolean).join(' ');
}

/** 180000 → "Ciento ochenta mil pesos M/CTE". Redondea al peso. */
export function amountInWords(amount: number): string {
  const n = Math.round(amount);
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  const head = millions === 0 ? '' : millions === 1 ? 'un millón' : `${shorten(below1M(millions))} millones`;
  const words = n === 0 ? 'cero' : [head, shorten(below1M(rest))].filter(Boolean).join(' ');
  const unit = n === 1 ? 'peso' : millions && !rest ? 'de pesos' : 'pesos';
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${unit} M/CTE`;
}
