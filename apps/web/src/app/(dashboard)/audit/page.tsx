'use client';

import { useState } from 'react';
import Link from 'next/link';
import { formatDateTime } from '@/lib/format';
import { statusInfo } from '@/lib/release-status';
import { useAuditActions, useAuditLogs } from '@/lib/hooks/use-audit';
import type { AuditLog } from '@/lib/types';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatPeriod } from '../royalties/_components/format';
import { personName } from '../tickets/_components/labels';

const ACTIONS: Record<string, string> = {
  'release.status_changed': 'Mudança de status',
  'analytics.streams_synced': 'Atualização de streams',
  'analytics.statement_synced': 'Extrato recebido',
};

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<string>();
  const actions = useAuditActions().data ?? [];
  const { data, isLoading, isError, error, refetch } = useAuditLogs({ page, perPage: 20, action });
  const logs = data?.data ?? [];

  const filter = (value?: string) => { setAction(value); setPage(1); };

  return (
    <>
      <PageHeader title="Histórico de ações" count={data?.meta.total}>
        {actions.length > 1 && (
          <Select value={action ?? 'all'} onValueChange={(v) => filter(v === 'all' ? undefined : v)}>
            <SelectTrigger aria-label="Filtrar por ação" className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as ações</SelectItem>
              {actions.map((a) => <SelectItem key={a} value={a}>{ACTIONS[a] ?? a}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </PageHeader>

      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !isLoading && logs.length === 0 ? (
        action ? (
          <EmptyState title="Nenhuma ação com esse filtro">
            <Button variant="outline" onClick={() => filter()}>Limpar filtro</Button>
          </EmptyState>
        ) : (
          <EmptyState title="Nada registrado ainda" description="Quando alguém muda o status de um lançamento, fica registrado aqui quem foi e quando." />
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Ação</TableHead>
              <TableHead className="hidden sm:table-cell">Quem</TableHead>
              <TableHead className="hidden sm:table-cell">Quando</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 8 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={3}><Skeleton className="h-10 w-full" /></TableCell>
                  </TableRow>
                ))
              : logs.map((log) => {
                  const who = personName(log.actor) ?? 'Sistema';
                  return (
                    <TableRow key={log.id}>
                      <TableCell>
                        <Action log={log} />
                        <p className="mt-1 text-muted-foreground sm:hidden">{who}, {formatDateTime(log.createdAt)}</p>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground sm:table-cell">{who}</TableCell>
                      <TableCell className="hidden w-48 whitespace-nowrap text-muted-foreground sm:table-cell">{formatDateTime(log.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
          </TableBody>
        </Table>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />
    </>
  );
}

function Action({ log }: { log: AuditLog }) {
  const { release, before, after } = log;
  const title = !release ? (
    'um lançamento'
  ) : release.deletedAt ? (
    `${release.title} (excluído)`
  ) : (
    <Link href={`/releases/${release.id}`} className="font-medium underline-offset-4 hover:underline">{release.title}</Link>
  );

  switch (log.action) {
    case 'release.status_changed':
      return (
        <>
          <p className="text-base">Mudou o status de {title}</p>
          <p className="text-muted-foreground">
            De {statusInfo(String(before?.status)).label} para {statusInfo(String(after?.status)).label}
          </p>
          {typeof after?.note === 'string' && <p className="max-w-[70ch] text-muted-foreground">“{after.note}”</p>}
        </>
      );
    case 'analytics.streams_synced':
      return <p className="text-base">Atualizou os streams de {title}</p>;
    case 'analytics.statement_synced':
      return <p className="text-base">Recebeu o extrato de {formatPeriod(String(after?.period))}</p>;
    default:
      return <p className="text-base">{log.action}</p>;
  }
}
