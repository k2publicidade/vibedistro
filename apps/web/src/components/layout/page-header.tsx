import type { ReactNode } from 'react';

/** Page title with the item count set beside it, and the page's main action on the right. */
export function PageHeader({ title, count, description, children }: {
  title: string;
  count?: number;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pb-8 pt-4">
      <div className="min-w-0">
        <h1 className="flex items-start gap-2 text-4xl font-semibold leading-none tracking-[-0.035em] sm:text-6xl">
          {title}
          {count !== undefined && (
            <span className="pt-0.5 text-base font-normal tracking-normal text-muted-foreground sm:pt-1 sm:text-xl">
              <span className="sr-only">Total: </span>
              {count}
            </span>
          )}
        </h1>
        {description && <p className="mt-4 max-w-[60ch] text-base text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
