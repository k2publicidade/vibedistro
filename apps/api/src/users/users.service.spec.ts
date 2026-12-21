import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UsersService } from './users.service';
import { InviteUserDto } from './dto/invite-user.dto';
import { PrismaService } from '../database/prisma.service';
import type { SessionUser } from '@vibedistro/types';

const owner: SessionUser = {
  id: 'owner-1',
  email: 'owner@label.com',
  tenantId: 'tenant-1',
  roleSlug: 'label_owner',
  permissions: ['user:create:tenant', 'user:read:tenant', 'user:update:tenant'],
};
const superAdmin: SessionUser = { ...owner, id: 'admin-1', roleSlug: 'super_admin' };

const ROLES = [
  { id: 'role-super', slug: 'super_admin', tenantId: null },
  { id: 'role-artist', slug: 'artist', tenantId: null },
  { id: 'role-own', slug: 'finance', tenantId: 'tenant-1' },
  { id: 'role-foreign', slug: 'finance', tenantId: 'tenant-2' },
];

describe('UsersService', () => {
  let service: UsersService;
  let prisma: {
    role: { findFirst: jest.Mock; findMany: jest.Mock };
    user: { findUnique: jest.Mock };
    invite: { create: jest.Mock; findMany: jest.Mock };
    userTenant: { findFirst: jest.Mock; update: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      role: {
        findFirst: jest.fn(({ where }) =>
          ROLES.find((r) => r.id === where.id && where.OR.some((o: { tenantId: string | null }) => o.tenantId === r.tenantId)) ?? null),
        findMany: jest.fn().mockResolvedValue([{ id: 'role-super' }]),
      },
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      invite: { create: jest.fn(({ data }) => data), findMany: jest.fn() },
      userTenant: {
        findFirst: jest.fn().mockResolvedValue({ id: 'ut-1', role: { slug: 'artist' } }),
        update: jest.fn(({ data }) => data),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(UsersService);
  });

  // The same rule guards both ways of giving a role
  describe.each([
    ['invite', (actor: SessionUser, roleId: string) => service.invite(actor, { email: 'new@label.com', roleId })],
    ['updateUserRole', (actor: SessionUser, roleId: string) => service.updateUserRole(actor, 'user-2', { roleId })],
  ])('%s', (_name, grant) => {
    it.each(['role-artist', 'role-own'])('lets a label owner grant %s', async (roleId) => {
      await expect(grant(owner, roleId)).resolves.toMatchObject({ roleId });
    });

    it('refuses super_admin from a label owner', async () => {
      await expect(grant(owner, 'role-super')).rejects.toThrow(ForbiddenException);
      expect(prisma.invite.create).not.toHaveBeenCalled();
      expect(prisma.userTenant.update).not.toHaveBeenCalled();
    });

    it('lets a super_admin grant super_admin', async () => {
      await expect(grant(superAdmin, 'role-super')).resolves.toMatchObject({ roleId: 'role-super' });
    });

    it('refuses a role of another tenant, even from a super_admin', async () => {
      await expect(grant(superAdmin, 'role-foreign')).rejects.toThrow(BadRequestException);
    });
  });

  it('refuses to change your own role', async () => {
    await expect(service.updateUserRole(superAdmin, superAdmin.id, { roleId: 'role-artist' })).rejects.toThrow(ForbiddenException);
  });

  it('only lets a super_admin change the role of a super_admin', async () => {
    prisma.userTenant.findFirst.mockResolvedValue({ id: 'ut-1', role: { slug: 'super_admin' } });
    await expect(service.updateUserRole(owner, 'admin-1', { roleId: 'role-artist' })).rejects.toThrow(ForbiddenException);
    await expect(service.updateUserRole(superAdmin, 'admin-2', { roleId: 'role-artist' })).resolves.toMatchObject({ roleId: 'role-artist' });
  });

  it('refuses to invite an e-mail that already has an account', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-9' });
    await expect(service.invite(owner, { email: 'taken@label.com', roleId: 'role-artist' })).rejects.toThrow(BadRequestException);
  });

  it('hides invite tokens from people who could not grant that role', async () => {
    prisma.invite.findMany.mockResolvedValue([
      { id: 'i1', roleId: 'role-super', token: 't1' },
      { id: 'i2', roleId: 'role-artist', token: 't2' },
    ]);
    const tokens = async (actor: SessionUser) => (await service.listInvites(actor)).data.map((i) => i.token);
    expect(await tokens(superAdmin)).toEqual(['t1', 't2']);
    expect(await tokens(owner)).toEqual([null, 't2']);
    expect(await tokens({ ...owner, permissions: ['user:read:tenant'] })).toEqual([null, null]);
  });

  it('validates and normalizes the invite', () => {
    const parse = (body: object) => plainToInstance(InviteUserDto, body, { enableImplicitConversion: true });
    const ok = parse({ email: ' Ana@Label.com ', roleId: 'role-artist' });
    expect(validateSync(ok)).toHaveLength(0);
    expect(ok.email).toBe('ana@label.com');
    expect(validateSync(parse({ email: 'ana', roleId: 'role-artist' }))).toHaveLength(1);
    expect(validateSync(parse({ email: 'ana@label.com' }))).toHaveLength(1);
  });
});
