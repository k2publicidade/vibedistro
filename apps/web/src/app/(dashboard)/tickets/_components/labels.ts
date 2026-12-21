import type { TicketPriority, TicketStatus, User } from '@/lib/types';

export const STATUS: Record<TicketStatus, string> = {
  OPEN: 'Aberto',
  IN_PROGRESS: 'Em andamento',
  WAITING_ON_CUSTOMER: 'Respondido',
  RESOLVED: 'Resolvido',
  CLOSED: 'Fechado',
  CANCELLED: 'Cancelado',
};

export const PRIORITY: Record<TicketPriority, string> = {
  LOW: 'Baixa',
  MEDIUM: 'Média',
  HIGH: 'Alta',
  URGENT: 'Urgente',
};

export const personName = (user: Pick<User, 'email' | 'firstName' | 'lastName'> | null | undefined) =>
  user ? [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email : undefined;
