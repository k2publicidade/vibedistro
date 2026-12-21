'use client';

import {
  useQuery,
  useMutation,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { apiClient } from '../api-client';
import type {
  User,
  UserTenantRole,
  Role,
  Invite,
  PaginatedResponse,
  PaginationParams,
} from '../types';
import { getToken, buildQuery } from './utils';

// ---- Keys ----

export const userKeys = {
  all: ['users'] as const,
  lists: () => [...userKeys.all, 'list'] as const,
  list: (params: UserListParams) => [...userKeys.lists(), params] as const,
  invites: () => [...userKeys.all, 'invites'] as const,
  roles: () => [...userKeys.all, 'roles'] as const,
};

// ---- Params ----

export interface UserListParams extends PaginationParams {}

// ---- Queries ----

export function useUsers(
  params: UserListParams = {},
  options?: Omit<
    UseQueryOptions<PaginatedResponse<User>>,
    'queryKey' | 'queryFn'
  >,
) {
  return useQuery({
    queryKey: userKeys.list(params),
    queryFn: () =>
      apiClient.get<PaginatedResponse<User>>(
        `/users${buildQuery(params)}`,
        getToken(),
      ),
    ...options,
  });
}

export function useInvites() {
  return useQuery({
    queryKey: userKeys.invites(),
    queryFn: async () =>
      (await apiClient.get<{ data: Invite[] }>('/users/invites', getToken())).data,
  });
}

/** Roles that exist in this tenant. */
export function useRoles() {
  return useQuery({
    queryKey: userKeys.roles(),
    queryFn: () =>
      apiClient.get<Pick<Role, 'id' | 'name' | 'slug'>[]>('/users/roles', getToken()),
  });
}

// ---- Mutations ----

export function useInviteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; roleId: string }) =>
      apiClient.post<Invite>('/users/invite', body, getToken()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: userKeys.invites() });
    },
  });
}

export function useCancelInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.delete<{ deleted: true }>(`/users/invites/${id}`, getToken()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: userKeys.invites() });
    },
  });
}

export function useUpdateUserRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, roleId }: { id: string; roleId: string }) =>
      apiClient.patch<UserTenantRole>(`/users/${id}/role`, { roleId }, getToken()),
    onSuccess: () => qc.invalidateQueries({ queryKey: userKeys.lists() }),
  });
}
