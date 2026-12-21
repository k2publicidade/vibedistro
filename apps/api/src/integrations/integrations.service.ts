import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DSP_RECIPIENTS, type Storage } from '@vibedistro/integrations';
import { STORAGE } from '../assets/assets.service';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  /** The setup this deployment still needs. Only says whether each value exists, never the value. */
  readiness(env: NodeJS.ProcessEnv = process.env) {
    return {
      dpid: !!env['DDEX_SENDER_DPID'],
      isrcPrefix: !!env['ISRC_REGISTRANT_PREFIX'],
      sharedStorage: this.storage.provider !== 'local',
      live: env['DDEX_MESSAGE_CONTROL_TYPE'] === 'LiveMessage',
      stores: Object.entries(DSP_RECIPIENTS).map(([id, { name }]) => ({ id, name })),
    };
  }

  async listDeliveries(tenantId: string, query: { page?: string; perPage?: string }) {
    const page = Number(query.page) || 1;
    const perPage = Math.min(Number(query.perPage) || 20, 100);
    const where = { tenantId, provider: { startsWith: 'ddex:' }, release: { deletedAt: null } };
    const [data, total] = await Promise.all([
      this.prisma.externalMapping.findMany({
        where,
        skip: (page - 1) * perPage,
        take: perPage,
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true, provider: true, environment: true, syncStatus: true, externalReference: true,
          lastErrorMessage: true, lastSyncedAt: true,
          release: { select: { id: true, title: true, upc: true, status: true, coverAssetId: true, artist: { select: { stageName: true } } } },
        },
      }),
      this.prisma.externalMapping.count({ where }),
    ]);
    return { data, meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) } };
  }

  async ernFile(tenantId: string, id: string) {
    const delivery = await this.prisma.externalMapping.findFirst({ where: { id, tenantId, provider: { startsWith: 'ddex:' } } });
    if (!delivery?.externalReference) throw new NotFoundException('Esta entrega ainda não tem pacote.');
    const filename = `${delivery.externalReference.split('/').pop()}.xml`; // the folder is named after the UPC
    return { filename, stream: await this.storage.getStream(`${delivery.externalReference}/${filename}`) };
  }

  async listFailedWebhooks(tenantId: string, query: { page?: number; perPage?: number }) {
    const page = Number(query.page) || 1;
    const perPage = Number(query.perPage) || 20;
    const skip = (page - 1) * perPage;
    const where = { tenantId, status: 'FAILED' as const };
    const [data, total] = await Promise.all([
      this.prisma.webhookEvent.findMany({ where, skip, take: perPage, orderBy: { createdAt: 'desc' } }),
      this.prisma.webhookEvent.count({ where }),
    ]);
    return { data, meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) } };
  }

  async retryWebhook(tenantId: string, eventId: string) {
    const event = await this.prisma.webhookEvent.findFirst({ where: { id: eventId, tenantId } });
    if (!event) throw new NotFoundException('Evento não encontrado.');
    return this.prisma.webhookEvent.update({
      where: { id: eventId },
      data: { status: 'RECEIVED', failureReason: null, nextRetryAt: new Date() },
    });
  }
}
