'use client';

import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { useCan } from '@/lib/hooks/use-current-user';
import { useAddTicketMessage, useTicket, useUpdateTicket } from '@/lib/hooks/use-tickets';
import { ErrorState } from '@/components/layout/list-states';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { PRIORITY, STATUS, personName } from './labels';

export function TicketSheet({ ticketId, open, onOpenChange }: { ticketId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: ticket, isError, error, refetch } = useTicket(ticketId);
  const update = useUpdateTicket();
  const canResolve = useCan('ticket:update:tenant') && !!ticket && !['RESOLVED', 'CLOSED', 'CANCELLED'].includes(ticket.status);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-xl">
        <SheetHeader className="pr-8 text-left">
          <SheetTitle className="break-words text-2xl tracking-tight">{ticket?.subject ?? 'Chamado'}</SheetTitle>
          <SheetDescription className={cn(ticket?.status === 'WAITING_ON_CUSTOMER' && 'text-destructive')}>
            {ticket && `${STATUS[ticket.status]}, prioridade ${PRIORITY[ticket.priority].toLowerCase()}`}
          </SheetDescription>
        </SheetHeader>

        {isError ? (
          <div className="mt-8"><ErrorState error={error} onRetry={refetch} /></div>
        ) : !ticket ? (
          <Skeleton className="mt-8 h-48 w-full" />
        ) : (
          <>
            <ol className="mt-8 border-t">
              {ticket.messages?.map((m) => (
                <li key={m.id} className="border-b py-4">
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{personName(m.author)}</span>
                    {m.isInternal && ' (nota interna)'}, {formatDateTime(m.createdAt)}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap break-words">{m.body}</p>
                </li>
              ))}
            </ol>
            <Reply key={ticket.id} ticketId={ticket.id} />
            {canResolve && (
              <Button
                variant="outline"
                className="mt-6"
                disabled={update.isPending}
                onClick={() => update.mutate({ id: ticket.id, status: 'RESOLVED' }, { onSuccess: () => toast.success('Chamado resolvido'), onError: (err) => toast.error(err.message) })}
              >
                Marcar como resolvido
              </Button>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Reply({ ticketId }: { ticketId: string }) {
  const [body, setBody] = useState('');
  const [problem, setProblem] = useState('');
  const addMessage = useAddTicketMessage();

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return setProblem('Escreva a mensagem.');
    setProblem('');
    addMessage.mutate(
      { ticketId, body },
      {
        onSuccess: () => { setBody(''); toast.success('Mensagem enviada'); },
        onError: (err) => setProblem(`A mensagem não foi enviada. ${err.message}`),
      },
    );
  };

  return (
    <form onSubmit={send} noValidate className="mt-6 space-y-2">
      <Label htmlFor="message">Sua mensagem</Label>
      <Textarea id="message" rows={4} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!!problem} aria-describedby="message-error" />
      <p id="message-error" role="alert" className="text-sm text-destructive empty:hidden">{problem}</p>
      <Button type="submit" disabled={addMessage.isPending}>{addMessage.isPending ? 'Enviando' : 'Enviar mensagem'}</Button>
    </form>
  );
}
