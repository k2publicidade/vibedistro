'use client';

import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { useInviteUser, useRoles } from '@/lib/hooks/use-users';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

interface RoleOption {
  id: string;
  name: string;
  slug: string;
}

const ROLE_NAMES: Record<string, string> = {
  super_admin: 'Administração VibeDistro',
  label_owner: 'Responsável pelo selo',
  catalog_manager: 'Gestão de catálogo',
  artist: 'Artista',
};

/** Roles created by a tenant keep the name they were given. */
export const roleName = (role: { slug: string; name: string }) => ROLE_NAMES[role.slug] ?? role.name;

const inviteLink = (token: string) => `${location.origin}/register?convite=${token}`;

export async function copyInviteLink(token: string) {
  try {
    await navigator.clipboard.writeText(inviteLink(token));
    toast.success('Link copiado');
  } catch {
    toast.error(`O navegador não deixou copiar. O link é ${inviteLink(token)}`);
  }
}

const schema = z.object({
  email: z.string().trim().email('Digite um e-mail válido.'),
  roleId: z.string().min(1, 'Escolha um perfil.'),
});

export function InviteSheet({ open, onOpenChange, roles }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: RoleOption[] | undefined;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-md">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="text-2xl tracking-tight">Convidar pessoa</SheetTitle>
          <SheetDescription>
            A VibeDistro não envia e-mail de convite. Você cria o link aqui e manda para a pessoa. Ele vale por 7 dias.
          </SheetDescription>
        </SheetHeader>
        <InviteForm roles={roles} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** Mounted each time the sheet opens, so the last invite does not stay on screen. */
function InviteForm({ roles, onDone }: { roles: RoleOption[] | undefined; onDone: () => void }) {
  const invite = useInviteUser();
  const rolesError = useRoles().error; // `roles` comes from this same query; opening the sheet asks again after a failure
  const { register, control, handleSubmit, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', roleId: '' },
  });

  const { token, email } = invite.data ?? {};
  if (token) {
    return (
      <div className="mt-8 space-y-5">
        <div className="space-y-2">
          <Label htmlFor="invite-link">Link para {email}</Label>
          <Input id="invite-link" readOnly value={inviteLink(token)} onFocus={(e) => e.target.select()} />
          <p className="text-sm text-muted-foreground">Mande só para essa pessoa: quem tem o link e sabe o e-mail consegue criar a conta.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button autoFocus onClick={() => copyInviteLink(token)}>Copiar link</Button>
          <Button variant="outline" onClick={onDone}>Fechar</Button>
        </div>
      </div>
    );
  }

  const onSubmit = handleSubmit((values) => invite.mutate(values, { onSuccess: () => toast.success('Convite criado') }));

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
      <div className="space-y-2">
        <Label htmlFor="invite-email">E-mail da pessoa</Label>
        <Input id="invite-email" type="email" autoComplete="off" aria-invalid={!!errors.email} aria-describedby="invite-email-error" {...register('email')} />
        <p id="invite-email-error" className="text-sm text-destructive empty:hidden">{errors.email?.message}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="invite-role">Perfil</Label>
        <Controller
          control={control}
          name="roleId"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange} disabled={!roles}>
              <SelectTrigger ref={field.ref} id="invite-role" aria-invalid={!!errors.roleId} aria-describedby="invite-role-error">
                <SelectValue placeholder={roles ? 'Escolha um perfil' : 'Carregando perfis'} />
              </SelectTrigger>
              <SelectContent>
                {roles?.map((r) => <SelectItem key={r.id} value={r.id}>{roleName(r)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        />
        <p id="invite-role-error" className="text-sm text-destructive empty:hidden">{errors.roleId?.message ?? (rolesError && `Os perfis não carregaram. ${rolesError.message}`)}</p>
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">{invite.error?.message}</p>
      <Button type="submit" disabled={invite.isPending}>{invite.isPending ? 'Criando' : 'Criar convite'}</Button>
    </form>
  );
}
