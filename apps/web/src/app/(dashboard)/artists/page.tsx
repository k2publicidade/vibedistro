'use client';

import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useArtists } from '@/lib/hooks/use-artists';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, ErrorState, Pagination } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Artist } from '@/lib/types';
import { ArtistSheet } from './_components/artist-sheet';

export default function ArtistsPage() {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [sheet, setSheet] = useState<{ open: boolean; artist?: Artist }>({ open: false });

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(input.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);

  const { data, isLoading, isError, error, refetch } = useArtists({ page, perPage: 20, search });
  const artists = data?.data ?? [];
  const newArtist = () => setSheet({ open: true });

  return (
    <>
      <PageHeader title="Artistas" count={data?.meta.total}>
        <Button size="lg" onClick={newArtist}>Novo artista</Button>
      </PageHeader>

      <label className="flex items-center gap-2 border-t py-3 text-sm text-muted-foreground">
        <Search className="h-4 w-4 flex-shrink-0" />
        <span className="sr-only">Buscar artistas</span>
        <input
          type="search"
          placeholder="Nome artístico ou nome legal"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          className="h-10 w-full bg-transparent text-foreground placeholder:text-muted-foreground md:w-72"
        />
      </label>

      {isError ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !isLoading && artists.length === 0 ? (
        search ? (
          <EmptyState title="Nenhum artista com esse nome">
            <Button variant="outline" onClick={() => setInput('')}>Limpar busca</Button>
          </EmptyState>
        ) : (
          <EmptyState title="Cadastre o primeiro artista" description="Todo lançamento pertence a um artista. Comece pelo nome artístico e pelo nome legal.">
            <Button onClick={newArtist}>Novo artista</Button>
          </EmptyState>
        )
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Artista</TableHead>
              <TableHead className="hidden sm:table-cell">Nome legal</TableHead>
              <TableHead className="hidden md:table-cell">E-mail</TableHead>
              <TableHead className="hidden lg:table-cell">Cidade</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 6 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={4}><Skeleton className="h-8 w-full" /></TableCell>
                  </TableRow>
                ))
              : artists.map((artist) => (
                  <TableRow key={artist.id} className="relative">
                    <TableCell>
                      <button
                        type="button"
                        aria-label={`Editar ${artist.stageName}`}
                        onClick={() => setSheet({ open: true, artist })}
                        className="py-1 text-left text-base font-medium after:absolute after:inset-0"
                      >
                        {artist.stageName}
                      </button>
                      <p className="text-muted-foreground sm:hidden">{artist.legalName}</p>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{artist.legalName}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{artist.email ?? 'Sem e-mail'}</TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">
                      {[artist.city, artist.country].filter(Boolean).join(', ') || 'Sem cidade'}
                    </TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      )}
      <Pagination meta={data?.meta} onPage={setPage} />

      <ArtistSheet
        open={sheet.open}
        artist={sheet.artist}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
      />
    </>
  );
}
