'use client';

import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import {
  useRoyaltiesByArtist, useRoyaltiesByPlatform, useRoyaltiesSummary, useRoyaltyStatements,
} from '@/lib/hooks/use-royalties';
import type { RoyaltyByArtist } from '@/lib/types';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Figures } from './_components/figures';
import { STATEMENT_STATUS, formatMoney, formatNumber, formatPercent, formatPeriod } from './_components/format';
import { StatementDetailSheet } from './_components/statement-detail-sheet';

export default function RoyaltiesPage() {
  const [period, setPeriod] = useState<string>();
  const summary = useRoyaltiesSummary(period);
  const periods = summary.data?.periods ?? [];
  const empty = summary.data && !period && summary.data.totals.length === 0;

  return (
    <>
      <PageHeader title="Royalties">
        {(period || periods.length > 1) && (
          <Select value={period ?? 'all'} onValueChange={(v) => setPeriod(v === 'all' ? undefined : v)}>
            <SelectTrigger aria-label="Período" className="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os períodos</SelectItem>
              {(periods.length ? periods : [period!]).map((p) => <SelectItem key={p} value={p}>{formatPeriod(p)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </PageHeader>

      {summary.isError ? (
        <ErrorState error={summary.error} onRetry={summary.refetch} />
      ) : empty ? (
        <EmptyState
          title="Nenhum extrato ainda"
          description="Os royalties chegam nos relatórios de vendas que as lojas enviam. Essa leitura ainda não está conectada. Quando estiver, seus extratos aparecem aqui."
        />
      ) : (
        <>
          {summary.isLoading && <Skeleton className="h-28 w-full" />}
          {summary.data?.totals.map(({ currency, gross, net, open, closed }) => (
            <Figures
              key={currency}
              items={[
                // Statements can arrive with the total only; a zero here would read as "you earned nothing"
                ...(gross || net
                  ? [{ label: 'Bruto', value: formatMoney(gross, currency) }, { label: 'Líquido', value: formatMoney(net, currency) }]
                  : []),
                { label: 'Extratos em aberto', value: formatMoney(open, currency) },
                { label: 'Extratos fechados', value: formatMoney(closed, currency) },
              ]}
            />
          ))}

          <Tabs defaultValue="statements" className="mt-8">
            <TabsList>
              <TabsTrigger value="statements">Extratos</TabsTrigger>
              <TabsTrigger value="artists">Por artista</TabsTrigger>
              <TabsTrigger value="stores">Por loja</TabsTrigger>
            </TabsList>
            <TabsContent value="statements"><Statements key={period} period={period} /></TabsContent>
            <TabsContent value="artists"><ByArtist period={period} /></TabsContent>
            <TabsContent value="stores"><ByStore period={period} /></TabsContent>
          </Tabs>
        </>
      )}
    </>
  );
}

function Statements({ period }: { period?: string }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState('');
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, error, refetch } = useRoyaltyStatements({ page, perPage: 20, period });

  if (isError) return <ErrorState error={error} onRetry={refetch} />;
  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (!data?.data.length) return <EmptyState title="Nenhum extrato nesse período" />;

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Período</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="hidden sm:table-cell">Recebido em</TableHead>
            <TableHead className="text-right">Total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.data.map((s) => (
            <TableRow key={s.id} className="relative">
              <TableCell>
                <button
                  className="text-left text-base font-medium after:absolute after:inset-0"
                  onClick={() => { setSelected(s.id); setOpen(true); }}
                >
                  {formatPeriod(s.period)}
                </button>
              </TableCell>
              <TableCell className={cn('text-muted-foreground', s.status === 'DISPUTED' && 'text-destructive')}>{STATEMENT_STATUS[s.status]}</TableCell>
              <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(s.createdAt)}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{formatMoney(s.totalRevenueCents, s.currency)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pagination meta={data.meta} onPage={setPage} />
      <StatementDetailSheet open={open} onOpenChange={setOpen} statementId={selected} />
    </>
  );
}

function ByArtist({ period }: { period?: string }) {
  return <ShareTable head="Artista" query={useRoyaltiesByArtist(period)} nameOf={(r) => r.artist?.stageName ?? 'Faixas fora do catálogo'} />;
}

function ByStore({ period }: { period?: string }) {
  return <ShareTable head="Loja" query={useRoyaltiesByPlatform(period)} nameOf={(r) => r.platform ?? 'Loja não informada'} />;
}

function ShareTable<T extends Omit<RoyaltyByArtist, 'artist'>>({ head, query, nameOf }: {
  head: string;
  query: UseQueryResult<{ data: T[] }>;
  nameOf: (row: T) => string;
}) {
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  if (query.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!query.data?.data.length) {
    return <EmptyState title="Sem valores detalhados" description="Os extratos recebidos trazem só o total, sem dividir por faixa ou loja." />;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>{head}</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Streams</TableHead>
          <TableHead className="text-right">Bruto</TableHead>
          <TableHead className="text-right">Líquido</TableHead>
          <TableHead className="hidden text-right sm:table-cell">Parte do bruto</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {query.data.data.map((r, i) => (
          <TableRow key={i}>
            <TableCell className="text-base font-medium">{nameOf(r)}</TableCell>
            <TableCell className="hidden text-right text-muted-foreground sm:table-cell">{formatNumber(r.streams)}</TableCell>
            <TableCell className="whitespace-nowrap text-right">{formatMoney(r.gross, r.currency)}</TableCell>
            <TableCell className="whitespace-nowrap text-right">{formatMoney(r.net, r.currency)}</TableCell>
            <TableCell className="hidden text-right text-muted-foreground sm:table-cell">{formatPercent(r.percentage)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
