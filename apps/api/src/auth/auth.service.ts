import { Injectable, UnauthorizedException, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcryptjs';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import type { SessionUser, AuthTokens, LoginDto, RegisterDto } from '@vibedistro/types';

const ROLE_INCLUDE = { role: { include: { permissions: { include: { permission: true } } } } };

interface JwtPayload {
  sub: string;
  email: string;
  tenantId: string;
  roleSlug: string;
  permissions: string[];
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async validateUser(email: string, password: string): Promise<SessionUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { email, deletedAt: null },
    });

    if (!user?.passwordHash) return null;

    const valid = await compare(password, user.passwordHash);
    if (!valid) return null;

    return null; // Tenant context needed — resolved in login()
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string): Promise<{
    user: SessionUser;
    tokens: AuthTokens;
  }> {
    // New accounts are stored in lowercase; older ones may not be
    const byEmail = (email: string) => this.prisma.user.findUnique({ where: { email, deletedAt: null } });
    const user = (await byEmail(dto.email)) ?? (await byEmail(dto.email.toLowerCase()));

    if (!user?.passwordHash) {
      throw new UnauthorizedException('E-mail ou senha não conferem.');
    }

    const valid = await compare(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('E-mail ou senha não conferem.');

    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedException('Esta conta está suspensa.');
    }

    // Resolve tenant
    const tenantFilter = dto.tenantSlug
      ? { tenant: { slug: dto.tenantSlug } }
      : {};

    const userTenant = await this.prisma.userTenant.findFirst({
      where: { userId: user.id, ...tenantFilter },
      include: {
        tenant: true,
        ...ROLE_INCLUDE,
      },
    });

    if (!userTenant) throw new UnauthorizedException('Esta conta não está ligada a nenhum selo.');

    const sessionUser = this.toSessionUser(user, userTenant);

    const tokens = await this.generateTokens(sessionUser, userTenant.tenantId);

    // Update last login
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), lastLoginIp: ipAddress },
    });

    this.logger.log(`Login: ${user.email} → tenant ${userTenant.tenantId}`);
    return { user: sessionUser, tokens };
  }

  /** Only by invite: an account without a tenant cannot use anything. */
  async register(dto: RegisterDto): Promise<{ user: SessionUser; tokens: AuthTokens }> {
    if (!dto.inviteToken) throw new ForbiddenException('O cadastro é feito só por convite.');

    const invite = await this.prisma.invite.findUnique({ where: { token: dto.inviteToken } });
    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
      throw new BadRequestException('Este convite venceu, foi cancelado ou já foi usado. Peça um link novo a quem convidou você.');
    }
    const email = invite.email.toLowerCase();
    if (dto.email.toLowerCase() !== email) {
      throw new BadRequestException('Use o mesmo e-mail que recebeu o convite.');
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new BadRequestException('Este e-mail já tem uma conta. Entre com ela.');

    const passwordHash = await hash(dto.password, 12);

    // The unique e-mail stops two requests from using the same invite; a cancelled invite fails the update
    const userTenant = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      });
      await tx.invite.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date(), acceptedBy: user.id },
      });
      return tx.userTenant.create({
        data: { userId: user.id, tenantId: invite.tenantId, roleId: invite.roleId },
        include: { user: true, ...ROLE_INCLUDE },
      });
    });

    const sessionUser = this.toSessionUser(userTenant.user, userTenant);
    const tokens = await this.generateTokens(sessionUser, userTenant.tenantId);
    return { user: sessionUser, tokens };
  }

  /** Also returns the user: the role may have changed since the login. */
  async refreshTokens(token: string): Promise<AuthTokens & { user: SessionUser }> {
    const record = await this.prisma.refreshToken.findUnique({ where: { tokenHash: token } });
    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException('Sua sessão expirou. Entre de novo.');
    }

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: record.userId } });
    const userTenant = await this.prisma.userTenant.findFirst({
      where: { userId: user.id, tenantId: record.tenantId ?? '' },
      include: ROLE_INCLUDE,
    });

    if (!userTenant) throw new UnauthorizedException();

    const sessionUser = this.toSessionUser(user, userTenant);

    // Rotate refresh token
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });

    return { ...(await this.generateTokens(sessionUser, userTenant.tenantId)), user: sessionUser };
  }

  async logout(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: refreshToken },
      data: { revokedAt: new Date() },
    });
  }

  private toSessionUser(
    user: { id: string; email: string; firstName: string | null },
    userTenant: { tenantId: string; role: { slug: string; permissions: { permission: { resource: string; action: string; scope: string } }[] } },
  ): SessionUser {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      tenantId: userTenant.tenantId,
      roleSlug: userTenant.role.slug,
      permissions: userTenant.role.permissions.map(({ permission: p }) => `${p.resource}:${p.action}:${p.scope}`),
    };
  }

  private async generateTokens(user: SessionUser, tenantId: string): Promise<AuthTokens> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      tenantId,
      roleSlug: user.roleSlug,
      permissions: user.permissions,
    };

    const accessToken = this.jwt.sign(payload);

    const refreshTokenValue = randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000); // 30d

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tenantId,
        tokenHash: refreshTokenValue,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: refreshTokenValue,
      expiresAt: expiresAt.toISOString(),
    };
  }
}
