import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Inject } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { deliveryProblems, DSP_RECIPIENTS } from '@vibedistro/integrations';
import { PrismaService } from '../database/prisma.service';
import { hasPermission } from '../auth/guards/rbac.guard';
import type { PaginationQuery, ReleaseStatus, SessionUser } from '@vibedistro/types';

export const SYNC_RELEASE_QUEUE = Symbol('SYNC_RELEASE_QUEUE');

const ALLOWED_STATUS_TRANSITIONS: Partial<Record<ReleaseStatus, ReleaseStatus[]>> = {
  DRAFT: ['PENDING_REVIEW'],
  PENDING_REVIEW: ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
  CHANGES_REQUESTED: ['PENDING_REVIEW'],
  // Reopening is the only way to edit an approved release, so nothing unreviewed is delivered
  APPROVED: ['SCHEDULED', 'SUBMITTED', 'CHANGES_REQUESTED'],
  SCHEDULED: ['SUBMITTED', 'CHANGES_REQUESTED'],
  SUBMITTED: ['DELIVERED'],
  DELIVERED: ['LIVE'],
  LIVE: ['TAKEDOWN_REQUESTED'],
  TAKEDOWN_REQUESTED: ['TAKEN_DOWN'],
};

/** What the person who prepares a release may do alone; every other status is a reviewer's decision. */
const AUTHOR_STATUSES: ReleaseStatus[] = ['PENDING_REVIEW'];

const SORTABLE = ['createdAt', 'updatedAt', 'title', 'releaseDate'];

const DELIVERY_INCLUDE = {
  tenant: { select: { name: true } },
  artist: { select: { stageName: true } },
  coverAsset: true,
  countryRestrictions: true,
  dspProfiles: true,
  releaseTracks: {
    include: { track: { include: { contributors: true, audioAsset: true } } },
    orderBy: [{ discNumber: 'asc' as const }, { trackNumber: 'asc' as const }],
  },
};

