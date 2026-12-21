'use client';

import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { apiClient } from '../api-client';
import type {
  Release,
  Track,
  ReleaseStatus,
  ReleaseType,
  PaginatedResponse,
  PaginationParams,
} from '../types';
import { getToken, buildQuery } from './utils';

// ---- Keys ----

export const releaseKeys = {
  all: ['releases'] as const,
  lists: () => [...releaseKeys.all, 'list'] as const,
  list: (params: ReleaseListParams) =>
    [...releaseKeys.lists(), params] as const,
  details: () => [...releaseKeys.all, 'detail'] as const,
  detail: (id: string) => [...releaseKeys.details(), id] as const,
};

// ---- Params ----

export interface ReleaseListParams extends PaginationParams {
  sortBy?: 'createdAt' | 'updatedAt' | 'title' | 'releaseDate';
  sortOrder?: 'asc' | 'desc';
  status?: ReleaseStatus;
  artistId?: string;
  search?: string;
}

export interface ReleaseDetailTrack extends Omit<Track, 'contributors'> {
  trackNumber: number;
  contributors: { id: string; name: string; role: string }[];
  audio: { id: string; filename: string; format: string; sampleRate: number; bitDepth: number; durationMs: number } | null;
}

export interface Delivery {
  id: string;
  provider: string;
  environment: 'PRODUCTION' | 'SANDBOX';
  syncStatus: string;
  externalReference: string | null;
  lastErrorMessage: string | null;
  lastSyncedAt: string | null;
}

export interface ReleaseDetail extends Omit<Release, 'tracks' | 'artist' | 'dspProfiles'> {
  artist: { stageName: string };
  /** What still blocks delivery, ready to show */
  problems: string[];
  cover: { id: string; widthPx: number; heightPx: number } | null;
  tracks: ReleaseDetailTrack[];
  dspProfiles: { dspName: string; enabled: boolean }[];
  deliveries: Delivery[];
  history: { id: string; status: ReleaseStatus; note?: string; createdAt: string; actor: string | null }[];
}

export interface CreateReleaseBody {
  title: string;
  artistId: string;
  releaseType: ReleaseType;
  genre?: string;
  subgenre?: string;
  releaseDate?: string;
  language?: string;
  explicit?: boolean;
  cLine?: string;
  pLine?: string;
  copyrightYear?: number;
  version?: string;
  catalogNumber?: string;
  upc?: string;
  /** DSPs this release is delivered to directly, e.g. ['spotify'] */
  dspNames?: string[];
}

/** null clears a field */
export type UpdateReleaseBody = { [K in keyof CreateReleaseBody]?: CreateReleaseBody[K] | null } & { coverAssetId?: string | null };

// ---- Queries ----

export function useReleases(
  params: ReleaseListParams = {},
  options?: Omit<
    UseQueryOptions<PaginatedResponse<Release>>,
    'queryKey' | 'queryFn'
  >,
) {
  return useQuery({
    queryKey: releaseKeys.list(params),
    queryFn: () =>
      apiClient.get<PaginatedResponse<Release>>(
        `/releases${buildQuery(params)}`,
        getToken(),
      ),
    ...options,
  });
}

export function useReleaseCounts() {
  return useQuery({
    queryKey: [...releaseKeys.lists(), 'counts'],
    queryFn: () => apiClient.get<Partial<Record<ReleaseStatus, number>>>('/releases/counts', getToken()),
  });
}

export function useRelease(
  id: string,
  options?: Omit<UseQueryOptions<ReleaseDetail>, 'queryKey' | 'queryFn'>,
) {
  return useQuery({
    queryKey: releaseKeys.detail(id),
    queryFn: () => apiClient.get<ReleaseDetail>(`/releases/${id}`, getToken()),
    enabled: !!id,
    // The worker builds the packages after the send
    refetchInterval: (query) => (query.state.data?.status === 'SUBMITTED' ? 5_000 : false),
    ...options,
  });
}

// ---- Mutations ----

export function useCreateRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateReleaseBody) =>
      apiClient.post<Release>('/releases', body, getToken()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: releaseKeys.lists() });
    },
  });
}

export function useUpdateRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateReleaseBody & { id: string }) =>
      apiClient.patch<Release>(`/releases/${id}`, body, getToken()),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: releaseKeys.lists() });
      qc.invalidateQueries({ queryKey: releaseKeys.detail(variables.id) });
    },
  });
}

export function useDeleteRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<void>(`/releases/${id}`, getToken()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: releaseKeys.lists() });
    },
  });
}

export function useTransitionReleaseStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: ReleaseStatus; note?: string }) =>
      apiClient.post<Release>(
        `/releases/${id}/status`,
        { status, note },
        getToken(),
      ),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: releaseKeys.lists() });
      qc.invalidateQueries({ queryKey: releaseKeys.detail(variables.id) });
    },
  });
}

export function useReorderTracks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, trackIds }: { id: string; trackIds: string[] }) =>
      apiClient.post<void>(`/releases/${id}/tracks/order`, { trackIds }, getToken()),
    onSettled: (_data, _error, { id }) => qc.invalidateQueries({ queryKey: releaseKeys.detail(id) }),
  });
}

export function useSubmitRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.post<Release>(`/releases/${id}/submit`, {}, getToken()),
    onSuccess: (_data, _variables, _context) => {
      qc.invalidateQueries({ queryKey: releaseKeys.lists() });
      qc.invalidateQueries({ queryKey: releaseKeys.detail(_variables) });
    },
  });
}
