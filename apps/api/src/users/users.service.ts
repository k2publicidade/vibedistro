import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { hasPermission } from '../auth/guards/rbac.guard';
import type { SessionUser } from '@vibedistro/types';
import type { InviteUserDto } from './dto/invite-user.dto';
import type { UpdateUserRoleDto } from './dto/update-user-role.dto';

const SUPER_ADMIN = 'super_admin';

/** Picked by hand: the password hash and the MFA secret stay on the server. */
const USER_FIELDS = { id: true, email: true, firstName: true, lastName: true, status: true, lastLoginAt: true };

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(tenantId: string, query: { page?: number; perPage?: number }) {
    const page = Number(query.page) || 1;
    const perPage = Number(query.perPage) || 20;
    const skip = (page - 1) * perPage;
    const where = { tenants: { some: { tenantId } }, deletedAt: null };
    const [data, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: perPage,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { ...USER_FIELDS, tenants: { where: { tenantId }, include: { role: true } } },
      }),
      this.prisma.user.count({ where }),
    ]);
    return { data, meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) } };
  }

  async findOne(tenantId: string, id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, tenants: { some: { tenantId } }, deletedAt: null },
      select: {
        ...USER_FIELDS,
        tenants: { where: { tenantId }, include: { role: { include: { permissions: { include: { permission: true } } } } } },
      },
    });
    if (!user) throw new NotFoundException('Pessoa não encontrada.');
    return user;
  }

  /** System roles plus the ones of this tenant. A role without permissions would only get 403s. */
  async listRoles(tenantId: string) {
    return this.prisma.role.findMany({
      where: { OR: [{ tenantId: null }, { tenantId }], permissions: { some: {} } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, slug: true },
    });
  }

  async invite(actor: SessionUser, dto: InviteUserDto) {
    await this.assertCanGrant(actor, dto.roleId);
    // Accepting creates the user, so an invite to an existing account could never be used
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (existing) throw new BadRequestException('Este e-mail já tem uma conta na VibeDistro.');

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7d
    return this.prisma.invite.create({
      data: { tenantId: actor.tenantId, email: dto.email, roleId: dto.roleId, senderId: actor.id, token: randomUUID(), expiresAt },
    });
  }

  async listInvites(actor: SessionUser) {
    const [invites, superAdminRoles] = await Promise.all([
      this.prisma.invite.findMany({
        where: { tenantId: actor.tenantId, acceptedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        include: { sender: { select: { id: true, email: true, firstName: true, lastName: true } } },
      }),
      this.prisma.role.findMany({ where: { slug: SUPER_ADMIN }, select: { id: true } }),
    ]);
    // Whoever holds the token can take the role, so it only goes to people who could grant that role
    const seesToken = (roleId: string) =>
      hasPermission(actor, 'user:create:tenant') &&
      (actor.roleSlug === SUPER_ADMIN || !superAdminRoles.some((r) => r.id === roleId));
    return { data: invites.map((i) => ({ ...i, token: seesToken(i.roleId) ? i.token : null })) };
  }

  async deleteInvite(tenantId: string, id: string) {
    const invite = await this.prisma.invite.findFirst({ where: { id, tenantId } });
    if (!invite) throw new NotFoundException('Convite não encontrado.');
    await this.prisma.invite.delete({ where: { id } });
    return { deleted: true };
  }

  async updateUserRole(actor: SessionUser, userId: string, dto: UpdateUserRoleDto) {
    if (userId === actor.id) throw new ForbiddenException('Você não pode mudar o seu próprio perfil.');

    const userTenant = await this.prisma.userTenant.findFirst({
      where: { userId, tenantId: actor.tenantId },
      include: { role: true },
    });
    if (!userTenant) throw new NotFoundException('Pessoa não encontrada.');
    if (userTenant.role.slug === SUPER_ADMIN && actor.roleSlug !== SUPER_ADMIN) {
      throw new ForbiddenException('Só a administração da VibeDistro muda o perfil desta pessoa.');
    }
    await this.assertCanGrant(actor, dto.roleId);

    return this.prisma.userTenant.update({
      where: { id: userTenant.id },
      data: { roleId: dto.roleId },
      include: { role: true },
    });
  }

  private async assertCanGrant(actor: SessionUser, roleId: string) {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, OR: [{ tenantId: null }, { tenantId: actor.tenantId }] },
    });
    if (!role) throw new BadRequestException('Este perfil não existe.');
    if (role.slug === SUPER_ADMIN && actor.roleSlug !== SUPER_ADMIN) {
      throw new ForbiddenException('Só a administração da VibeDistro pode dar este perfil.');
    }
  }
}
