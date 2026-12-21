'use client';

import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { z } from 'zod';
import { useCreateTicket } from '@/lib/hooks/use-tickets';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { PRIORITY } from './labels';

const schema = z.object({
  subject: z.string().trim().min(1, 'Escreva o assunto do chamado.'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  description: z.string().trim().min(1, 'Descreva o que aconteceu.'),
});

export function NewTicketSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const createTicket = useCreateTicket();
  const { register, control, handleSubmit, setError, reset, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { subject: '', priority: 'MEDIUM', description: '' },
  });

  const onSubmit = handleSubmit(async (data) => {
    try {
      await createTicket.mutateAsync(data);
      toast.success('Chamado aberto');
      reset();
      onOpenChange(false);
    } catch (e) {
      setError('root', { message: `O chamado não foi aberto. ${(e as Error).message}` });
    }
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="text-2xl tracking-tight">Abrir chamado</SheetTitle>
          <SheetDescription>Conte o que aconteceu. A resposta chega nesta mesma página.</SheetDescription>
        </SheetHeader>
        <form onSubmit={onSubmit} noValidate className="mt-8 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="subject">Assunto</Label>
            <Input id="subject" aria-invalid={!!errors.subject} aria-describedby="subject-error" {...register('subject')} />
            <p id="subject-error" className="text-sm text-destructive empty:hidden">{errors.subject?.message}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="priority">Prioridade</Label>
            <Controller
              control={control}
              name="priority"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="priority" ref={field.ref}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(PRIORITY).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description">O que aconteceu</Label>
            <Textarea id="description" rows={7} aria-invalid={!!errors.description} aria-describedby="description-hint description-error" {...register('description')} />
            <p id="description-hint" className="text-sm text-muted-foreground">Se for sobre um lançamento, inclua o título ou o UPC.</p>
            <p id="description-error" className="text-sm text-destructive empty:hidden">{errors.description?.message}</p>
          </div>
          <p role="alert" className="text-sm text-destructive empty:hidden">{errors.root?.message}</p>
          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Abrindo' : 'Abrir chamado'}</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
