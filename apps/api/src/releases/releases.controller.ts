import {
  Controller, Get, Post, Patch, Delete,
  Param, Body, Query, HttpCode, HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ReleasesService } from './releases.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { hasPermission } from '../auth/guards/rbac.guard';
import type { SessionUser, ReleaseStatus } from '@vibedistro/types';

@ApiTags('releases')
@ApiBearerAuth()
@Controller('releases')
export class ReleasesController {
  constructor(private readonly releases: ReleasesService) {}

  @Get()
  @RequirePermissions('release:read:tenant')
  findAll(@CurrentUser() user: SessionUser, @Query() query: any) {
    return this.releases.findAll(user.tenantId, query);
  }

  @Get('counts')
  @RequirePermissions('release:read:tenant')
  counts(@CurrentUser() user: SessionUser) {
    return this.releases.counts(user.tenantId);
  }

  @Get(':id')
  @RequirePermissions('release:read:tenant')
  findOne(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.releases.findDetail(user.tenantId, id);
  }

  @Post()
  @RequirePermissions('release:create:tenant')
  create(@CurrentUser() user: SessionUser, @Body() dto: any) {
    return this.releases.create(user.tenantId, dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('release:update:tenant')
  update(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() dto: any) {
    return this.releases.update(user.tenantId, id, dto, user.id, hasPermission(user, 'release:approve:tenant'));
  }

  @Post(':id/tracks/order')
  @RequirePermissions('release:update:tenant')
  @HttpCode(HttpStatus.NO_CONTENT)
  reorderTracks(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body('trackIds') trackIds: unknown) {
    return this.releases.reorderTracks(user.tenantId, id, trackIds, hasPermission(user, 'release:approve:tenant'));
  }

  @Post(':id/status')
  @RequirePermissions('release:update:tenant')
  @ApiOperation({ summary: 'Transition release workflow status' })
  transitionStatus(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body('status') status: ReleaseStatus,
    @Body('note') note?: string,
  ) {
    return this.releases.transitionStatus(user, id, status, note);
  }

  @Post(':id/submit')
  @RequirePermissions('release:submit:tenant')
  @ApiOperation({ summary: 'Submit approved release for distribution' })
  submit(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.releases.submit(user.tenantId, id, user.id);
  }

  @Delete(':id')
  @RequirePermissions('release:delete:tenant')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.releases.remove(user.tenantId, id, user.id);
  }
}
