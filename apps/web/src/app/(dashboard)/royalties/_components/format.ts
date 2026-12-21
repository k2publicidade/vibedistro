import type { RoyaltyStatementStatus } from '@/lib/types';

export const STATEMENT_STATUS: Record<RoyaltyStatementStatus, string> = {
  DRAFT: 'Rascunho',
  PROCESSING: 'Em processamento',
  AVAILABLE: 'Disponível',
  DISPUTED: 'Em disputa',
  FINAL: 'Fechado',
};

export const formatNumber = (n: number) => n.toLocaleString('pt-BR');

export const formatPercent = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export const formatMoney = (cents: number, currency: string) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency });

/** Report periods: "2026-01" is "janeiro de 2026" and "2026-Q1" is "1º trimestre de 2026". */
export function formatPeriod(period: string, month: 'long' | 'short' = 'long'): string {
  const [year, part = ''] = period.split('-');
  if (/^Q[1-4]$/.test(part)) return `${part[1]}º ${month === 'long' ? 'trimestre' : 'tri.'} de ${year}`;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return period;
  return new Date(`${period}-01T00:00:00Z`).toLocaleDateString('pt-BR', { month, year: 'numeric', timeZone: 'UTC' });
}
