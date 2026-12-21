'use client';

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/format';
import { STAGES, TYPE_LABELS, statusInfo } from '@/lib/release-status';
import { useCan } from '@/lib/hooks/use-current-user';
import { uploadAsset } from '@/lib/hooks/use-assets';
import { useReadiness } from '@/lib/hooks/use-integrations';
import { useDeleteRelease, useRelease, useUpdateRelease } from '@/lib/hooks/use-releases';
import { ErrorState } from '@/components/layout/list-states';
import { ConfirmButton } from '@/components/layout/confirm-button';
import { Cover } from '@/components/release/cover';
import { DeliveryLine } from '@/components/release/delivery-line';
import { Wave } from '@/components/release/status-wave';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { DetailsForm } from './details-form';
import { StatusActions } from './status-actions';
import { Tracks } from './tracks';

export default function ReleasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const canUpdate = useCan('release:update:tenant');
  const canApprove = useCan('release:approve:tenant');
  const canDelete = useCan('release:delete:tenant');
  const { data: release, error, refetch } = useRelease(id, {
    // While the worker prepares the package, the page follows it
    refetchInterval: ({ state }) => (state.data?.status === 'SUBMITTED' ? 5_000 : false),
  });
  const update = useUpdateRelease();
  const remove = useDeleteRelease();
  const stores = useReadiness().data?.stores ?? [];
  const [coverProgress, setCoverProgress] = useState<number>();

  if (error && !release) return <ErrorState error={error} onRetry={refetch} />;
  if (!release) return <Skeleton className="mt-4 h-[60vh] w-full" />;

  const { status, problems } = release;
  const { label, stage, alert } = statusInfo(status);
  const editable = canUpdate && (status === 'DRAFT' || status === 'CHANGES_REQUESTED' || (status === 'PENDING_REVIEW' && canApprove));
  const preparing = stage < 3 && stage >= 0;
  const lastNote = release.history.find((h) => h.status === status)?.note;
  const selected = release.dspProfiles.filter((d) => d.enabled).map((d) => d.dspName);

  const changeCover = async (file: File | undefined) => {
    if (!file) return;
    setCoverProgress(0);
    try {
      const { id: coverAssetId } = await uploadAsset(file, 'COVER_ART', setCoverProgress);
      await update.mutateAsync({ id, coverAssetId });
      toast.success('Capa salva');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCoverProgress(undefined);
    }
  };

  const toggleStore = (store: string, on: boolean) =>
    update.mutate(
      { id, dspNames: on ? [...selected, store] : selected.filter((s) => s !== store) },
      { onError: (err) => toast.error(err.message) },
    );

  return (
    <>
      <header className="grid gap-8 pb-12 pt-4 md:grid-cols-[minmax(220px,360px)_1fr] lg:gap-14">
        <div className="max-w-[360px]">
          <div className="relative">
            <Cover assetId={release.coverAssetId} title={release.title} className="w-full" />
            {editable && (
              <label
                className={cn(
                  'absolute inset-0 flex cursor-pointer items-end p-4 text-sm font-medium transition-opacity focus-within:opacity-100 focus-within:ring-2 focus-within:ring-ring hover:opacity-100',
                  release.coverAssetId && coverProgress === undefined && 'bg-black/60 opacity-0',
                )}
              >
                {coverProgress === undefined ? (release.coverAssetId ? 'Trocar capa' : 'Enviar capa') : `Enviando capa, ${coverProgress}%`}
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  className="sr-only"
                  disabled={coverProgress !== undefined}
                  onChange={(e) => {
                    changeCover(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
          {editable && <p className="mt-2 text-xs text-muted-foreground">JPEG ou PNG quadrado, de 3000 a 10000 px, RGB.</p>}
        </div>

        <div className="flex min-w-0 flex-col">
          <h1 className="text-balance break-words text-4xl font-semibold leading-[0.95] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
            {release.title}
            {release.version && <span className="text-muted-foreground"> ({release.version})</span>}
          </h1>
          <p className="mt-4 text-xl">{release.artist.stageName}</p>
          <p className="mt-1 text-muted-foreground">
            {TYPE_LABELS[release.releaseType]}
            {release.releaseDate ? `, sai em ${formatDate(release.releaseDate)}` : ', sem data de lançamento'}
          </p>

          <div className="mt-10 md:mt-auto md:pt-10">
            <Wave stage={stage} className="w-full max-w-[560px]" />
            <ol aria-label="Etapas do lançamento" className="mt-3 hidden max-w-[560px] grid-cols-6 text-[13px] sm:grid">
              {STAGES.map((s, i) => (
                <li key={s.status} aria-current={i === stage ? 'step' : undefined} className={cn(i === stage ? 'font-medium' : 'text-muted-foreground')}>
                  {s.label}
                </li>
              ))}
            </ol>
            {(alert || stage < 0) && <p className={cn('mt-3 text-lg', alert && 'text-destructive')}>{label}</p>}
            {!alert && stage >= 0 && <p className="mt-3 font-medium sm:hidden">{label}</p>}
            {lastNote && <p className="mt-2 max-w-[60ch] whitespace-pre-line text-muted-foreground">{lastNote}</p>}
          </div>
        </div>
      </header>

      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-16 max-lg:order-2">
          <Tracks release={release} editable={editable} />
          <DetailsForm release={release} editable={editable} />
        </div>

        <aside className="max-lg:order-1 lg:sticky lg:top-24 lg:self-start">
          <section className="border-t pt-5">
            {preparing && problems.length > 0 ? (
              <>
                <h2 className="text-xl font-semibold tracking-tight">Antes de distribuir</h2>
                <ul className="mt-3 space-y-1.5 text-[15px]">
                  {problems.map((p) => <li key={p} className="text-destructive">{p}</li>)}
                </ul>
              </>
            ) : preparing ? (
              <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
                <Check className="h-5 w-5 text-signal" aria-hidden /> Tudo preenchido
              </h2>
            ) : (
              <h2 className="text-xl font-semibold tracking-tight">Entrega</h2>
            )}
            <StatusActions release={release} />
          </section>

          <section className="mt-8 border-t pt-5">
            <h2 className="text-xl font-semibold tracking-tight">Lojas</h2>
            <ul className="mt-3">
              {stores.map((store) => {
                const delivery = release.deliveries.find((d) => d.provider === `ddex:${store.id}`);
                return (
                  <li key={store.id} className="py-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor={`store-${store.id}`} className="text-base font-normal">{store.name}</Label>
                      <Switch
                        id={`store-${store.id}`}
                        checked={selected.includes(store.id)}
                        disabled={!editable || update.isPending}
                        onCheckedChange={(on) => toggleStore(store.id, on)}
                      />
                    </div>
                    {delivery && <DeliveryLine delivery={delivery} filename={`${release.upc}.xml`} className="mt-1" />}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Outras lojas aparecem aqui conforme cada contrato de entrega é fechado.</p>
          </section>

          {release.history.length > 0 && (
            <section className="mt-8 border-t pt-5">
              <h2 className="text-xl font-semibold tracking-tight">Histórico</h2>
              <ol className="mt-3 space-y-3 text-sm">
                {release.history.map((h) => (
                  <li key={h.id}>
                    {statusInfo(h.status).label}
                    <span className="block text-muted-foreground">{formatDateTime(h.createdAt)}{h.actor && `, por ${h.actor}`}</span>
                    {h.note && <span className="block">{h.note}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {canDelete && preparing && (
            <ConfirmButton
              variant="link"
              className="mt-8 h-auto p-0 text-muted-foreground"
              title={`Excluir ${release.title}?`}
              description="O lançamento sai do catálogo com as faixas dele."
              confirmLabel="Excluir lançamento"
              onConfirm={() =>
                remove.mutate(id, {
                  onSuccess: () => {
                    toast.success('Lançamento excluído');
                    router.replace('/releases');
                  },
                  onError: (err) => toast.error(err.message),
                })
              }
            >
              Excluir lançamento
            </ConfirmButton>
          )}
        </aside>
      </div>
    </>
  );
}
