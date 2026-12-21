import type { ReleaseStatus, ReleaseType } from './types';

/** The path of a release, in order. Its position on the path is its position on the brand wave. */
export const STAGES: { status: ReleaseStatus; label: string }[] = [
  { status: 'DRAFT', label: 'Rascunho' },
  { status: 'PENDING_REVIEW', label: 'Em revisão' },
  { status: 'APPROVED', label: 'Aprovado' },
  { status: 'SUBMITTED', label: 'Enviado' },
  { status: 'DELIVERED', label: 'Entregue' },
  { status: 'LIVE', label: 'No ar' },
];

/** Statuses off the path: the stage where the wave stops, and whether someone has to act. */
const OFF_PATH: Partial<Record<ReleaseStatus, { label: string; stage: number; alert?: boolean }>> = {
  CHANGES_REQUESTED: { label: 'Precisa de ajustes', stage: 0, alert: true },
  REJECTED: { label: 'Rejeitado', stage: 1, alert: true },
  SCHEDULED: { label: 'Agendado', stage: 2 },
  TAKEDOWN_REQUESTED: { label: 'Retirada pedida', stage: 5, alert: true },
  TAKEN_DOWN: { label: 'Fora do ar', stage: -1 },
  ARCHIVED: { label: 'Arquivado', stage: -1 },
};

export function statusInfo(status: string): { label: string; stage: number; alert: boolean } {
  const off = OFF_PATH[status as ReleaseStatus];
  if (off) return { alert: false, ...off };
  const stage = STAGES.findIndex((s) => s.status === status);
  return { label: STAGES[stage]?.label ?? status, stage, alert: false };
}

export const TYPE_LABELS: Record<ReleaseType, string> = {
  SINGLE: 'Single',
  EP: 'EP',
  ALBUM: 'Álbum',
  COMPILATION: 'Coletânea',
  MIXTAPE: 'Mixtape',
  LIVE: 'Ao vivo',
  REMIX: 'Remix',
  SOUNDTRACK: 'Trilha sonora',
};
