import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/require-permissions.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { SessionUser } from '@vibedistro/types';

export const hasPermission = (user: SessionUser, permission: string) =>
  user.roleSlug === 'super_admin' || user.permissions.includes(permission);

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // No permission annotation = route only requires auth
    if (!requiredPermissions?.length) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user as SessionUser | undefined;

    if (!user) return false;

    if (!requiredPermissions.every((required) => hasPermission(user, required))) {
      throw new ForbiddenException('Seu perfil não tem permissão para isso.');
    }

    return true;
  }
}
