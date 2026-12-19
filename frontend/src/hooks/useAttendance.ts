import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { listDaily } from '../api/attendance.api'
import type { DailyParams } from '../api/types'
export const useDailyRows = (p: Omit<DailyParams, 'page' | 'limit'>) =>
  useInfiniteQuery({
    queryKey: ['daily', p], initialPageParam: 1, placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) => listDaily({ ...p, page: pageParam, limit: 50 }),
    getNextPageParam: l => (l.meta && l.meta.page < l.meta.totalPages ? l.meta.page + 1 : undefined),
  })
export const useDayTotals = (date: string) =>
  useQuery({ queryKey: ['totals', date], queryFn: () => listDaily({ date, limit: 1 }).then(r => r.meta?.summary) })
