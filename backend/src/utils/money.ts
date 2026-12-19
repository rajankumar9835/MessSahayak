/** All money is stored as integer paise. Never use floats for balances. */
export const rupeesToPaise = (rupees: number): number => Math.round(rupees * 100);

export function formatINR(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}₹${rupees.toLocaleString('en-IN')}.${frac}`;
}

/** quantity may be fractional (e.g. 0.5 serving); result is rounded to whole paise once. */
export const lineTotal = (quantity: number, unitPricePaise: number): number => Math.round(quantity * unitPricePaise);
