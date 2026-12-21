import type { Metadata } from 'next';
import Link from 'next/link';
import { RegisterForm } from '@/components/auth/register-form';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = { title: 'Criar conta' };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ convite?: string | string[] }> }) {
  const { convite } = await searchParams;
  const token = typeof convite === 'string' ? convite : '';

  return (
    <main className="relative grid min-h-screen content-between overflow-hidden px-5 py-8 sm:px-10 sm:py-10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/onda.svg"
        alt=""
        className="pointer-events-none absolute left-[38%] top-1/2 hidden w-[92vw] max-w-none -translate-y-1/2 lg:block"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vibe-distro-logo-720.webp" alt="VibeDistro" width={234} height={60} className="relative" />

      <div className="relative w-full max-w-[400px] py-12">
        {token ? (
          <>
            <h1 className="text-5xl font-semibold leading-[0.95] tracking-[-0.04em] sm:text-6xl">Aceite o convite</h1>
            <RegisterForm inviteToken={token} />
          </>
        ) : (
          <>
            <h1 className="text-5xl font-semibold leading-[0.95] tracking-[-0.04em] sm:text-6xl">Falta o convite</h1>
            <p className="mt-6 text-muted-foreground">
              Para entrar em uma equipe, abra o link de convite que você recebeu. Para distribuir a sua música, comece pelo nosso site.
            </p>
            <Button asChild size="lg" className="mt-8">
              <a href="https://vibedistro.com/pt/start">Criar conta no site</a>
            </Button>
          </>
        )}
      </div>

      <p className="relative text-sm text-muted-foreground">
        Já tem conta?{' '}
        <Link href="/login" className="text-foreground underline underline-offset-4">Entre</Link>
      </p>
    </main>
  );
}
