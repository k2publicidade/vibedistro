/** Calendar dates (release date) are stored at UTC midnight, so they are formatted in UTC. */
export function formatDate(iso: string | null | undefined): string | null {
  return iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null;
}

/** Moments (created, sent, last login) in the reader's own time zone. */
export function formatDateTime(iso: string | null | undefined): string | null {
  return iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;
}

export function formatDuration(ms: number | null | undefined): string | null {
  if (!ms) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
