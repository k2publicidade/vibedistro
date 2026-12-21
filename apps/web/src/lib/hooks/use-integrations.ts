'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../api-client';
import type { PaginatedResponse } from '../types';
import type { Delivery } from './use-releases';
import { getToken, buildQuery } from './utils';

export interface Readiness {
  dpid: boolean;
  isrcPrefix: boolean;
  sharedStorage: boolean;
  live: boolean;
  /** Stores we deliver to directly */
  stores: { id: string; name: string }[];
}

export interface DeliveryRow extends Delivery {
  release: { id: string; title: string; upc: string | null; status: string; coverAssetId: string | null; artist: { stageName: string } } | null;
}

export function useReadiness() {
  return useQuery({
    queryKey: ['integrations', 'readiness'],
    queryFn: () => apiClient.get<Readiness>('/integrations/readiness', getToken()),
    staleTime: 5 * 60_000,
  });
}

export function useDeliveries(page: number) {
  return useQuery({
    queryKey: ['integrations', 'deliveries', page],
    queryFn: () => apiClient.get<PaginatedResponse<DeliveryRow>>(`/integrations/deliveries${buildQuery({ page, perPage: 20 })}`, getToken()),
  });
}
