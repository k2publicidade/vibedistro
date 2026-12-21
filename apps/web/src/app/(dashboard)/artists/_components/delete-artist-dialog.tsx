'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useDeleteArtist } from '@/lib/hooks/use-artists';
import type { Artist } from '@/lib/types';

export function DeleteArtistDialog({ artist, onDeleted }: { artist: Artist; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const deleteArtist = useDeleteArtist();

  const onDelete = () =>
    deleteArtist.mutate(artist.id, {
      onSuccess: () => {
        toast.success('Artista excluído');
        setOpen(false);
        onDeleted();
      },
      onError: (error) => toast.error(`O artista não foi excluído. ${error.message}`),
    });

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost">Excluir artista</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir {artist.stageName}?</AlertDialogTitle>
          <AlertDialogDescription>
            O artista sai da lista e não pode mais receber lançamentos. Os lançamentos que já existem continuam no catálogo.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Manter artista</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleteArtist.isPending}
            onClick={(e) => {
              e.preventDefault(); // stays open until the API answers
              onDelete();
            }}
          >
            {deleteArtist.isPending ? 'Excluindo' : 'Excluir artista'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
