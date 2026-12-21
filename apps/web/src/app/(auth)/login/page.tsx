import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoginForm } from '@/components/auth/login-form';

export const metadata: Metadata = { title: 'Entrar' };

export default function LoginPage() {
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
        <h1 className="text-5xl font-semibold leading-[0.95] tracking-[-0.04em] sm:text-6xl">Entre no seu catálogo</h1>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>

      <p className="relative text-sm text-muted-foreground">
        Ainda não distribui com a gente?{' '}
        <a href="https://vibedistro.com/pt/start" className="text-foreground underline underline-offset-4">Crie sua conta</a>
      </p>
    </main>
  );
}
