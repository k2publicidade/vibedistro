'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { useCan } from '@/lib/hooks/use-current-user';
import { useSubmitRelease, useTransitionReleaseStatus, type ReleaseDetail } from '@/lib/hooks/use-releases';
import { ConfirmButton } from '@/components/layout/confirm-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { ReleaseStatus } from '@/lib/types';

/** The next steps this person can take, given the release's status and their permissions. */
export function StatusActions({ release }: { release: ReleaseDetail }) {
  const canUpdate = useCan('release:update:tenant');
  const canApprove = useCan('release:approve:tenant');
  const canSubmit = useCan('release:submit:tenant');
  const transition = useTransitionReleaseStatus();
  const submit = useSubmitRelease();
  const busy = transition.isPending || submit.isPending;
  const blocked = release.problems.length > 0;

  const go = (status: ReleaseStatus, done: string, note?: string) =>
    transition.mutate(
      { id: release.id, status, note },
      { onSuccess: () => toast.success(done), onError: (err) => toast.error(err.message) },
    );

  let text = '';
  let actions = null;
  switch (release.status) {
    case 'DRAFT':
    case 'CHANGES_REQUESTED':
      text = blocked ? 'Complete a lista para mandar para revisão.' : 'Mande para quem revisa. Depois disso, só um revisor edita.';
      actions = canUpdate && <Button disabled={busy || blocked} onClick={() => go('PENDING_REVIEW', 'Lançamento em revisão')}>Mandar para revisão</Button>;
      break;
    case 'PENDING_REVIEW':
      text = canApprove ? 'Ouça as faixas e confira capa, títulos e créditos.' : 'Alguém da equipe está conferindo. Você recebe um aviso com a resposta.';
      actions = canApprove && (
        <>
          <Button disabled={busy || blocked} onClick={() => go('APPROVED', 'Lançamento aprovado')}>Aprovar</Button>
          <RequestChanges label="Pedir ajustes" onSend={(note) => go('CHANGES_REQUESTED', 'Ajustes pedidos', note)} disabled={busy} />
        </>
      );
      break;
    case 'APPROVED':
    case 'SCHEDULED':
      text = 'Aprovado. O envio monta o pacote de cada loja escolhida.';
      actions = (
        <>
          {canSubmit && (
            <ConfirmButton
              disabled={busy || blocked}
              title={`Enviar ${release.title} para as lojas?`}
              description={`Vai para: ${release.dspProfiles.map((d) => d.dspName[0]!.toUpperCase() + d.dspName.slice(1)).join(', ')}. Depois do envio os dados não podem mais ser editados aqui.`}
              confirmLabel="Enviar para as lojas"
              onConfirm={() => submit.mutate(release.id, { onSuccess: () => toast.success('Lançamento enviado'), onError: (err) => toast.error(err.message) })}
            >
              Enviar para as lojas
            </ConfirmButton>
          )}
          {canApprove && <RequestChanges label="Reabrir para ajustes" onSend={(note) => go('CHANGES_REQUESTED', 'Lançamento reaberto', note)} disabled={busy} />}
        </>
      );
      break;
    case 'SUBMITTED':
      if (release.deliveries.some((d) => d.syncStatus === 'FAILED')) text = 'A última tentativa falhou. O sistema tenta de novo sozinho por cerca de 15 minutos; se não der, o lançamento volta para aprovado.';
      else if (release.deliveries.length) text = 'O pacote está pronto. O envio à loja ainda é feito por vocês; marque aqui quando ela confirmar que recebeu.';
      else text = 'Montando o pacote das lojas.';
      actions = canApprove && release.deliveries.some((d) => d.syncStatus === 'PENDING') && (
        <Button disabled={busy} onClick={() => go('DELIVERED', 'Marcado como entregue')}>Marcar como entregue</Button>
      );
      break;
    case 'DELIVERED':
      text = 'A loja recebeu. Marque quando a música aparecer para o público.';
      actions = canApprove && <Button disabled={busy} onClick={() => go('LIVE', 'Marcado como no ar')}>Marcar como no ar</Button>;
      break;
    case 'LIVE':
      text = 'No ar.';
      actions = canApprove && (
        <ConfirmButton
          variant="outline"
          disabled={busy}
          title={`Pedir a retirada de ${release.title}?`}
          description="Isto registra o pedido aqui. Por enquanto a retirada em cada loja precisa ser pedida diretamente a ela."
          confirmLabel="Pedir retirada"
          onConfirm={() => go('TAKEDOWN_REQUESTED', 'Retirada pedida')}
        >
          Pedir retirada
        </ConfirmButton>
      );
      break;
    case 'TAKEDOWN_REQUESTED':
      text = 'Peça a retirada a cada loja e marque aqui quando sair do ar.';
      actions = canApprove && <Button disabled={busy} onClick={() => go('TAKEN_DOWN', 'Marcado como fora do ar')}>Marcar como fora do ar</Button>;
      break;
  }

  return (
    <>
      {text && <p className="mt-3 text-[15px] text-muted-foreground">{text}</p>}
      {actions && <div className="mt-5 flex flex-wrap gap-2">{actions}</div>}
    </>
  );
}

function RequestChanges({ label, onSend, disabled }: { label: string; onSend: (note: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" disabled={disabled}>{label}</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>O lançamento volta a aceitar edição e passa por revisão de novo.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="note">O que precisa mudar</Label>
          <Textarea id="note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <DialogFooter>
          <Button
            disabled={!note.trim()}
            onClick={() => {
              onSend(note.trim());
              setOpen(false);
              setNote('');
            }}
          >
            {label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
