'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { UseQueryResult } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  useAnalyticsOverview, useAnalyticsPlatforms, useAnalyticsStreams, useTopReleases, useTopTracks,
} from '@/lib/hooks/use-analytics';
import type { StreamDataPoint } from '@/lib/types';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState } from '@/components/layout/list-states';
import { Cover } from '@/components/release/cover';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Figures } from '../royalties/_components/figures';
import { formatNumber, formatPercent, formatPeriod } from '../royalties/_components/format';

const PERIODS = {
  '7d': { label: 'Últimos 7 dias', before: 'aos 7 dias anteriores' },
  '30d': { label: 'Últimos 30 dias', before: 'aos 30 dias anteriores' },
  '90d': { label: 'Últimos 90 dias', before: 'aos 90 dias anteriores' },
  '1y': { label: 'Últimos 12 meses', before: 'aos 12 meses anteriores' },
};
type Period = keyof typeof PERIODS;

export default function StreamsPage() {
  const [period, setPeriod] = useState<Period>('1y');
  const overview = useAnalyticsOverview(period);
  const streams = useAnalyticsStreams({ period });
  const platforms = useAnalyticsPlatforms(period);
  const topReleases = useTopReleases({ period, limit: 10 });
  const topTracks = useTopTracks({ period, limit: 10 });

  const empty = streams.data?.data.length === 0;
  const delta = overview.data?.streamsDelta;

  return (
    <>
      <PageHeader title="Streams" description="A soma do que as lojas informaram nos relatórios recebidos no período.">
        {!(empty && period === '1y') && (
          <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
            <SelectTrigger aria-label="Relatórios recebidos em" className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.entries(PERIODS).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </PageHeader>

      {empty && period === '1y' ? (
        <EmptyState
          title="Nenhum stream para mostrar ainda"
          description="Os streams chegam nos relatórios que as lojas enviam. Essa leitura ainda não está conectada. Quando estiver, os números de cada lançamento aparecem aqui."
        />
      ) : empty ? (
        <EmptyState title="Nenhum relatório recebido nesse período">
          <Button variant="outline" onClick={() => setPeriod('1y')}>Ver os últimos 12 meses</Button>
        </EmptyState>
      ) : (
        <>
          {overview.isError ? (
            <ErrorState error={overview.error} onRetry={overview.refetch} />
          ) : !overview.data ? (
            <Skeleton className="h-28 w-full" />
          ) : (
            <Figures
              items={[
                {
                  label: 'Streams',
                  value: formatNumber(overview.data.totalStreams),
                  note: delta ? `${delta > 0 ? '+' : ''}${formatPercent(delta)} em relação ${PERIODS[period].before}` : undefined,
                },
                { label: 'Lançamentos no ar', value: formatNumber(overview.data.totalReleases) },
                { label: 'Artistas no catálogo', value: formatNumber(overview.data.totalArtists) },
              ]}
            />
          )}

          <Section title="Streams por mês do relatório" query={streams}>
            {(rows) => <StreamsChart rows={rows} />}
          </Section>

          <Section title="Lojas" query={platforms}>
            {(rows) => (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Loja</TableHead>
                    <TableHead className="text-right">Streams</TableHead>
                    <TableHead className="text-right">Parte do total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.platform}>
                      <TableCell className="text-base font-medium">{p.platform}</TableCell>
                      <TableCell className="text-right">{formatNumber(p.streams)}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{formatPercent(p.percentage)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>

          <Section title="Lançamentos mais ouvidos" query={topReleases}>
            {(rows) => (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Lançamento</TableHead>
                    <TableHead className="text-right">Streams</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ upc, release, streams: total }) => (
                    <TableRow key={upc} className="relative">
                      <TableCell>
                        {release ? (
                          <div className="flex items-center gap-4">
                            <Cover assetId={release.coverAssetId} title={release.title} className="w-14" />
                            <div className="min-w-0">
                              <Link href={`/releases/${release.id}`} className="text-base font-medium after:absolute after:inset-0">{release.title}</Link>
                              <p className="text-muted-foreground">{release.artist.stageName}</p>
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">UPC {upc}, fora do catálogo</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">{formatNumber(total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>

          <Section title="Faixas mais ouvidas" query={topTracks}>
            {(rows) => (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Faixa</TableHead>
                    <TableHead className="hidden sm:table-cell">ISRC</TableHead>
                    <TableHead className="text-right">Streams</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((t) => (
                    <TableRow key={t.isrc}>
                      <TableCell className="text-base font-medium">
                        {t.title ?? <span className="font-normal text-muted-foreground">ISRC {t.isrc}, fora do catálogo</span>}
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground sm:table-cell">{t.isrc}</TableCell>
                      <TableCell className="text-right">{formatNumber(t.streams)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </>
      )}
    </>
  );
}

function Section<T>({ title, query, children }: {
  title: string;
  query: UseQueryResult<{ data: T[] }>;
  children: (rows: T[]) => ReactNode;
}) {
  return (
    <section className="mt-14">
      <h2 className="mb-5 text-2xl font-semibold tracking-tight">{title}</h2>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : !query.data ? (
        <Skeleton className="h-64 w-full" />
      ) : query.data.data.length === 0 ? (
        <p className="border-t py-6 text-muted-foreground">Os relatórios recebidos não trazem essa informação.</p>
      ) : (
        children(query.data.data)
      )}
    </section>
  );
}

const TICK = { fontSize: 12, fill: 'hsl(var(--muted-foreground))' };
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact' });

/** Round steps (1, 2, 5 × 10ⁿ), so the axis reads 0, 10 mil, 20 mil. */
function axisTicks(max: number): number[] {
  const raw = Math.max(max, 4) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((n) => n * power >= raw) ?? 10) * power;
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step);
}

function StreamsChart({ rows }: { rows: StreamDataPoint[] }) {
  const ticks = axisTicks(Math.max(0, ...rows.map((r) => r.streams)));
  return (
    <>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={rows} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="period" tickFormatter={(p: string) => formatPeriod(p, 'short')} tick={TICK} tickLine={false} axisLine={{ stroke: 'hsl(var(--border))' }} minTickGap={16} />
          <YAxis tickFormatter={(n: number) => compact.format(n)} tick={TICK} tickLine={false} axisLine={false} width={56} ticks={ticks} domain={[0, Math.max(...ticks)]} />
          <Tooltip
            cursor={{ fill: 'hsl(var(--secondary))' }}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as StreamDataPoint | undefined;
              return active && point ? (
                <div className="border bg-popover px-3 py-2 text-sm">
                  <p className="font-semibold">{formatNumber(point.streams)} streams</p>
                  <p className="text-muted-foreground">{formatPeriod(point.period)}</p>
                </div>
              ) : null;
            }}
          />
          <Bar dataKey="streams" fill="hsl(var(--chart-1))" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Ver os números em tabela</summary>
        <Table className="mt-3">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Período</TableHead>
              <TableHead className="text-right">Streams</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.period}>
                <TableCell>{formatPeriod(r.period)}</TableCell>
                <TableCell className="text-right">{formatNumber(r.streams)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </>
  );
}
