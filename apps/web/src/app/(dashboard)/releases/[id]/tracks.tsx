'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowDown, ArrowUp, Pause, Play } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDuration } from '@/lib/format';
import { fetchAssetUrl, uploadAsset } from '@/lib/hooks/use-assets';
import { useCreateTrack } from '@/lib/hooks/use-tracks';
import { useReorderTracks, type ReleaseDetail, type ReleaseDetailTrack } from '@/lib/hooks/use-releases';
import { Button } from '@/components/ui/button';
import { TrackSheet } from './track-sheet';

const MASTER_TYPES = '.wav,.flac,audio/wav,audio/flac';

/** "01 - Minha_Musica.wav" becomes "Minha Musica". A title that is only a number stays as it is. */
export function titleFromFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  return base.replace(/^\d{1,3}\s*[-.)]\s*|^0\d\s+/, '').trim() || base;
}

export function Tracks({ release, editable }: { release: ReleaseDetail; editable: boolean }) {
  const createTrack = useCreateTrack();
  const reorder = useReorderTracks();
  const [uploads, setUploads] = useState<{ name: string; progress: number; error?: string }[]>([]);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<string>();
  const player = usePlayer();
  const uploading = uploads.some((u) => !u.error);

  const addFiles = async (files: File[]) => {
    if (!files.length || uploading) return;
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    setUploads(files.map((f) => ({ name: f.name, progress: 0 })));
    const failed: typeof uploads = [];
    // One at a time, so the tracks keep the order of the files
    for (const file of files) {
      const patch = (progress: number) => setUploads((all) => all.map((u) => (u.name === file.name ? { ...u, progress } : u)));
      try {
        const { id: audioAssetId } = await uploadAsset(file, 'AUDIO', patch);
        await createTrack.mutateAsync({
          title: titleFromFilename(file.name),
          releaseId: release.id,
          audioAssetId,
          language: release.language ?? undefined,
        });
      } catch (err) {
        failed.push({ name: file.name, progress: 0, error: (err as Error).message });
      }
      setUploads((all) => all.filter((u) => u.name !== file.name));
    }
    setUploads(failed);
    const added = files.length - failed.length;
    if (added) toast.success(added === 1 ? 'Faixa adicionada' : `${added} faixas adicionadas`);
  };

  const move = (index: number, by: number) => {
    const ids = release.tracks.map((t) => t.id);
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    reorder.mutate({ id: release.id, trackIds: ids }, { onError: (err) => toast.error(err.message) });
  };

  return (
    <section
      aria-labelledby="tracks"
      onDragOver={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragging(false);
        addFiles([...e.dataTransfer.files]);
      }}
      className={cn('outline-offset-8', dragging && 'outline-dashed outline-2 outline-primary')}
    >
      <div className="flex items-end justify-between gap-4">
        <h2 id="tracks" className="flex items-start gap-1.5 text-3xl font-semibold tracking-[-0.03em]">
          Faixas
          <span className="text-sm font-normal tracking-normal text-muted-foreground">{release.tracks.length}</span>
        </h2>
        {editable && (
          <Button asChild variant={release.tracks.length ? 'outline' : 'default'}>
            <label className={cn('cursor-pointer focus-within:ring-2 focus-within:ring-ring', uploading && 'pointer-events-none opacity-50')}>
              Enviar masters
              <input
                type="file"
                multiple
                accept={MASTER_TYPES}
                className="sr-only"
                disabled={uploading}
                onChange={(e) => {
                  addFiles([...(e.target.files ?? [])]);
                  e.target.value = '';
                }}
              />
            </label>
          </Button>
        )}
      </div>

      <ol className="mt-5 border-t">
        {release.tracks.map((track, i) => (
          <li key={track.id} className="flex items-center gap-3 border-b py-3 sm:gap-4">
            <span className="w-6 text-right tabular-nums text-muted-foreground">{i + 1}</span>
            <button
              onClick={() => track.audio && player.toggle(track.audio.id)}
              disabled={!track.audio}
              aria-label={player.playing === track.audio?.id ? `Pausar ${track.title}` : `Ouvir ${track.title}`}
              className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-secondary transition-colors hover:bg-primary hover:text-white disabled:opacity-40"
            >
              {player.playing && player.playing === track.audio?.id ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {trackTitle(track)}
                {track.explicit && <span className="font-normal text-muted-foreground"> explícita</span>}
              </p>
              <p className={cn('truncate text-sm', track.isrc ? 'text-muted-foreground' : 'text-destructive')}>{track.isrc ?? 'Sem ISRC'}</p>
            </div>
            <span className="hidden text-sm text-muted-foreground md:block">
              {track.audio && `${track.audio.format} ${track.audio.bitDepth} bits, ${(track.audio.sampleRate / 1000).toLocaleString('pt-BR')} kHz`}
            </span>
            <span className="w-10 text-right text-sm tabular-nums text-muted-foreground">{formatDuration(track.durationMs)}</span>
            {editable && (
              <>
                {release.tracks.length > 1 && (
                  <span className="hidden sm:flex">
                    <Button variant="ghost" size="icon" aria-label={`Subir ${track.title}`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Descer ${track.title}`} disabled={i === release.tracks.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                  </span>
                )}
                <Button variant="outline" size="sm" aria-label={`Editar ${track.title}`} onClick={() => setEditing(track.id)}>Editar</Button>
              </>
            )}
          </li>
        ))}

        {uploads.map((u) => (
          <li key={u.name} className="relative flex items-center justify-between gap-4 border-b py-4" role={u.error ? 'alert' : undefined}>
            <span className="min-w-0 truncate">{u.name}</span>
            <span className={cn('text-sm tabular-nums', u.error ? 'text-destructive' : 'whitespace-nowrap text-muted-foreground')}>
              {u.error ?? (u.progress === 100 ? 'Conferindo o áudio' : u.progress ? `${u.progress}%` : 'Na fila')}
            </span>
            {!u.error && <span aria-hidden className="absolute bottom-0 left-0 h-0.5 bg-primary transition-[width]" style={{ width: `${u.progress}%` }} />}
          </li>
        ))}

        {release.tracks.length === 0 && uploads.length === 0 && (
          <li className="border-b py-10 text-muted-foreground">
            {editable
              ? 'Arraste os masters para cá, um ou vários de uma vez. WAV ou FLAC estéreo, 16 ou 24 bits, a partir de 44,1 kHz.'
              : 'Nenhuma faixa neste lançamento.'}
          </li>
        )}
      </ol>

      <TrackSheet track={release.tracks.find((t) => t.id === editing)} onClose={() => setEditing(undefined)} />
    </section>
  );
}

function trackTitle(t: ReleaseDetailTrack): string {
  const feat = t.contributors.filter((c) => c.role === 'FEATURING_ARTIST').map((c) => c.name);
  return `${t.title}${t.version ? ` (${t.version})` : ''}${feat.length ? ` part. ${feat.join(', ')}` : ''}`;
}

/** Plays one master at a time; the file is only downloaded when someone presses play. */
function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const wanted = useRef<string>(undefined);
  const [playing, setPlaying] = useState<string>();

  const stop = () => {
    wanted.current = undefined;
    audio.current?.pause();
    if (audio.current?.src) URL.revokeObjectURL(audio.current.src);
    audio.current = null;
    setPlaying(undefined);
  };
  useEffect(() => stop, []);

  const toggle = async (assetId: string) => {
    const wasPlaying = wanted.current === assetId;
    stop();
    if (wasPlaying) return;
    wanted.current = assetId;
    setPlaying(assetId);
    try {
      const url = await fetchAssetUrl(`/assets/${assetId}/file`);
      if (wanted.current !== assetId) return URL.revokeObjectURL(url); // another track was chosen meanwhile
      audio.current = new Audio(url);
      audio.current.onended = stop;
      await audio.current.play();
    } catch (err) {
      if (wanted.current !== assetId) return;
      stop();
      toast.error((err as Error).message);
    }
  };
  return { playing, toggle };
}