@Injectable()
export class ReleasesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SYNC_RELEASE_QUEUE) private readonly syncQueue: Queue,
  ) {}

  async findAll(tenantId: string, query: PaginationQuery & { status?: string; artistId?: string }) {
    const { search, status, artistId } = query;
    const sortBy = SORTABLE.includes(query.sortBy ?? '') ? query.sortBy! : 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';
    const page = Number(query.page) || 1;
    const perPage = Number(query.perPage) || 20;
    const skip = (page - 1) * perPage;

    const where = {
      tenantId,
      deletedAt: null,
      ...(status && { status: status as ReleaseStatus }),
      ...(artistId && { artistId }),
      ...(search && {
        OR: [
          { title: { contains: search, mode: 'insensitive' as const } },
          { upc: { contains: search } },
          { artist: { stageName: { contains: search, mode: 'insensitive' as const } } },
        ],
      }),
    };

    const [data, total] = await Promise.all([
      this.prisma.release.findMany({
        where,
        skip,
        take: perPage,
        orderBy: { [sortBy]: sortOrder },
        include: { artist: { select: { stageName: true } }, coverAsset: { select: { cdnUrl: true } } },
      }),
      this.prisma.release.count({ where }),
    ]);

    return { data, meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) } };
  }

  /** Releases per status, for the catalog filters and the home page. */
  async counts(tenantId: string): Promise<Partial<Record<ReleaseStatus, number>>> {
    const rows = await this.prisma.release.groupBy({ by: ['status'], where: { tenantId, deletedAt: null }, _count: true });
    return Object.fromEntries(rows.map((r) => [r.status, r._count]));
  }

  /** Everything the release page shows: metadata, files, what still blocks delivery, deliveries and history. */
  async findDetail(tenantId: string, id: string) {
    const [release, deliveries, logs] = await Promise.all([
      this.prisma.release.findFirst({ where: { id, tenantId, deletedAt: null }, include: DELIVERY_INCLUDE }),
      this.prisma.externalMapping.findMany({
        where: { releaseId: id, tenantId, provider: { startsWith: 'ddex:' } },
        select: { id: true, provider: true, environment: true, syncStatus: true, externalReference: true, lastErrorMessage: true, lastSyncedAt: true },
      }),
      this.prisma.auditLog.findMany({
        where: { tenantId, resource: 'Release', resourceId: id, action: 'release.status_changed' },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, after: true, createdAt: true, actor: { select: { firstName: true, email: true } } },
      }),
    ]);
    if (!release) throw new NotFoundException('Lançamento não encontrado.');

    const { tenant: _tenant, coverAsset, releaseTracks, ...data } = release;
    return {
      ...data,
      problems: submitProblems(release),
      // Picked by hand: storage keys stay on the server, and BigInt sizes do not serialize to JSON
      cover: coverAsset && { id: coverAsset.id, widthPx: coverAsset.widthPx, heightPx: coverAsset.heightPx },
      tracks: releaseTracks.map(({ trackNumber, discNumber, track: { audioAsset: a, ...track } }) => ({
        ...track,
        trackNumber,
        discNumber,
        audio: a && { id: a.id, filename: a.originalFilename, format: a.audioFormat, sampleRate: a.sampleRate, bitDepth: a.bitDepth, durationMs: a.durationMs },
      })),
      deliveries,
      history: logs.map(({ after, actor, ...log }) => ({
        ...log,
        ...(after as { status: ReleaseStatus; note?: string }),
        actor: actor?.firstName ?? actor?.email ?? null,
      })),
    };
  }

  async findOne(tenantId: string, id: string) {
    const release = await this.prisma.release.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: {
        artist: true,
        releaseTracks: { include: { track: { include: { contributors: true } } }, orderBy: [{ discNumber: 'asc' }, { trackNumber: 'asc' }] },
        dspProfiles: true,
        countryRestrictions: true,
        externalMappings: true,
        approvalFlow: { include: { steps: true } },
      },
    });
    if (!release) throw new NotFoundException('Lançamento não encontrado.');
    return release;
  }

  async create(tenantId: string, dto: Record<string, unknown>, createdBy: string) {
    const { dspNames, ...data } = await this.releaseInput(tenantId, dto);
    return this.prisma.release.create({
      data: {
        tenantId,
        createdBy,
        status: 'DRAFT',
        language: 'pt',
        ...(data as any),
        ...(dspNames && { dspProfiles: { create: dspNames.map((dspName) => ({ dspName })) } }),
      },
    });
  }

  async update(tenantId: string, id: string, dto: Record<string, unknown>, updatedBy: string, reviewer = false) {
    const release = await this.findOne(tenantId, id);
    assertEditable(release.status, reviewer);
    const { dspNames, ...data } = await this.releaseInput(tenantId, dto);
    return this.prisma.release.update({
      where: { id, status: release.status }, // 409 if it was approved meanwhile
      data: {
        ...(data as any),
        updatedBy,
        ...(dspNames && { dspProfiles: { deleteMany: {}, create: dspNames.map((dspName) => ({ dspName })) } }),
      },
    });
  }

  /** Puts the release's tracks in the given order. */
  async reorderTracks(tenantId: string, id: string, trackIds: unknown, reviewer = false) {
    const release = await this.findOne(tenantId, id);
    assertEditable(release.status, reviewer);
    const current = release.releaseTracks.map((t) => t.trackId);
    if (!Array.isArray(trackIds) || trackIds.length !== current.length || current.some((t) => !trackIds.includes(t))) {
      throw new BadRequestException('A nova ordem precisa conter todas as faixas do lançamento.');
    }
    // Two passes: track numbers are unique within the release, so they cannot be swapped in place
    const number = (offset: number) =>
      (trackIds as string[]).map((trackId, i) =>
        this.prisma.releaseTrack.updateMany({ where: { releaseId: id, trackId }, data: { trackNumber: offset + i + 1, discNumber: 1 } }),
      );
    await this.prisma.$transaction([...number(10_000), ...number(0)]);
  }

  async transitionStatus(user: SessionUser, id: string, newStatus: ReleaseStatus, note?: string) {
    if (newStatus === 'SUBMITTED') {
      throw new BadRequestException('Para enviar às lojas, use a ação de envio do lançamento.');
    }
    if (!AUTHOR_STATUSES.includes(newStatus) && !hasPermission(user, 'release:approve:tenant')) {
      throw new ForbiddenException('Só quem revisa lançamentos pode fazer isso.');
    }
    return this.applyTransition(user.tenantId, id, newStatus, user.id, note?.trim() || undefined);
  }

  /** Moves an approved release to SUBMITTED and queues its delivery to the DSPs. */
  async submit(tenantId: string, id: string, userId: string) {
    const release = await this.prisma.release.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: DELIVERY_INCLUDE,
    });
    if (!release) throw new NotFoundException('Lançamento não encontrado.');

    // Same checks the worker runs, so the user sees what is missing now instead of a failed job later
    const problems = submitProblems(release);
    if (problems.length) throw new BadRequestException(problems.join(' '));

    const updated = await this.applyTransition(tenantId, id, 'SUBMITTED', userId);
    try {
      await this.syncQueue.add(
        'submit',
        { releaseId: id, tenantId, action: 'submit' },
        { attempts: 5, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 1000 },
      );
    } catch (err) {
      // Never leave a release marked SUBMITTED that nothing will deliver
      await this.prisma.release.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: release.status, updatedBy: userId } });
      await this.prisma.auditLog.create({
        data: {
          tenantId,
          actorId: userId,
          action: 'release.status_changed',
          resource: 'Release',
          resourceId: id,
          before: { status: 'SUBMITTED' },
          after: { status: release.status, note: 'O envio não entrou na fila. Tente de novo.' },
        },
      });
      throw err;
    }
    return updated;
  }

  private async applyTransition(tenantId: string, id: string, newStatus: ReleaseStatus, userId: string, note?: string) {
    const release = await this.findOne(tenantId, id);
    const allowed = ALLOWED_STATUS_TRANSITIONS[release.status as ReleaseStatus] ?? [];
    if (!allowed.includes(newStatus)) {
      throw new BadRequestException(`Um lançamento em ${release.status} não pode ir para ${newStatus}.`);
    }

    const updated = await this.prisma.release.update({
      where: { id, status: release.status }, // two people at once: the second one gets a 409
      data: {
        status: newStatus,
        updatedBy: userId,
        ...(newStatus === 'DELIVERED' && { distributionDeliveredAt: new Date() }),
        ...(newStatus === 'LIVE' && { liveSince: new Date() }),
      },
    });

    // Audit
    await this.prisma.auditLog.create({
      data: {
        tenantId,
        actorId: userId,
        action: 'release.status_changed',
        resource: 'Release',
        resourceId: id,
        before: { status: release.status },
        after: { status: newStatus, ...(note && { note }) },
      },
    });

    const title = AUTHOR_NOTICE[newStatus];
    if (title && release.createdBy && release.createdBy !== userId) {
      await this.prisma.notification.create({
        data: {
          tenantId,
          userId: release.createdBy,
          type: 'APPROVAL_DECISION',
          channel: 'IN_APP',
          title: `${release.title}: ${title}`,
          body: note ?? '',
          data: { releaseId: id },
        },
      });
    }

    return updated;
  }

  async remove(tenantId: string, id: string, userId: string) {
    const release = await this.findOne(tenantId, id);
    if (['SUBMITTED', 'DELIVERED', 'LIVE', 'TAKEDOWN_REQUESTED'].includes(release.status)) {
      throw new BadRequestException('Este lançamento já foi para as lojas. Peça a retirada antes de excluir.');
    }
    // Never reached a store: its tracks go too, and UPC and ISRCs can be used again.
    // Older releases have no delivery date, so every other trace of a delivery counts as well
    const unused =
      !release.distributionDeliveredAt &&
      !release.liveSince &&
      release.status !== 'TAKEN_DOWN' &&
      release.externalMappings.every((m) => m.syncStatus === 'FAILED' && !m.externalReference);
    const data = { deletedAt: new Date(), updatedBy: userId, ...(unused && { upc: null }) };
    const [deleted] = await this.prisma.$transaction([
      this.prisma.release.update({ where: { id, status: release.status }, data }),
      ...(unused
        ? [this.prisma.track.deleteMany({ where: { tenantId, releaseTracks: { some: { releaseId: id }, every: { releaseId: id } } } })]
        : []),
    ]);
    return deleted;
  }

  /**
   * Whitelists the editable fields of a release body (status, tenant and audit fields are never
   * taken from the client) and checks that referenced artist and cover belong to this tenant.
   */
  private async releaseInput(
    tenantId: string,
    dto: Record<string, unknown>,
  ): Promise<Record<string, unknown> & { dspNames?: string[] }> {
    const data: Record<string, unknown> = {};
    for (const k of RELEASE_FIELDS) if (dto[k] !== undefined) data[k] = dto[k];

    if (typeof data['upc'] === 'string') {
      const upc = data['upc'].replace(/\D/g, '');
      if (!isValidGtin(upc)) throw new BadRequestException(`UPC/EAN inválido: ${data['upc']}. Confira os dígitos.`);
      data['upc'] = upc;
    }
    if (data['language'] != null && !isLanguageCode(data['language'])) {
      throw new BadRequestException(`Idioma inválido: ${data['language']}. Use o código ISO, como pt, en ou es.`);
    }
    for (const k of ['releaseDate', 'originalReleaseDate']) {
      if (data[k] == null) continue;
      const date = new Date(data[k] as string);
      if (Number.isNaN(date.getTime())) throw new BadRequestException('Data inválida.');
      data[k] = date;
    }
    if (data['artistId']) {
      const artist = await this.prisma.artist.findFirst({ where: { id: data['artistId'] as string, tenantId, deletedAt: null } });
      if (!artist) throw new BadRequestException('Artista não encontrado.');
    }
    if (data['coverAssetId']) {
      const cover = await this.prisma.asset.findFirst({
        where: { id: data['coverAssetId'] as string, tenantId, assetType: 'COVER_ART', deletedAt: null },
      });
      if (!cover) throw new BadRequestException('Capa não encontrada.');
    }

    const dspNames = dto['dspNames'];
    if (dspNames === undefined) return data;
    if (!Array.isArray(dspNames) || dspNames.some((d) => !DSP_RECIPIENTS[d as string])) {
      throw new BadRequestException(`dspNames deve conter apenas: ${Object.keys(DSP_RECIPIENTS).join(', ')}`);
    }
    return { ...data, dspNames: [...new Set(dspNames as string[])] };
  }
}

