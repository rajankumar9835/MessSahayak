export const formatINR = (paise: number) =>
  '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const rupeesToPaise = (r: string | number) => Math.round(Number(r) * 100)
