import { Controller, Get, Post, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { IntegrationsService } from './integrations.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import type { SessionUser } from '@vibedistro/types';

@ApiTags('integrations')
@ApiBearerAuth()
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get('readiness')
  @RequirePermissions('integration:read:tenant')
  @ApiOperation({ summary: 'What the distributor still has to set up before it can deliver' })
  readiness() {
    return this.integrations.readiness();
  }

  @Get('deliveries')
  @RequirePermissions('integration:read:tenant')
  @ApiOperation({ summary: 'Releases sent to each store, latest first' })
  deliveries(@CurrentUser() user: SessionUser, @Query() query: { page?: string; perPage?: string }) {
    return this.integrations.listDeliveries(user.tenantId, query);
  }

  @Get('deliveries/:id/ern')
  @RequirePermissions('integration:read:tenant')
  @ApiOperation({ summary: 'DDEX ERN message of a delivery' })
  async ern(@CurrentUser() user: SessionUser, @Param('id') id: string, @Res() res: Response) {
    const { stream, filename } = await this.integrations.ernFile(user.tenantId, id);
    res.set({ 'Content-Type': 'application/xml', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'private, no-store' });
    stream.pipe(res);
  }

  @Get('webhooks/failed')
  @RequirePermissions('integration:read:tenant')
  @ApiOperation({ summary: 'List failed webhook events' })
  failedWebhooks(@CurrentUser() user: SessionUser, @Query() query: any) {
    return this.integrations.listFailedWebhooks(user.tenantId, query);
  }

  @Post('webhooks/:id/retry')
  @RequirePermissions('integration:manage:global')
  @ApiOperation({ summary: 'Manually retry a failed webhook' })
  retryWebhook(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    return this.integrations.retryWebhook(user.tenantId, id);
  }
}