const AUTHOR_NOTICE: Partial<Record<ReleaseStatus, string>> = {
  APPROVED: 'aprovado',
  CHANGES_REQUESTED: 'precisa de ajustes',
  REJECTED: 'rejeitado',
};

/** Metadata can change until the release is approved; during the review, only a reviewer changes it. */
export function assertEditable(status: string, reviewer: boolean): void {
  if (status === 'DRAFT' || status === 'CHANGES_REQUESTED' || (status === 'PENDING_REVIEW' && reviewer)) return;
  throw new BadRequestException(
    status === 'PENDING_REVIEW'
      ? 'O lançamento está em revisão. Para editar, espere a resposta de quem revisa.'
      : 'Este lançamento não aceita mais edição. Reabra para ajustes antes de editar.',
  );
}

/** Everything that keeps a release from being delivered, in the words the user sees. */
function submitProblems(release: Parameters<typeof deliveryProblems>[0] & { dspProfiles: { dspName: string; enabled: boolean }[] }): string[] {
  const problems = deliveryProblems(release);
  if (!release.dspProfiles.some((d) => d.enabled && DSP_RECIPIENTS[d.dspName])) problems.push('Nenhuma loja selecionada.');
  return problems;
}

/** UPC (12 digits) or EAN-13 with a valid GS1 check digit. */
export function isValidGtin(code: string): boolean {
  if (!/^\d{12,13}$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

const RELEASE_FIELDS = [
  'artistId', 'title', 'version', 'releaseType', 'catalogNumber', 'upc', 'releaseDate', 'originalReleaseDate',
  'genre', 'subgenre', 'language', 'explicit', 'cLine', 'pLine', 'copyrightYear', 'coverAssetId',
] as const;

/** ISO 639 language, optionally with a region/script subtag (pt, pt-BR, zh-Hant). */
export const isLanguageCode = (v: unknown) => typeof v === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(v);
