'use client';

import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { apiClient } from '../api-client';
import type { Tenant } from '../types';
import { getToken } from './utils';

export const tenantKeys = {
  current: ['tenant', 'current'] as const,
};

export function useCurrentTenant(
  options?: Omit<UseQueryOptions<Tenant>, 'queryKey' | 'queryFn'>,
) {
  return useQuery({
    queryKey: tenantKeys.current,
    queryFn: () => apiClient.get<Tenant>('/tenants/current', getToken()),
    staleTime: 5 * 60 * 1000,
    ...options,
  });
}

export function useUpdateCurrentTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      apiClient.patch<Tenant>(`/tenants/${id}`, { name }, getToken()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: tenantKeys.current });
    },
  });
}
