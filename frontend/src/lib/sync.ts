import type { QueryClient } from '@tanstack/react-query'
/** After ANY change to attendance, bills, payments, students or settings: re-fetch everything that may show it
 *  (calendar, bill, dashboard, lists, totals). Keeps only the sign-in session. keepList=true leaves the open
 *  attendance list alone so rows do not jump while the owner is marking. */
export const syncAll = (qc: QueryClient, opts: { keepList?: boolean } = {}) =>
  qc.invalidateQueries({ predicate: q => q.queryKey[0] !== 'me' && !(opts.keepList && q.queryKey[0] === 'daily') })
