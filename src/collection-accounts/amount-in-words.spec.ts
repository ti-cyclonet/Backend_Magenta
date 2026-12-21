import { amountInWords } from './amount-in-words';

it.each([
  [1, 'Un peso M/CTE'],
  [100, 'Cien pesos M/CTE'],
  [1000, 'Mil pesos M/CTE'],
  [21000, 'Veintiún mil pesos M/CTE'],
  [31001, 'Treinta y un mil un pesos M/CTE'],
  [180000, 'Ciento ochenta mil pesos M/CTE'],
  [101500, 'Ciento un mil quinientos pesos M/CTE'],
  [1000000, 'Un millón de pesos M/CTE'],
  [1250000, 'Un millón doscientos cincuenta mil pesos M/CTE'],
  [21000000, 'Veintiún millones de pesos M/CTE'],
  [1000000000, 'Mil millones de pesos M/CTE'],
  [45999.6, 'Cuarenta y seis mil pesos M/CTE'],
])('%d → %s', (n, words) => expect(amountInWords(n)).toBe(words));
