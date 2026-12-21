import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { PaginatedResponse } from '@/lib/types';

export function EmptyState({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="border-y py-16">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-2 max-w-[56ch] text-muted-foreground">{description}</p>}
      {children && <div className="mt-6">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error | null; onRetry: () => void }) {
  return (
    <div role="alert" className="border-y py-16">
      <h2 className="text-2xl font-semibold tracking-tight text-destructive">Não deu para carregar</h2>
      <p className="mt-2 max-w-[56ch] text-muted-foreground">{error?.message}</p>
      <Button variant="outline" className="mt-6" onClick={onRetry}>Tentar de novo</Button>
    </div>
  );
}

export function Pagination({ meta, onPage }: { meta: PaginatedResponse<unknown>['meta'] | undefined; onPage: (page: number) => void }) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <nav aria-label="Páginas" className="flex items-center justify-between py-5 text-sm text-muted-foreground">
      <span>Página {meta.page} de {meta.totalPages}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Anterior</Button>
        <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>Próxima</Button>
      </div>
    </nav>
  );
}
