import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { TicketsService } from './tickets.service';
import { PrismaService } from '../database/prisma.service';

describe('TicketsService', () => {
  let service: TicketsService;
  let prisma: {
    ticket: { create: jest.Mock; findFirst: jest.Mock; update: jest.Mock };
    ticketMessage: { create: jest.Mock };
    userTenant: { findFirst: jest.Mock; findMany: jest.Mock };
    notification: { create: jest.Mock; createMany: jest.Mock };
    $transaction: jest.Mock;
  };
  const label = { id: 'u1', tenantId: 't1', roleSlug: 'label_owner' } as any;
  const support = { id: 'adm', tenantId: 'vibe', roleSlug: 'super_admin' } as any;

  beforeEach(async () => {
    prisma = {
      ticket: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: 'k1', tenantId: 't1', createdById: 'u1', subject: 'ISRC' }), update: jest.fn() },
      ticketMessage: { create: jest.fn() },
      userTenant: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([{ userId: 'adm', tenantId: 'vibe' }]) },
      notification: { create: jest.fn(), createMany: jest.fn() },
      $transaction: jest.fn((ops) => Promise.all(ops)),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [TicketsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(TicketsService);
  });

  it.each([
    [{ subject: ' ', description: 'x' }, /assunto/],
    [{ subject: 'x' }, /Descreva/],
    [{ subject: 'x', description: 'x', priority: 'NOW' }, /Prioridade/],
  ])('refuses to open a ticket with %j', async (dto, reason) => {
    await expect(service.create('t1', dto as any, 'u1')).rejects.toThrow(reason);
    expect(prisma.ticket.create).not.toHaveBeenCalled();
  });

  it('assigns a ticket only to someone of the same tenant', async () => {
    await expect(service.update(label, 'k1', { assignedToId: 'foreign' })).rejects.toThrow(BadRequestException);
    expect(prisma.userTenant.findFirst).toHaveBeenCalledWith({ where: { userId: 'foreign', tenantId: 't1' } });
    expect(prisma.ticket.update).not.toHaveBeenCalled();
  });

  it('keeps a label inside its own tickets and lets support answer anyone', async () => {
    await service.addMessage(label, 'k1', { body: 'oi' });
    expect(prisma.ticket.findFirst).toHaveBeenLastCalledWith({ where: { id: 'k1', deletedAt: null, tenantId: 't1' } });
    expect(prisma.ticket.update.mock.lastCall[0].data.status).toBe('OPEN');
    expect(prisma.notification.createMany.mock.lastCall[0].data).toEqual([expect.objectContaining({ userId: 'adm', tenantId: 'vibe' })]);

    await service.addMessage(support, 'k1', { body: 'resolvido' });
    expect(prisma.ticket.findFirst).toHaveBeenLastCalledWith({ where: { id: 'k1', deletedAt: null } });
    expect(prisma.ticket.update.mock.lastCall[0].data.status).toBe('WAITING_ON_CUSTOMER');
    expect(prisma.notification.create.mock.lastCall[0].data).toMatchObject({ userId: 'u1', tenantId: 't1' });
  });
});
