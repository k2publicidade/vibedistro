'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { useArtists } from '@/lib/hooks/use-artists';
import { useUpdateRelease, type ReleaseDetail } from '@/lib/hooks/use-releases';
import { SelectField, TextField } from '@/components/release/field';
import { GENRES, LANGUAGES } from '@/components/release/options';
import { Button } from '@/components/ui/button';
import { TYPE_LABELS } from '@/lib/release-status';

/** Keeps a stored value selectable even if it is not one of our options. */
const withCurrent = (options: Record<string, string>, value: string | null) => (value && !options[value] ? { ...options, [value]: value } : options);

export function DetailsForm({ release, editable }: { release: ReleaseDetail; editable: boolean }) {
  const update = useUpdateRelease();
  const artists = useArtists({ perPage: 100 }).data?.data ?? [];
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');

  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { copyrightYear, title, ...rest } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (!title?.trim()) return setError('O título não pode ficar vazio.');
    setError('');
    update.mutate(
      {
        id: release.id,
        title: title.trim(),
        copyrightYear: copyrightYear ? Number(copyrightYear) : null,
        // An empty field clears the stored value
        ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim() || null])),
      },
      {
        onSuccess: () => {
          setDirty(false);
          toast.success('Dados salvos');
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  const markDirty = () => setDirty(true);
  const day = (iso: string | null) => iso?.slice(0, 10) ?? '';

  return (
    <section aria-labelledby="details">
      <h2 id="details" className="text-3xl font-semibold tracking-[-0.03em]">Dados</h2>
      <form onSubmit={save} onInput={markDirty} className="mt-5 border-t pt-6">
        <fieldset disabled={!editable} className="grid gap-x-6 gap-y-6 sm:grid-cols-2">
          <legend className="sr-only">Dados do lançamento</legend>
          <TextField label="Título" name="title" defaultValue={release.title} />
          <TextField label="Versão" name="version" defaultValue={release.version ?? ''} placeholder="Ao vivo, Remix" />
          <SelectField
            label="Artista principal"
            name="artistId"
            options={withCurrent(Object.fromEntries([[release.artistId, release.artist.stageName], ...artists.map((a) => [a.id, a.stageName])]), null)}
            defaultValue={release.artistId}
            onValueChange={markDirty}
            disabled={!editable}
          />
          <SelectField label="Tipo" name="releaseType" options={TYPE_LABELS} defaultValue={release.releaseType} onValueChange={markDirty} disabled={!editable} />
          <SelectField label="Gênero" name="genre" options={withCurrent(GENRES, release.genre)} defaultValue={release.genre ?? undefined} onValueChange={markDirty} disabled={!editable} />
          <TextField label="Subgênero" name="subgenre" defaultValue={release.subgenre ?? ''} />
          <SelectField label="Idioma" name="language" options={withCurrent(LANGUAGES, release.language)} defaultValue={release.language ?? undefined} onValueChange={markDirty} disabled={!editable} />
          <TextField label="UPC ou EAN" name="upc" inputMode="numeric" defaultValue={release.upc ?? ''} hint="O código de barras do lançamento, com 12 ou 13 dígitos." />
          <TextField label="Data de lançamento" name="releaseDate" type="date" defaultValue={day(release.releaseDate)} hint="Sem data, sai assim que a loja processar." />
          <TextField label="Lançado originalmente em" name="originalReleaseDate" type="date" defaultValue={day(release.originalReleaseDate)} hint="Só para relançamentos." />
          <TextField label="Dono da gravação (℗)" name="pLine" defaultValue={release.pLine ?? ''} />
          <TextField label="Dono da obra e da arte (©)" name="cLine" defaultValue={release.cLine ?? ''} />
          <TextField label="Ano dos direitos" name="copyrightYear" type="number" min={1900} max={2100} defaultValue={release.copyrightYear ?? ''} />
          <TextField label="Número de catálogo" name="catalogNumber" defaultValue={release.catalogNumber ?? ''} />
        </fieldset>
        <p role="alert" className="mt-5 text-sm text-destructive empty:hidden">{error}</p>
        {editable && (
          <div className="mt-6 flex items-center gap-4">
            <Button type="submit" disabled={!dirty || update.isPending}>Salvar dados</Button>
            {dirty && <span className="text-sm text-muted-foreground">Há mudanças não salvas</span>}
          </div>
        )}
      </form>
    </section>
  );
}
