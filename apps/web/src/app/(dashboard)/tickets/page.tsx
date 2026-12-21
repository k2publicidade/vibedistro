'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { useCurrentUser } from '@/lib/hooks/use-current-user';
import { useTickets } from '@/lib/hooks/use-tickets';
import type { TicketPriority, TicketStatus } from '@/lib/types';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PRIORITY, STATUS, personName } from './_components/labels';
import { NewTicketSheet } from './_components/new-ticket-sheet';
import { TicketSheet } from './_components/ticket-sheet';

export default function TicketsPage() {
  const support = useCurrentUser()?.roleSlug === 'super_admin'; // sees every label's tickets
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(input.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);

  const { data, isLoading, isError, error, refetch } = useTickets({
    page,
    perPage: 20,
    search,
    status: status === 'all' ? undefined : (status as TicketStatus),
    priority: priority === 'all' ? undefined : (priority as TicketPriority),
  });
  const tickets = data?.data ?? [];
  const filtered = search !== '' || status !== 'all' || priority !== 'all';

  return (
    <>
      <PageHeader title="Suporte" count={data?.meta.total}>
        <Button size="lg" onClick={() => setCreating(true)}>Abrir chamado</Button>
      </PageHeader>

      <div className="flex flex-col gap-3 border-t py-3 md:flex-row md:items-center md:justify-between">
        <div className="flex gap-3">
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
            <SelectTrigger aria-label="Filtrar por status" className="md:w-60"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              {Object.entries(STATUS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={priority} onValueChange={(v) => { setPriority(v); setPage(1); }}>
            <SelectTrigger aria-label="Filtrar por prioridade" className="md:w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toda prioridade</SelectItem>
              {Object.entries(PRIORITY).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground md:w-72">
          <Search className="h-4 w-4 flex-shrink-0" />
          <span className="sr-only">Buscar chamados</span>
          <input
            type="search"
            placeholder="Assunto"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="h-10 w-full bg-transparent text-foreground placeholder:text-muted-foreground"
          />
        </label>
      </div>

      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !isLoading && tickets.length === 0 ? (
        filtered ? (
          <EmptyState title="Nenhum chamado com esse filtro">
            <Button variant="outline" onClick={() => { setInput(''); setStatus('all'); setPriority('all'); }}>Limpar filtros</Button>
          </EmptyState>
        ) : (
          <EmptyState title="Nenhum chamado" description="Se algo travar em um lançamento, uma entrega ou um pagamento, abra um chamado e acompanhe a conversa por aqui.">
            <Button onClick={() => setCreating(true)}>Abrir chamado</Button>
          </EmptyState>
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Assunto</TableHead>
              <TableHead className="hidden md:table-cell">Prioridade</TableHead>
              <TableHead className="hidden lg:table-cell">Mensagens</TableHead>
              <TableHead className="hidden md:table-cell">Aberto em</TableHead>
              <TableHead className="hidden sm:table-cell">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 6 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}><Skeleton className="h-12 w-full" /></TableCell>
                  </TableRow>
                ))
              : tickets.map((t) => {
                  const statusColor = t.status === 'WAITING_ON_CUSTOMER' ? 'text-destructive' : 'text-muted-foreground';
                  return (
                    <TableRow key={t.id} className="relative">
                      <TableCell>
                        <button
                          className="text-left text-base font-medium after:absolute after:inset-0"
                          onClick={() => { setSelected(t.id); setOpen(true); }}
                        >
                          {t.subject}
                        </button>
                        <p className="text-muted-foreground">{personName(t.createdBy)}{support && `, ${t.tenantName}`}</p>
                        <p className={cn('sm:hidden', statusColor)}>{STATUS[t.status]}</p>
                      </TableCell>
                      <TableCell className={cn('hidden md:table-cell', t.priority !== 'URGENT' && 'text-muted-foreground')}>{PRIORITY[t.priority]}</TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">{t.messageCount}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{formatDateTime(t.createdAt)}</TableCell>
                      <TableCell className={cn('hidden sm:table-cell', statusColor)}>{STATUS[t.status]}</TableCell>
                    </TableRow>
                  );
                })}
          </TableBody>
        </Table>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />

      <NewTicketSheet open={creating} onOpenChange={setCreating} />
      <TicketSheet ticketId={selected} open={open} onOpenChange={setOpen} />
    </>
  );
}
