'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useCurrentUser } from '@/lib/hooks/use-current-user';
import { useDeliveries, useReadiness, type Readiness } from '@/lib/hooks/use-integrations';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Cover } from '@/components/release/cover';
import { DeliveryLine } from '@/components/release/delivery-line';
import { StatusWave } from '@/components/release/status-wave';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const SETUP: { ok: (r: Readiness) => boolean; title: string; todo: string; done: string }[] = [
  {
    ok: (r) => r.dpid,
    title: 'Identidade DDEX (DPID)',
    todo: 'Peça o DPID em dpid.ddex.net e configure DDEX_SENDER_DPID na API e no worker. Sem ele nenhum pacote é montado.',
    done: 'Configurada. As lojas identificam a VibeDistro por ela.',
  },
  {
    ok: (r) => r.isrcPrefix,
    title: 'Código de registrante ISRC',
    todo: 'Peça o código à Pró-Música Brasil e configure ISRC_REGISTRANT_PREFIX. Até lá, o ISRC de cada faixa é digitado à mão.',
    done: 'Configurado. Faixas novas recebem ISRC sozinhas.',
  },
  {
    ok: (r) => r.sharedStorage,
    title: 'Armazenamento dos masters',
    todo: 'Os arquivos estão no disco do servidor. Configure o R2 ou S3 para o worker enxergar os mesmos arquivos.',
    done: 'Na nuvem, visível para a API e para o worker.',
  },
  {
    ok: () => false, // no store has given us delivery access yet
    title: 'Acesso de entrega das lojas',
    todo: 'O pacote de cada loja já é montado e fica guardado. O envio automático entra quando a loja liberar o endereço e a chave de acesso no credenciamento.',
    done: '',
  },
  {
    ok: (r) => r.live,
    title: 'Mensagens de produção',
    todo: 'Os pacotes saem marcados como teste. Mude DDEX_MESSAGE_CONTROL_TYPE para LiveMessage quando a loja aprovar os testes.',
    done: 'Ligadas. O que for enviado vale como lançamento de verdade.',
  },
];

export default function DeliveriesPage() {
  const [page, setPage] = useState(1);
  const platform = useCurrentUser()?.roleSlug === 'super_admin'; // a label cannot act on the distributor's setup
  const deliveries = useDeliveries(page);
  const readiness = useReadiness();
  const stores = readiness.data?.stores ?? [];

  return (
    <>
      <PageHeader title="Entregas" count={deliveries.data?.meta.total} description={platform ? 'Os pacotes montados para cada loja e o que falta para a distribuidora operar.' : 'Os pacotes montados para cada loja.'} />

      {deliveries.isError ? (
        <ErrorState error={deliveries.error} onRetry={deliveries.refetch} />
      ) : deliveries.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : !deliveries.data?.data.length ? (
        <EmptyState title="Nenhuma entrega ainda" description="Quando um lançamento aprovado é enviado para as lojas, o pacote de cada uma aparece aqui." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Lançamento</TableHead>
              <TableHead>Loja</TableHead>
              <TableHead className="hidden sm:table-cell">Pacote</TableHead>
              <TableHead className="hidden w-56 md:table-cell">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {deliveries.data.data.map((d) => {
              const store = d.provider.replace('ddex:', '');
              return (
                <TableRow key={d.id}>
                  <TableCell>
                    {d.release && (
                      <Link href={`/releases/${d.release.id}`} className="flex items-center gap-4">
                        <Cover assetId={d.release.coverAssetId} title={d.release.title} className="w-14" />
                        <span className="min-w-0">
                          <span className="block text-base font-medium">{d.release.title}</span>
                          <span className="block text-muted-foreground">{d.release.artist.stageName}</span>
                        </span>
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>{stores.find((s) => s.id === store)?.name ?? store}</TableCell>
                  <TableCell className="hidden sm:table-cell"><DeliveryLine delivery={d} filename={`${d.release?.upc ?? d.id}.xml`} /></TableCell>
                  <TableCell className="hidden md:table-cell">{d.release && <StatusWave status={d.release.status} />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Pagination meta={deliveries.data?.meta} onPage={setPage} />

      {platform && <section aria-labelledby="setup" className="pt-16">
        <h2 id="setup" className="text-3xl font-semibold tracking-[-0.03em]">Preparação da distribuidora</h2>
        {readiness.isError ? (
          <ErrorState error={readiness.error} onRetry={readiness.refetch} />
        ) : !readiness.data ? (
          <Skeleton className="mt-5 h-64 w-full" />
        ) : (
          <dl className="mt-5 border-t">
            {SETUP.map(({ ok, title, todo, done }) => {
              const ready = ok(readiness.data);
              return (
                <div key={title} className="grid gap-x-8 gap-y-1 border-b py-5 md:grid-cols-[18rem_7rem_1fr]">
                  <dt className="text-lg font-medium">{title}</dt>
                  <dd className={ready ? 'text-muted-foreground' : 'text-destructive'}>{ready ? 'Pronto' : 'Falta'}</dd>
                  <dd className="max-w-[70ch] text-muted-foreground">{ready ? done : todo}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>}
    </>
  );
}
