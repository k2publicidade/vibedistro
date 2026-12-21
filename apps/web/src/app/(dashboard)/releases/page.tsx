'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { TYPE_LABELS, statusInfo } from '@/lib/release-status';
import { useReleaseCounts, useReleases } from '@/lib/hooks/use-releases';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Cover } from '@/components/release/cover';
import { StatusWave } from '@/components/release/status-wave';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ReleaseStatus } from '@/lib/types';

const FILTERS: ReleaseStatus[] = [
  'DRAFT', 'CHANGES_REQUESTED', 'PENDING_REVIEW', 'APPROVED', 'SUBMITTED', 'DELIVERED', 'LIVE',
];

export default function ReleasesPage() {
  const [status, setStatus] = useState<ReleaseStatus>();
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(input.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);

  const counts = useReleaseCounts().data;
  const total = counts && Object.values(counts).reduce((a, b) => a + b, 0);
  const { data, isLoading, isError, error, refetch } = useReleases({ page, perPage: 20, status, search });
  const releases = data?.data ?? [];

  return (
    <>
      <PageHeader title="Lançamentos" count={total}>
        <Button asChild size="lg">
          <Link href="/releases/new">Novo lançamento</Link>
        </Button>
      </PageHeader>

      <div className="flex flex-col gap-x-8 gap-y-3 border-t py-3 md:flex-row md:items-center md:justify-between">
        <div role="group" aria-label="Filtrar por status" className="-mx-1 flex gap-x-5 overflow-x-auto px-1 text-sm">
          {[undefined, ...FILTERS].map((s) => {
            const n = s ? counts?.[s] ?? 0 : total;
            if (s && !n && s !== status) return null;
            return (
              <button
                key={s ?? 'all'}
                aria-pressed={s === status}
                onClick={() => {
                  setStatus(s);
                  setPage(1);
                }}
                className={cn(
                  'flex items-start gap-1 whitespace-nowrap py-2 transition-colors hover:text-foreground',
                  s === status ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                <span className={cn(s === status && 'underline decoration-primary decoration-2 underline-offset-8')}>
                  {s ? statusInfo(s).label : 'Todos'}
                </span>
                <span className="text-[11px] leading-none text-muted-foreground">{n}</span>
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground md:w-72">
          <Search className="h-4 w-4 flex-shrink-0" />
          <span className="sr-only">Buscar lançamentos</span>
          <input
            type="search"
            placeholder="Título, artista ou UPC"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="h-10 w-full bg-transparent text-foreground placeholder:text-muted-foreground"
          />
        </label>
      </div>

      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !isLoading && releases.length === 0 ? (
        search || status ? (
          <EmptyState title="Nenhum lançamento com esse filtro">
            <Button variant="outline" onClick={() => { setInput(''); setStatus(undefined); }}>Limpar filtros</Button>
          </EmptyState>
        ) : (
          <EmptyState title="Seu catálogo começa aqui" description="Crie o lançamento, envie a capa e os masters. O sistema confere o que falta antes de mandar para as lojas.">
            <Button asChild><Link href="/releases/new">Novo lançamento</Link></Button>
          </EmptyState>
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Lançamento</TableHead>
              <TableHead className="hidden md:table-cell">Tipo</TableHead>
              <TableHead className="hidden lg:table-cell">UPC</TableHead>
              <TableHead className="hidden md:table-cell">Data</TableHead>
              <TableHead className="hidden w-56 sm:table-cell">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 6 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}><Skeleton className="h-14 w-full" /></TableCell>
                  </TableRow>
                ))
              : releases.map((r) => (
                  <TableRow key={r.id} className="relative">
                    <TableCell>
                      <div className="flex items-center gap-4">
                        <Cover assetId={r.coverAssetId} title={r.title} className="w-14" />
                        <div className="min-w-0">
                          <Link href={`/releases/${r.id}`} className="text-base font-medium after:absolute after:inset-0">
                            {r.title}
                            {r.version && <span className="font-normal text-muted-foreground"> ({r.version})</span>}
                          </Link>
                          <p className="text-muted-foreground">{r.artist?.stageName}</p>
                          <StatusWave status={r.status} className="mt-1 sm:hidden" />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{TYPE_LABELS[r.releaseType]}</TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{r.upc ?? 'Sem UPC'}</TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{formatDate(r.releaseDate) ?? 'Sem data'}</TableCell>
                    <TableCell className="hidden sm:table-cell"><StatusWave status={r.status} /></TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />
    </>
  );
}
