'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessage } from '@/lib/api-client';
import { startSession } from '@/lib/session';

const schema = z.object({
  email: z.string().email('Digite um e-mail válido.'),
  password: z.string().min(8, 'A senha tem ao menos 8 caracteres.'),
});

/** Only paths of this app: "//site" and "/\site" would leave it. */
export function safeRedirect(path: string | null): string {
  return path && /^\/(?![/\\])/.test(path) ? path : '/dashboard';
}

export function LoginForm() {
  const router = useRouter();
  const redirect = safeRedirect(useSearchParams().get('redirect'));
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (data) => {
    const res = await fetch('/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).catch(() => null);
    const body = await res?.json().catch(() => undefined);
    if (!res?.ok) {
      return setError('root', { message: errorMessage(body, res?.status ?? 503) });
    }
    startSession(body);
    router.push(redirect);
  });

  return (
    <form onSubmit={onSubmit} noValidate className="mt-10 space-y-5">
      <div className="space-y-2">
        <Label htmlFor="email">E-mail</Label>
        <Input id="email" type="email" autoComplete="email" autoFocus className="h-12" aria-invalid={!!errors.email} aria-describedby="email-error" {...register('email')} />
        <p id="email-error" className="text-sm text-destructive empty:hidden">{errors.email?.message}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Senha</Label>
        <div className="relative">
          <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="h-12 pr-12" aria-invalid={!!errors.password} aria-describedby="password-error" {...register('password')} />
          <button
            type="button"
            aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <p id="password-error" className="text-sm text-destructive empty:hidden">{errors.password?.message}</p>
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">{errors.root?.message}</p>
      <Button type="submit" size="lg" disabled={isSubmitting} className="w-full">
        {isSubmitting ? 'Entrando' : 'Entrar'}
      </Button>
    </form>
  );
}
