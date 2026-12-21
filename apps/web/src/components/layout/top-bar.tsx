'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, Menu, Search } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useCurrentUser } from '@/lib/hooks/use-current-user';
import { useLogout } from '@/lib/hooks/use-auth';
import { useUnreadCount } from '@/lib/hooks/use-notifications';
import { useGlobalSearch } from '@/lib/hooks/use-search';
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

const MAIN_NAV = [
  { href: '/releases', label: 'Lançamentos' },
  { href: '/artists', label: 'Artistas' },
  { href: '/integrations', label: 'Entregas' },
  { href: '/analytics', label: 'Streams' },
  { href: '/royalties', label: 'Royalties' },
  { href: '/tickets', label: 'Suporte' },
];

const ACCOUNT_NAV = [
  { href: '/users', label: 'Equipe' },
  { href: '/audit', label: 'Histórico de ações' },
  { href: '/settings', label: 'Configurações' },
];

export function TopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const user = useCurrentUser();
  const logout = useLogout();
  const unread = useUnreadCount().data?.unreadCount ?? 0;
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const results = useGlobalSearch(query).data;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const go = (href: string) => {
    setSearchOpen(false);
    setQuery('');
    router.push(href);
  };

  const groups = [
    { heading: 'Lançamentos', items: results?.releases?.map((r) => ({ id: r.id, text: r.title, href: `/releases/${r.id}` })) },
    { heading: 'Artistas', items: results?.artists?.map((a) => ({ id: a.id, text: a.stageName, href: '/artists' })) },
    { heading: 'Faixas', items: results?.tracks?.map((t) => ({ id: t.id, text: t.isrc ? `${t.title} (${t.isrc})` : t.title, href: t.releaseId ? `/releases/${t.releaseId}` : '/releases' })) },
    { heading: 'Suporte', items: results?.tickets?.map((t) => ({ id: t.id, text: t.subject, href: '/tickets' })) },
  ];

  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-6 px-5 sm:px-8">
        <Link href="/dashboard" aria-label="VibeDistro, início" className="flex-shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/vibe-distro-logo-360.webp" alt="VibeDistro" width={148} height={38} />
        </Link>

        <nav aria-label="Principal" className="hidden h-full flex-1 items-stretch gap-6 pl-4 lg:flex">
          {MAIN_NAV.map(({ href, label }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px flex items-center border-b-2 text-[15px] transition-colors',
                  active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={() => setSearchOpen(true)}
            aria-label="Buscar"
            className="flex h-10 items-center gap-2 rounded-full px-3 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Search className="h-4 w-4" />
            <span className="hidden xl:inline">Buscar</span>
            <kbd className="hidden font-sans text-xs opacity-70 xl:inline">Ctrl K</kbd>
          </button>
          <Link
            href="/notifications"
            aria-label={unread ? `Avisos, ${unread} não lidos` : 'Avisos'}
            className="relative flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Bell className="h-4 w-4" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-white">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger className="ml-1 hidden h-10 max-w-[14rem] items-center truncate rounded-full px-3 text-sm transition-colors hover:bg-secondary lg:flex">
              {user?.firstName || (user?.email?.split('@')[0] ?? 'Conta')}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <p className="truncate px-2 py-1.5 text-xs text-muted-foreground">{user?.email}</p>
              <DropdownMenuSeparator />
              {ACCOUNT_NAV.map(({ href, label }) => (
                <DropdownMenuItem key={href} asChild>
                  <Link href={href}>{label}</Link>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => logout.mutate()}>Sair</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger aria-label="Abrir menu" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-secondary lg:hidden">
              <Menu className="h-5 w-5" />
            </SheetTrigger>
            <SheetContent aria-describedby={undefined} className="overflow-y-auto">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              <nav aria-label="Menu" className="mt-6 flex flex-col">
                {[{ href: '/dashboard', label: 'Início' }, ...MAIN_NAV].map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMenuOpen(false)}
                    className={cn('border-b py-3 text-2xl font-semibold tracking-tight', pathname.startsWith(href) && 'text-signal')}
                  >
                    {label}
                  </Link>
                ))}
                {ACCOUNT_NAV.map(({ href, label }) => (
                  <Link key={href} href={href} onClick={() => setMenuOpen(false)} className="pt-5 text-muted-foreground">
                    {label}
                  </Link>
                ))}
                <button onClick={() => logout.mutate()} className="pt-5 text-left text-muted-foreground">Sair</button>
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      <CommandDialog open={searchOpen} onOpenChange={setSearchOpen}>
        <CommandInput placeholder="Título, artista, ISRC ou assunto" value={query} onValueChange={setQuery} />
        <CommandList>
          <CommandEmpty>{query.length < 2 ? 'Digite ao menos 2 letras.' : `Nada encontrado para “${query}”.`}</CommandEmpty>
          {groups.map(({ heading, items }) =>
            items?.length ? (
              <CommandGroup key={heading} heading={heading}>
                {items.map((item) => (
                  <CommandItem key={item.id} value={`${item.text} ${item.id}`} onSelect={() => go(item.href)}>
                    {item.text}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null,
          )}
        </CommandList>
      </CommandDialog>
    </header>
  );
}
