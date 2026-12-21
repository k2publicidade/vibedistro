'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { uploadAsset } from '@/lib/hooks/use-assets';
import { useDeleteTrack, useUpdateTrack } from '@/lib/hooks/use-tracks';
import type { ReleaseDetailTrack } from '@/lib/hooks/use-releases';
import { ConfirmButton } from '@/components/layout/confirm-button';
import { SelectField, TextField } from '@/components/release/field';
import { CREDIT_ROLES, LANGUAGES } from '@/components/release/options';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';

export function TrackSheet({ track, onClose }: { track: ReleaseDetailTrack | undefined; onClose: () => void }) {
  return (
    <Sheet open={!!track} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetTitle className="text-2xl">Editar faixa</SheetTitle>
        <SheetDescription className="sr-only">Título, créditos e master da faixa.</SheetDescription>
        {track && <TrackForm key={track.id} track={track} onClose={onClose} />}
      </SheetContent>
    </Sheet>
  );
}

function TrackForm({ track, onClose }: { track: ReleaseDetailTrack; onClose: () => void }) {
  const update = useUpdateTrack();
  const remove = useDeleteTrack();
  const [credits, setCredits] = useState(track.contributors.map(({ name, role }) => ({ name, role })));
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState('');

  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { title, version, isrc, language, explicit } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (!title?.trim()) return setError('O título não pode ficar vazio.');
    setError('');
    update.mutate(
      {
        id: track.id,
        title: title.trim(),
        version: version?.trim() || null,
        isrc: isrc?.trim() || null,
        language: language || null,
        explicit: explicit === 'on',
        contributors: credits.filter((c) => c.name.trim()),
      },
      {
        onSuccess: () => {
          toast.success('Faixa salva');
          onClose();
        },
        onError: (err) => setError(err.message),
      },
    );
  };

  const changeMaster = async (file: File | undefined) => {
    if (!file) return;
    setProgress(0);
    setError('');
    try {
      const { id: audioAssetId } = await uploadAsset(file, 'AUDIO', setProgress);
      await update.mutateAsync({ id: track.id, audioAssetId });
      toast.success('Master trocado');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setProgress(undefined);
    }
  };

  const setCredit = (index: number, patch: Partial<(typeof credits)[number]>) =>
    setCredits((all) => all.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  return (
    <form onSubmit={save} className="mt-6 space-y-6">
      <TextField label="Título" name="title" defaultValue={track.title} />
      <TextField label="Versão" name="version" defaultValue={track.version ?? ''} placeholder="Ao vivo, Remix" />
      <TextField label="ISRC" name="isrc" defaultValue={track.isrc ?? ''} placeholder="BRXXX2600001" hint="Se a gravação já saiu antes, use o ISRC original." />
      <SelectField label="Idioma" name="language" options={LANGUAGES} defaultValue={track.language ?? undefined} />
      <div className="flex items-center justify-between">
        <Label htmlFor="explicit">Letra explícita</Label>
        <Switch id="explicit" name="explicit" defaultChecked={track.explicit} />
      </div>

      <fieldset className="border-t pt-5">
        <legend className="float-left text-lg font-semibold">Créditos</legend>
        <div className="clear-both space-y-2 pt-3">
          {credits.map((credit, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={`Nome do crédito ${i + 1}`} value={credit.name} onChange={(e) => setCredit(i, { name: e.target.value })} />
              <Select value={credit.role} onValueChange={(role) => setCredit(i, { role })}>
                <SelectTrigger aria-label={`Função do crédito ${i + 1}`} className="w-44 flex-shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries({ ...CREDIT_ROLES, ...(CREDIT_ROLES[credit.role] ? {} : { [credit.role]: credit.role }) }).map(([value, text]) => (
                    <SelectItem key={value} value={value}>{text}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remover crédito ${i + 1}`} onClick={() => setCredits((all) => all.filter((_, j) => j !== i))}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setCredits((all) => [...all, { name: '', role: 'COMPOSER' }])}>Adicionar crédito</Button>
        </div>
      </fieldset>

      <div className="border-t pt-5">
        <p className="text-lg font-semibold">Master</p>
        <p className="mt-1 break-all text-sm text-muted-foreground">{progress === undefined ? track.audio?.filename ?? 'Nenhum arquivo' : `Enviando, ${progress}%`}</p>
        <Button asChild variant="outline" size="sm" className="mt-3">
          <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
            {track.audio ? 'Trocar master' : 'Enviar master'}
            <input type="file" accept=".wav,.flac,audio/wav,audio/flac" className="sr-only" disabled={progress !== undefined} onChange={(e) => changeMaster(e.target.files?.[0])} />
          </label>
        </Button>
      </div>

      <p role="alert" className="text-sm text-destructive empty:hidden">{error}</p>
      <div className="flex items-center justify-between border-t pt-5">
        <Button type="submit" disabled={update.isPending || progress !== undefined}>Salvar faixa</Button>
        <ConfirmButton
          type="button"
          variant="link"
          className="text-muted-foreground"
          title={`Excluir ${track.title}?`}
          description="A faixa e os créditos dela saem do lançamento. Isso não pode ser desfeito."
          confirmLabel="Excluir faixa"
          onConfirm={() =>
            remove.mutate(track.id, {
              onSuccess: () => {
                toast.success('Faixa excluída');
                onClose();
              },
              onError: (err) => setError(err.message),
            })
          }
        >
          Excluir faixa
        </ConfirmButton>
      </div>
    </form>
  );
}
