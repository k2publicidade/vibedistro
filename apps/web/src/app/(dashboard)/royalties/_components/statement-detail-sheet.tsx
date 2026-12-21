'use client';

import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorState } from '@/components/layout/list-states';
import { useRoyaltyStatement } from '@/lib/hooks/use-royalties';
import type { RoyaltyEntry, RoyaltyStatement } from '@/lib/types';
import { STATEMENT_STATUS, formatMoney, formatNumber, formatPeriod } from './format';

function groupBy(entries: RoyaltyEntry[], nameOf: (e: RoyaltyEntry) => string) {
  const rows = new Map<string, { key: string; name: string; currency: string; streams: number; gross: number; net: number }>();
  for (const e of entries) {
    const name = nameOf(e);
    const key = `${name} ${e.currency}`; // amounts in different currencies never add up
    const row = rows.get(key) ?? { key, name, currency: e.currency, streams: 0, gross: 0, net: 0 };
    row.streams += e.streams;
    row.gross += e.grossRevenueCents;
    row.net += e.netRevenueCents;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.gross - a.gross);
}

function downloadCsv(statement: RoyaltyStatement, entries: RoyaltyEntry[]) {
  const lines = [
    ['Faixa', 'ISRC', 'UPC', 'Loja', 'Território', 'Período', 'Streams', 'Moeda', 'Bruto', 'Líquido'],
    ...entries.map((e) => [
      e.trackTitle, e.trackIsrc, e.releaseUpc, e.dspName, e.territory, e.period, e.streams, e.currency,
      (e.grossRevenueCents / 100).toFixed(2), (e.netRevenueCents / 100).toFixed(2),
    ]),
  ];
  const csv = lines.map((line) => line.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  // The BOM makes Excel read the accents as UTF-8
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `extrato-${statement.period}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function StatementDetailSheet({ open, onOpenChange, statementId }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  statementId: string;
}) {
  const { data: statement, isError, error, refetch } = useRoyaltyStatement(statementId);
  const entries = statement?.entries ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="text-2xl tracking-tight">
            {statement ? `Extrato de ${formatPeriod(statement.period)}` : 'Extrato'}
          </SheetTitle>
          <SheetDescription>
            {statement && `${STATEMENT_STATUS[statement.status]}, total de ${formatMoney(statement.totalRevenueCents, statement.currency)}`}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-8">
          {isError ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : !statement ? (
            <Skeleton className="h-64 w-full" />
          ) : entries.length === 0 ? (
            <p className="border-t py-6 text-muted-foreground">Este extrato só tem o total. A loja não enviou os valores por faixa.</p>
          ) : (
            <>
              {[
                { head: 'Faixa', rows: groupBy(entries, (e) => e.trackTitle ?? e.trackIsrc ?? 'Faixa não informada') },
                { head: 'Loja', rows: groupBy(entries, (e) => e.dspName ?? 'Loja não informada') },
              ].map(({ head, rows }) => (
                <div key={head} className="mb-10">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>{head}</TableHead>
                        <TableHead className="text-right">Streams</TableHead>
                        <TableHead className="text-right">Bruto</TableHead>
                        <TableHead className="text-right">Líquido</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={r.key}>
                          <TableCell>{r.name}</TableCell>
                          <TableCell className="text-right">{formatNumber(r.streams)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right">{formatMoney(r.gross, r.currency)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right">{formatMoney(r.net, r.currency)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ))}
              <Button variant="outline" onClick={() => downloadCsv(statement, entries)}>Baixar CSV</Button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
