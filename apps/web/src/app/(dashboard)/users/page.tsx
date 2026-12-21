'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { formatDateTime } from '@/lib/format';
import { useCan, useCurrentUser } from '@/lib/hooks/use-current-user';
import { useCancelInvite, useInvites, useRoles, useUpdateUserRole, useUsers } from '@/lib/hooks/use-users';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { User, UserStatus } from '@/lib/types';
import { InviteSheet, copyInviteLink, roleName } from './_components/invite-sheet';

const STATUS_LABELS: Record<UserStatus, string> = {
  ACTIVE: 'Ativo',
  INACTIVE: 'Inativo',
  SUSPENDED: 'Suspenso',
  PENDING_VERIFICATION: 'E-mail não verificado',
  INVITED: 'Convidado',
};

export default function UsersPage() {
  const [page, setPage] = useState(1);
  const [inviteOpen, setInviteOpen] = useState(false);
  const me = useCurrentUser();
  const users = useUsers({ page, perPage: 20 });
  const invites = useInvites();
  const roles = useRoles().data;
  const cancelInvite = useCancelInvite();

  const isSuperAdmin = me?.roleSlug === 'super_admin';
  const canInvite = useCan('user:create:tenant');
  const canChangeRole = useCan('user:update:tenant');
  const canCancelInvite = useCan('user:delete:tenant');
  // Same rule as the API: only a super admin gives this role
  const grantable = roles?.filter((r) => isSuperAdmin || r.slug !== 'super_admin');

  const onCancelInvite = (id: string) =>
    cancelInvite.mutate(id, {
      onSuccess: () => toast.success('Convite cancelado'),
      onError: (error) => toast.error(`O convite não foi cancelado. ${error.message}`),
    });

  return (
    <>
      <PageHeader title="Equipe" count={users.data?.meta.total}>
        {canInvite && <Button size="lg" onClick={() => setInviteOpen(true)}>Convidar pessoa</Button>}
      </PageHeader>

      <Tabs defaultValue="members">
        <TabsList>
          <TabsTrigger value="members">Pessoas</TabsTrigger>
          <TabsTrigger value="invites">Convites pendentes{invites.data?.length ? ` (${invites.data.length})` : ''}</TabsTrigger>
        </TabsList>

        <TabsContent value="members">
          {users.isError ? (
            <ErrorState error={users.error} onRetry={users.refetch} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Pessoa</TableHead>
                  <TableHead className="w-44 sm:w-64">Perfil</TableHead>
                  <TableHead className="hidden sm:table-cell">Status</TableHead>
                  <TableHead className="hidden md:table-cell">Último acesso</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.isLoading
                  ? <LoadingRows columns={4} />
                  : users.data?.data.map((u) => {
                      const role = u.tenants?.[0]?.role;
                      const name = [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email;
                      const editable = canChangeRole && u.id !== me?.id && (isSuperAdmin || role?.slug !== 'super_admin');
                      return (
                        <TableRow key={u.id}>
                          <TableCell className="w-full max-w-0 sm:w-auto sm:max-w-none">
                            <p className="truncate text-base font-medium">{name}{u.id === me?.id && ' (você)'}</p>
                            {name !== u.email && <p className="truncate text-muted-foreground">{u.email}</p>}
                          </TableCell>
                          <TableCell>
                            {editable && grantable && role
                              ? <RoleSelect user={u} name={name} roleId={role.id} roles={grantable} />
                              : role ? roleName(role) : 'Sem perfil'}
                          </TableCell>
                          <TableCell className="hidden text-muted-foreground sm:table-cell">{STATUS_LABELS[u.status]}</TableCell>
                          <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{formatDateTime(u.lastLoginAt) ?? 'Nunca entrou'}</TableCell>
                        </TableRow>
                      );
                    })}
              </TableBody>
            </Table>
          )}
          <Pagination meta={users.data?.meta} onPage={setPage} />
        </TabsContent>

        <TabsContent value="invites">
          {invites.isError ? (
            <ErrorState error={invites.error} onRetry={invites.refetch} />
          ) : invites.data?.length === 0 ? (
            <EmptyState title="Nenhum convite pendente" description="Convide quem cuida do catálogo com você. Cada pessoa entra com a própria senha.">
              {canInvite && <Button onClick={() => setInviteOpen(true)}>Convidar pessoa</Button>}
            </EmptyState>
          ) : (
            <>
              <p className="mb-6 max-w-[60ch] text-muted-foreground">
                A VibeDistro não envia e-mail de convite. Copie o link e mande você para cada pessoa. O link vale por 7 dias.
              </p>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>E-mail</TableHead>
                    <TableHead className="hidden sm:table-cell">Perfil</TableHead>
                    <TableHead className="hidden md:table-cell">Vale até</TableHead>
                    <TableHead><span className="sr-only">Ações</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invites.isLoading
                    ? <LoadingRows columns={4} />
                    : invites.data?.map((invite) => {
                        const { token } = invite;
                        const role = roles?.find((r) => r.id === invite.roleId);
                        return (
                          <TableRow key={invite.id}>
                            <TableCell className="break-all text-base font-medium">{invite.email}</TableCell>
                            <TableCell className="hidden text-muted-foreground sm:table-cell">{role && roleName(role)}</TableCell>
                            <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{formatDateTime(invite.expiresAt)}</TableCell>
                            <TableCell>
                              <div className="flex flex-col items-end gap-2 sm:flex-row sm:justify-end">
                                {token && (
                                  <Button variant="outline" size="sm" aria-label={`Copiar link do convite de ${invite.email}`} onClick={() => copyInviteLink(token)}>
                                    Copiar link
                                  </Button>
                                )}
                                {canCancelInvite && (
                                  <Button variant="ghost" size="sm" aria-label={`Cancelar convite de ${invite.email}`} disabled={cancelInvite.isPending} onClick={() => onCancelInvite(invite.id)}>
                                    Cancelar convite
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                </TableBody>
              </Table>
            </>
          )}
        </TabsContent>
      </Tabs>

      <InviteSheet open={inviteOpen} onOpenChange={setInviteOpen} roles={grantable} />
    </>
  );
}

function RoleSelect({ user, name, roleId, roles }: {
  user: User;
  name: string;
  roleId: string;
  roles: { id: string; name: string; slug: string }[];
}) {
  const updateRole = useUpdateUserRole();
  return (
    <Select
      value={roleId}
      disabled={updateRole.isPending}
      onValueChange={(next) =>
        updateRole.mutate({ id: user.id, roleId: next }, {
          onSuccess: () => toast.success(`Perfil de ${name} alterado`),
          onError: (error) => toast.error(`O perfil não foi alterado. ${error.message}`),
        })
      }
    >
      <SelectTrigger aria-label={`Perfil de ${name}`} className="w-40 sm:w-56"><SelectValue /></SelectTrigger>
      <SelectContent>
        {roles.map((r) => <SelectItem key={r.id} value={r.id}>{roleName(r)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

function LoadingRows({ columns }: { columns: number }) {
  return Array.from({ length: 4 }, (_, i) => (
    <TableRow key={i}>
      <TableCell colSpan={columns}><Skeleton className="h-10 w-full" /></TableCell>
    </TableRow>
  ));
}
