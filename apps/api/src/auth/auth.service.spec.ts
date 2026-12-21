import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { PrismaService } from '../database/prisma.service';

const invite = {
  id: 'inv-1',
  tenantId: 'tenant-1',
  email: 'ana@label.com',
  roleId: 'role-1',
  token: 'tok',
  acceptedAt: null as Date | null,
  expiresAt: new Date(Date.now() + 60_000),
};
const dto = { email: 'Ana@label.com', password: 'senha-longa', firstName: 'Ana', lastName: 'Lima', inviteToken: 'tok' };

describe('AuthService.register', () => {
  let service: AuthService;
  let tx: { user: { create: jest.Mock }; invite: { update: jest.Mock }; userTenant: { create: jest.Mock } };
  let prisma: {
    invite: { findUnique: jest.Mock };
    user: { findUnique: jest.Mock };
    refreshToken: { create: jest.Mock };
    $transaction: jest.Mock;
  };

  beforeEach(async () => {
    tx = {
      user: { create: jest.fn().mockResolvedValue({ id: 'user-1' }) },
      invite: { update: jest.fn() },
      userTenant: {
        create: jest.fn(({ data }) => ({
          ...data,
          user: { id: data.userId, email: invite.email },
          role: { slug: 'catalog_manager', permissions: [{ permission: { resource: 'release', action: 'read', scope: 'tenant' } }] },
        })),
      },
    };
    prisma = {
      invite: { findUnique: jest.fn().mockResolvedValue(invite) },
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      refreshToken: { create: jest.fn() },
      $transaction: jest.fn((run) => run(tx)),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: { sign: jest.fn().mockReturnValue('jwt') } },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  it('accepts the invite and returns the real role and permissions', async () => {
    const { user, tokens } = await service.register(dto);
    expect(user).toEqual({
      id: 'user-1',
      email: 'ana@label.com',
      tenantId: 'tenant-1',
      roleSlug: 'catalog_manager',
      permissions: ['release:read:tenant'],
    });
    expect(tokens.accessToken).toBe('jwt');
    expect(tx.userTenant.create.mock.calls[0][0].data).toEqual({ userId: 'user-1', tenantId: 'tenant-1', roleId: 'role-1' });
    expect(tx.invite.update.mock.calls[0][0].data).toEqual({ acceptedAt: expect.any(Date), acceptedBy: 'user-1' });
  });

  it('refuses to register without an invite', async () => {
    await expect(service.register({ ...dto, inviteToken: undefined })).rejects.toThrow(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown', null],
    ['accepted', { ...invite, acceptedAt: new Date() }],
    ['expired', { ...invite, expiresAt: new Date(0) }],
    ['made for another e-mail', { ...invite, email: 'other@label.com' }],
  ])('refuses an invite that is %s', async (_case, found) => {
    prisma.invite.findUnique.mockResolvedValue(found);
    await expect(service.register(dto)).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses an e-mail that already has an account', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'user-9' });
    await expect(service.register(dto)).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
