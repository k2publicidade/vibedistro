'use client';

import Link from 'next/link';
import { statusInfo } from '@/lib/release-status';
import { useCan, useCurrentUser } from '@/lib/hooks/use-current-user';
import { useReadiness } from '@/lib/hooks/use-integrations';
import { useReleases } from '@/lib/hooks/use-releases';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState } from '@/components/layout/list-states';
import { Cover } from '@/components/release/cover';
import { StatusWave } from '@/components/release/status-wave';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { ReleaseStatus } from '@/lib/types';

export default function DashboardPage() {
  const canApprove = useCan('release:approve:tenant');
  const canSubmit = useCan('release:submit:tenant');
  const platform = useCurrentUser()?.roleSlug === 'super_admin'; // a label cannot act on the distributor's setup
  const readiness = useReadiness().data;
  const { data, error, isLoading, refetch } = useReleases({ perPage: 50, sortBy: 'updatedAt', sortOrder: 'desc' });

  if (error && !data) return <ErrorState error={error} onRetry={refetch} />;
  if (isLoading || !data) return <Skeleton className="mt-4 h-[60vh] w-full" />;

  /** What this person has to do next with a release in each status. */
  const nextStep: Partial<Record<ReleaseStatus, string>> = {
    CHANGES_REQUESTED: 'Faça os ajustes e mande de novo para revisão',
    ...(canApprove && { PENDING_REVIEW: 'Revise e aprove' }),
    ...(canSubmit && { APPROVED: 'Envie para as lojas' }),
    ...(canApprove && { TAKEDOWN_REQUESTED: 'Confirme a retirada com as lojas' }),
    DRAFT: 'Termine de preencher e mande para revisão',
  };
  const order = Object.keys(nextStep);
  const waiting = data.data
    .filter((r) => nextStep[r.status])
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

  if (!data.data.length) {
    return (
      <>
        <PageHeader title="Início" />
        <EmptyState title="Lance a primeira música" description="Crie o lançamento, envie a capa e os masters. O sistema confere tudo antes de montar o pacote das lojas.">
          <Button asChild size="lg"><Link href="/releases/new">Novo lançamento</Link></Button>
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={waiting.length === 0 ? 'Tudo em dia' : waiting.length === 1 ? '1 lançamento espera você' : `${waiting.length} lançamentos esperam você`}
      >
        <Button asChild size="lg"><Link href="/releases/new">Novo lançamento</Link></Button>
      </PageHeader>

      {platform && readiness && (!readiness.dpid || !readiness.isrcPrefix || !readiness.sharedStorage) && (
        <p className="border-t py-4 text-destructive">
          A distribuidora ainda não está pronta para entregar.{' '}
          <Link href="/integrations" className="underline underline-offset-4">Ver o que falta</Link>
        </p>
      )}

      {waiting.length > 0 && (
        <ul className="border-t">
          {waiting.slice(0, 8).map((r) => (
            <li key={r.id} className="relative flex items-center gap-4 border-b py-4 transition-colors hover:bg-secondary/60 sm:gap-6">
              <Cover assetId={r.coverAssetId} title={r.title} className="w-16 sm:w-20" />
              <div className="min-w-0 flex-1">
                <Link href={`/releases/${r.id}`} className="block truncate text-xl font-semibold tracking-tight after:absolute after:inset-0 sm:text-2xl">{r.title}</Link>
                <p className="truncate text-muted-foreground">{r.artist?.stageName}</p>
              </div>
              <p className="hidden w-72 text-[15px] text-muted-foreground lg:block">{nextStep[r.status]}</p>
              <StatusWave status={r.status} className="hidden w-52 sm:inline-flex" />
            </li>
          ))}
        </ul>
      )}

      <section aria-labelledby="recent" className="pt-16">
        <div className="flex items-baseline justify-between">
          <h2 id="recent" className="text-3xl font-semibold tracking-[-0.03em]">Catálogo recente</h2>
          <Link href="/releases" className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">Ver todos</Link>
        </div>
        <ul className="-mx-5 mt-5 flex gap-5 overflow-x-auto px-5 pb-4 sm:-mx-8 sm:px-8">
          {data.data.slice(0, 12).map((r) => (
            <li key={r.id} className="w-44 flex-shrink-0 sm:w-56">
              <Link href={`/releases/${r.id}`} className="block">
                <Cover assetId={r.coverAssetId} title={r.title} className="w-full" />
                <span className="mt-3 block truncate font-medium">{r.title}</span>
                <span className="block truncate text-sm text-muted-foreground">{r.artist?.stageName}</span>
                <span className="block text-sm text-muted-foreground">{statusInfo(r.status).label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
