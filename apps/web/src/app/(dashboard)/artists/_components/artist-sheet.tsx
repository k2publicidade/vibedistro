'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCreateArtist, useUpdateArtist } from '@/lib/hooks/use-artists';
import type { Artist } from '@/lib/types';
import { DeleteArtistDialog } from './delete-artist-dialog';

// An empty field is sent as null, so clearing it also clears what was saved
const orNull = (value: string) => value || null;
const optional = z.string().trim().transform(orNull);

const schema = z.object({
  stageName: z.string().trim().min(1, 'Digite o nome artístico.').max(200, 'Use até 200 caracteres.'),
  legalName: z.string().trim().min(1, 'Digite o nome legal.').max(200, 'Use até 200 caracteres.'),
  email: z.string().trim().email('Digite um e-mail válido.').or(z.literal('')).transform(orNull),
  phone: optional,
  city: optional,
  country: optional,
  bio: z.string().trim().max(2000, 'Use até 2.000 caracteres.').transform(orNull),
  spotifyId: optional,
  appleMusicId: optional,
  instagramHandle: optional,
  websiteUrl: z.string().trim().url('Cole o endereço completo, com https://').or(z.literal('')).transform(orNull),
});

const FIELDS: { name: keyof z.input<typeof schema>; label: string; type?: string; half?: boolean }[] = [
  { name: 'stageName', label: 'Nome artístico' },
  { name: 'legalName', label: 'Nome legal' },
  { name: 'email', label: 'E-mail', type: 'email', half: true },
  { name: 'phone', label: 'Telefone', type: 'tel', half: true },
  { name: 'city', label: 'Cidade', half: true },
  { name: 'country', label: 'País', half: true },
  { name: 'bio', label: 'Biografia' },
  { name: 'spotifyId', label: 'ID do artista no Spotify', half: true },
  { name: 'appleMusicId', label: 'ID do artista no Apple Music', half: true },
  { name: 'instagramHandle', label: 'Instagram', half: true },
  { name: 'websiteUrl', label: 'Site', type: 'url', half: true },
];

export function ArtistSheet({ open, onOpenChange, artist }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  artist?: Artist;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="text-2xl tracking-tight">{artist?.stageName ?? 'Novo artista'}</SheetTitle>
          <SheetDescription>Só os dois nomes são obrigatórios.</SheetDescription>
        </SheetHeader>
        <ArtistForm artist={artist} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** Mounted each time the sheet opens, so it always starts from the saved values. */
function ArtistForm({ artist, onDone }: { artist?: Artist; onDone: () => void }) {
  const createArtist = useCreateArtist();
  const updateArtist = useUpdateArtist();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<
    z.input<typeof schema>, unknown, z.output<typeof schema>
  >({
    resolver: zodResolver(schema),
    defaultValues: Object.fromEntries(FIELDS.map(({ name }) => [name, artist?.[name] ?? ''])),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (artist) await updateArtist.mutateAsync({ id: artist.id, ...values });
      else await createArtist.mutateAsync(values);
      toast.success('Artista salvo');
      onDone();
    } catch (error) {
      toast.error(`O artista não foi salvo. ${(error as Error).message}`);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 grid grid-cols-2 gap-x-4 gap-y-5">
      {FIELDS.map(({ name, label, type, half }) => {
        const props = {
          id: name,
          'aria-invalid': !!errors[name],
          'aria-describedby': `${name}-error`,
          ...register(name),
        };
        return (
          <div key={name} className={half ? 'col-span-2 space-y-2 sm:col-span-1' : 'col-span-2 space-y-2'}>
            <Label htmlFor={name}>{label}</Label>
            {name === 'bio' ? <Textarea rows={4} {...props} /> : <Input type={type} {...props} />}
            <p id={`${name}-error`} className="text-sm text-destructive empty:hidden">{errors[name]?.message}</p>
          </div>
        );
      })}
      <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 pt-3">
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Salvando' : 'Salvar artista'}</Button>
        {artist && <DeleteArtistDialog artist={artist} onDeleted={onDone} />}
      </div>
    </form>
  );
}
