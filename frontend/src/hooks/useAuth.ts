import { useQuery } from '@tanstack/react-query'
import { me } from '../api/auth.api'
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: me, retry: false, staleTime: 60_000 })
