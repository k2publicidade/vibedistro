'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { useMarkAllAsRead, useMarkAsRead, useNotifications, useUnreadCount } from '@/lib/hooks/use-notifications';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('all');
  const { data, isLoading, isError, error, refetch } = useNotifications({ page, perPage: 20, ...(filter === 'unread' && { read: false }) });
  const unread = useUnreadCount().data?.unreadCount ?? 0;
  const markAsRead = useMarkAsRead();
  const markAllAsRead = useMarkAllAsRead();
  const notifications = data?.data ?? [];

  const read = (id: string) => markAsRead.mutate(id, { onError: (e) => toast.error(`Não deu para marcar como lido. ${e.message}`) });
  const readAll = () =>
    markAllAsRead.mutate(undefined, {
      onSuccess: () => { setPage(1); toast.success('Avisos marcados como lidos'); },
      onError: (e) => toast.error(`Não deu para marcar como lidos. ${e.message}`),
    });

  return (
    <>
      <PageHeader title="Avisos">
        {unread > 0 && (
          <Button variant="outline" onClick={readAll} disabled={markAllAsRead.isPending}>Marcar todos como lidos</Button>
        )}
      </PageHeader>

      <Tabs value={filter} onValueChange={(v) => { setFilter(v); setPage(1); }}>
        <TabsList>
          <TabsTrigger value="all">Todos</TabsTrigger>
          <TabsTrigger value="unread">Não lidos{unread > 0 && ` (${unread})`}</TabsTrigger>
        </TabsList>

        <TabsContent value={filter}>
          {isError ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : !isLoading && notifications.length === 0 ? (
            filter === 'unread' ? (
              <EmptyState title="Você já leu todos os avisos" />
            ) : (
              <EmptyState title="Nenhum aviso" description="Você recebe um aviso aqui quando um lançamento seu é aprovado, precisa de ajustes ou falha na entrega." />
            )
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Aviso</TableHead>
                  <TableHead className="hidden sm:table-cell">Quando</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading
                  ? Array.from({ length: 5 }, (_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={2}><Skeleton className="h-12 w-full" /></TableCell>
                      </TableRow>
                    ))
                  : notifications.map((n) => {
                      const href = n.data?.releaseId ? `/releases/${n.data.releaseId}` : n.data?.ticketId ? '/tickets' : null;
                      return (
                        <TableRow key={n.id} className="align-top">
                          <TableCell className={cn(n.readAt && 'text-muted-foreground')}>
                            <p className={cn('text-base', !n.readAt && 'font-medium', !n.readAt && n.type === 'SYNC_FAILED' && 'text-destructive')}>
                              {!n.readAt && <span className="sr-only">Não lido: </span>}
                              {href ? (
                                <Link href={href} onClick={() => !n.readAt && read(n.id)} className="underline-offset-4 hover:underline">{n.title}</Link>
                              ) : (
                                n.title
                              )}
                            </p>
                            {n.body && <p className="max-w-[70ch] text-muted-foreground">{n.body}</p>}
                            <p className="mt-1 text-muted-foreground sm:hidden">{formatDateTime(n.createdAt)}</p>
                            {!n.readAt && (
                              <Button variant="link" size="sm" className="px-0" aria-label={`Marcar como lido: ${n.title}`} onClick={() => read(n.id)}>
                                Marcar como lido
                              </Button>
                            )}
                          </TableCell>
                          <TableCell className="hidden w-48 whitespace-nowrap align-top text-muted-foreground sm:table-cell">{formatDateTime(n.createdAt)}</TableCell>
                        </TableRow>
                      );
                    })}
              </TableBody>
            </Table>
          )}
          <Pagination meta={data?.meta} onPage={setPage} />
        </TabsContent>
      </Tabs>
    </>
  );
}
