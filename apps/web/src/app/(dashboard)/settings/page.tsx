'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useCan } from '@/lib/hooks/use-current-user';
import { useCurrentTenant, useUpdateCurrentTenant } from '@/lib/hooks/use-tenant';
import { PageHeader } from '@/components/layout/page-header';
import { ErrorState } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import type { Tenant } from '@/lib/types';

export default function SettingsPage() {
  const { data: tenant, isError, error, refetch } = useCurrentTenant();

  return (
    <>
      <PageHeader title="Configurações" />
      {tenant ? (
        <NameForm tenant={tenant} />
      ) : isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <div className="border-t py-8"><Skeleton className="h-24 w-full max-w-md" /></div>
      )}
    </>
  );
}

function NameForm({ tenant }: { tenant: Tenant }) {
  const canEdit = useCan('tenant:update:global');
  const updateTenant = useUpdateCurrentTenant();
  const [name, setName] = useState(tenant.name);
  const [invalid, setInvalid] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setInvalid(!name.trim());
    if (!name.trim()) return;
    updateTenant.mutate({ id: tenant.id, name: name.trim() }, {
      onSuccess: () => toast.success('Nome salvo'),
      onError: (error) => toast.error(`O nome não foi salvo. ${error.message}`),
    });
  };

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-md space-y-5 border-t py-8">
      <div className="space-y-2">
        <Label htmlFor="tenant-name">Nome do selo</Label>
        <Input
          id="tenant-name"
          value={name}
          readOnly={!canEdit}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={invalid}
          aria-describedby="tenant-name-help tenant-name-error"
        />
        <p id="tenant-name-error" className="text-sm text-destructive empty:hidden">{invalid && 'Digite o nome do selo.'}</p>
        <p id="tenant-name-help" className="text-sm text-muted-foreground">
          É o nome da gravadora que as lojas recebem. Ele também preenche as linhas ℗ e © dos lançamentos que não têm as suas.
          {!canEdit && ' Só a administração da VibeDistro muda este nome: peça pelo Suporte.'}
        </p>
      </div>
      {canEdit && (
        <Button type="submit" disabled={updateTenant.isPending}>{updateTenant.isPending ? 'Salvando' : 'Salvar nome'}</Button>
      )}
    </form>
  );
}
