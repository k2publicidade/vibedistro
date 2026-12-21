import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { SessionUser } from '@vibedistro/types';
import { PrismaService } from '../database/prisma.service';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_ON_CUSTOMER', 'RESOLVED', 'CLOSED', 'CANCELLED'];

/** Tickets are written to VibeDistro, so its super admins see every label's; a label sees only its own. */
const isSupport = (user: SessionUser) => user.roleSlug === 'super_admin';
const scope = (user: SessionUser) => ({ deletedAt: null, ...(!isSupport(user) && { tenantId: user.tenantId }) });

function requiredText(value: unknown, message: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(message);
  return value.trim();
}

@Injectable()
export class TicketsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(user: SessionUser, query: { page?: number; perPage?: number; status?: string; priority?: string; search?: string }) {
    const { status, priority, search } = query;
    const page = Number(query.page) || 1;
    const perPage = Number(query.perPage) || 20;
    const skip = (page - 1) * perPage;

    const where = {
      ...scope(user),
      ...(status && { status: status as any }),
      ...(priority && { priority: priority as any }),
      ...(search && { subject: { contains: search, mode: 'insensitive' as const } }),
    };

    const [data, total] = await Promise.all([
      this.prisma.ticket.findMany({
        where,
        skip,
        take: perPage,
        orderBy: { createdAt: 'desc' },
        include: {
          createdBy: { select: { id: true, email: true, firstName: true, lastName: true } },
          tenant: { select: { name: true } },
          _count: { select: { messages: true } },
        },
      }),
      this.prisma.ticket.count({ where }),
    ]);

    return {
      data: data.map((t) => ({
        id: t.id,
        subject: t.subject,
        status: t.status,
        priority: t.priority,
        createdBy: t.createdBy,
        tenantName: t.tenant.name,
        assignedToId: t.assignedToId,
        messageCount: t._count.messages,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      })),
      meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) },
    };
  }

  async findOne(user: SessionUser, id: string) {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id, ...scope(user) },
      include: {
        createdBy: { select: { id: true, email: true, firstName: true, lastName: true } },
        messages: {
          ...(!isSupport(user) && { where: { isInternal: false } }),
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Chamado não encontrado.');
    return ticket;
  }

  async create(tenantId: string, dto: { subject: string; priority?: string; description: string }, createdById: string) {
    const subject = requiredText(dto.subject, 'Escreva o assunto do chamado.');
    const body = requiredText(dto.description, 'Descreva o que aconteceu.');
    const priority = dto.priority ?? 'MEDIUM';
    if (!PRIORITIES.includes(priority)) throw new BadRequestException('Prioridade inválida.');

    const ticket = await this.prisma.ticket.create({
      data: {
        tenantId,
        createdById,
        subject,
        priority: priority as any,
        messages: {
          create: {
            authorId: createdById,
            body,
          },
        },
      },
      include: {
        messages: { include: { author: { select: { id: true, email: true, firstName: true, lastName: true } } } },
      },
    });
    await this.tellSupport(ticket, `Chamado novo: ${subject}`, body, createdById);
    return ticket;
  }

  async update(user: SessionUser, id: string, dto: { status?: string; priority?: string; assignedToId?: string }) {
    const ticket = await this.prisma.ticket.findFirst({ where: { id, ...scope(user) } });
    if (!ticket) throw new NotFoundException('Chamado não encontrado.');
    if (dto.status && !STATUSES.includes(dto.status)) throw new BadRequestException('Status inválido.');
    if (dto.priority && !PRIORITIES.includes(dto.priority)) throw new BadRequestException('Prioridade inválida.');

    if (dto.assignedToId) {
      const member = await this.prisma.userTenant.findFirst({ where: { userId: dto.assignedToId, tenantId: ticket.tenantId } });
      if (!member) throw new BadRequestException('Essa pessoa não faz parte da equipe.');
    }

    const data: Record<string, any> = {};
    if (dto.status) data.status = dto.status;
    if (dto.priority) data.priority = dto.priority;
    if (dto.assignedToId !== undefined) data.assignedToId = dto.assignedToId;

    if (dto.status === 'RESOLVED') data.resolvedAt = new Date();
    if (dto.status === 'CLOSED') data.closedAt = new Date();

    return this.prisma.ticket.update({ where: { id }, data });
  }

  /** An answer from support puts the ticket back in the label's hands; a message from the label reopens it. */
  async addMessage(user: SessionUser, ticketId: string, dto: { body: string }) {
    const body = requiredText(dto.body, 'Escreva a mensagem.');
    const ticket = await this.prisma.ticket.findFirst({ where: { id: ticketId, ...scope(user) } });
    if (!ticket) throw new NotFoundException('Chamado não encontrado.');

    const answer = isSupport(user) && ticket.createdById !== user.id;
    const [message] = await this.prisma.$transaction([
      this.prisma.ticketMessage.create({
        data: { ticketId, authorId: user.id, body },
        include: { author: { select: { id: true, email: true, firstName: true, lastName: true } } },
      }),
      this.prisma.ticket.update({
        where: { id: ticketId },
        data: { status: answer ? 'WAITING_ON_CUSTOMER' : 'OPEN', resolvedAt: null, closedAt: null },
      }),
    ]);

    if (answer) {
      await this.prisma.notification.create({
        data: this.notice(ticket.createdById, ticket.tenantId, ticket.id, `Resposta no chamado: ${ticket.subject}`, body),
      });
    } else {
      await this.tellSupport(ticket, `Mensagem no chamado: ${ticket.subject}`, body, user.id);
    }
    return message;
  }

  private async tellSupport(ticket: { id: string }, title: string, body: string, authorId: string) {
    const admins = await this.prisma.userTenant.findMany({
      where: { role: { slug: 'super_admin' }, userId: { not: authorId } },
      select: { userId: true, tenantId: true },
    });
    if (admins.length) {
      await this.prisma.notification.createMany({ data: admins.map((a) => this.notice(a.userId, a.tenantId, ticket.id, title, body)) });
    }
  }

  private notice(userId: string, tenantId: string, ticketId: string, title: string, body: string) {
    return { userId, tenantId, type: 'TICKET_UPDATED' as const, channel: 'IN_APP' as const, title, body: body.slice(0, 200), data: { ticketId } };
  }
}
