'use client';

import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/cn';
import { fetchAssetUrl } from '@/lib/hooks/use-assets';

/** Cover art. The file needs our bearer token, so it is fetched and shown as an object URL. */
export function Cover({ assetId, title, className }: { assetId: string | null | undefined; title: string; className?: string }) {
  const { data: src } = useQuery({
    queryKey: ['asset-thumbnail', assetId],
    queryFn: () => fetchAssetUrl(`/assets/${assetId}/thumbnail`),
    enabled: !!assetId,
    staleTime: Infinity,
    gcTime: Infinity, // the object URL stays valid for as long as the page lives
    retry: false,
  });

  return (
    <span className={cn('relative block aspect-square flex-shrink-0 overflow-hidden rounded-sm bg-secondary', className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={`Capa de ${title}`} className="h-full w-full object-cover" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/brand/onda.svg" alt="" className="absolute inset-0 m-auto w-3/5 opacity-20 grayscale" />
      )}
    </span>
  );
}
