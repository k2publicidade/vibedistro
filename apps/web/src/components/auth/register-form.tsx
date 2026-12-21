'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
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
  firstName: z.string().trim().min(1, 'Digite o seu nome.'),
  lastName: z.string().trim().min(1, 'Digite o seu sobrenome.'),
  email: z.string().trim().email('Digite um e-mail válido.'),
  password: z.string().min(8, 'A senha precisa de ao menos 8 caracteres.').max(72, 'A senha pode ter até 72 caracteres.'),
});

export function RegisterForm({ inviteToken }: { inviteToken: string }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: '', lastName: '', email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (data) => {
    const res = await fetch('/api/v1/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, inviteToken }),
    }).catch(() => null);
    const body = await res?.json().catch(() => undefined);
    if (!res?.ok) return setError('root', { message: errorMessage(body, res?.status ?? 503) });
    startSession(body);
    router.push('/dashboard');
  });

  const field = (name: keyof z.infer<typeof schema>) => ({
    id: name,
    'aria-invalid': !!errors[name],
    'aria-describedby': `${name}-error`,
    ...register(name),
  });
  const error = (name: keyof z.infer<typeof schema>) => (
    <p id={`${name}-error`} className="text-sm text-destructive empty:hidden">{errors[name]?.message}</p>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="mt-10 space-y-5">
      <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="firstName">Nome</Label>
          <Input autoComplete="given-name" autoFocus className="h-12" {...field('firstName')} />
          {error('firstName')}
        </div>
        <div className="space-y-2">
          <Label htmlFor="lastName">Sobrenome</Label>
          <Input autoComplete="family-name" className="h-12" {...field('lastName')} />
          {error('lastName')}
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">E-mail que recebeu o convite</Label>
        <Input type="email" autoComplete="email" className="h-12" {...field('email')} />
        {error('email')}
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Senha, com 8 caracteres ou mais</Label>
        <div className="relative">
          <Input type={showPassword ? 'text' : 'password'} autoComplete="new-password" className="h-12 pr-12" {...field('password')} />
          <button
            type="button"
            aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {error('password')}
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">{errors.root?.message}</p>
      <Button type="submit" size="lg" disabled={isSubmitting} className="w-full">
        {isSubmitting ? 'Criando conta' : 'Criar conta'}
      </Button>
    </form>
  );
}
