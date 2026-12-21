'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/layout/page-header';
import { ErrorState } from '@/components/layout/list-states';
import { SelectField, TextField } from '@/components/release/field';
import { useArtists, useCreateArtist } from '@/lib/hooks/use-artists';
import { useCreateRelease } from '@/lib/hooks/use-releases';
import { useReadiness } from '@/lib/hooks/use-integrations';
import { TYPE_LABELS } from '@/lib/release-status';
import type { ReleaseType } from '@/lib/types';

/** Only what it takes to open the draft; cover, masters and metadata are filled in on the release page. */
export default function NewReleasePage() {
  const router = useRouter();
  // shortcut: first 100 artists; turn the select into a search once a label passes that
  const artists = useArtists({ perPage: 100 });
  const stores = useReadiness().data?.stores;
  const createArtist = useCreateArtist();
  const createRelease = useCreateRelease();
  const [newArtist, setNewArtist] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (artists.isError) return <ErrorState error={artists.error} onRetry={artists.refetch} />;
  const options = Object.fromEntries((artists.data?.data ?? []).map((a) => [a.id, a.stageName]));
  const typeName = newArtist || !Object.keys(options).length;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const title = form.title?.trim();
    const stageName = form.stageName?.trim();
    const legalName = form.legalName?.trim();
    if (!title) return setError('Escreva o título do lançamento.');
    if (!form.artistId && !(stageName && legalName)) return setError(typeName ? 'Preencha os dois nomes do artista.' : 'Escolha o artista.');
    setError('');
    setSaving(true);
    try {
      const artistId = form.artistId || (await createArtist.mutateAsync({ stageName: stageName!, legalName: legalName! })).id;
      const release = await createRelease.mutateAsync({
        title,
        artistId,
        releaseType: form.releaseType as ReleaseType,
        dspNames: stores?.map((s) => s.id),
      });
      router.replace(`/releases/${release.id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Novo lançamento" description="Comece pelo título. Capa, faixas e o resto você preenche na página do lançamento, no seu ritmo." />
      {artists.isLoading ? (
        <Skeleton className="h-72 max-w-xl" />
      ) : (
        <form onSubmit={submit} className="max-w-xl space-y-6 border-t pt-8">
          <TextField label="Título" name="title" autoFocus maxLength={200} className="[&_input]:h-14 [&_input]:text-xl" />
          <div>
            {typeName ? (
              <div key="new" className="grid gap-6 sm:grid-cols-2">
                <TextField label="Nome artístico" name="stageName" hint="Como deve aparecer nas lojas." />
                <TextField label="Nome civil ou razão social" name="legalName" hint="Fica só no cadastro." />
              </div>
            ) : (
              <SelectField label="Artista" name="artistId" key="artistId" options={options} />
            )}
            {Object.keys(options).length > 0 && (
              <Button type="button" variant="link" className="mt-1 h-auto p-0" onClick={() => setNewArtist((v) => !v)}>
                {newArtist ? 'Escolher um artista cadastrado' : 'Cadastrar outro artista'}
              </Button>
            )}
          </div>
          <SelectField label="Tipo" name="releaseType" options={TYPE_LABELS} defaultValue="SINGLE" />
          <p role="alert" className="text-sm text-destructive empty:hidden">{error}</p>
          <Button type="submit" size="lg" disabled={saving}>{saving ? 'Criando' : 'Criar rascunho'}</Button>
        </form>
      )}
    </>
  );
}
