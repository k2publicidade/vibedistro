import { Injectable, NotFoundException, BadRequestException, Inject } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { deliveryProblems, DSP_RECIPIENTS } from '@vibedistro/integrations';
import { PrismaService } from '../database/prisma.service';
import type { PaginationQuery, ReleaseStatus } from '@vibedistro/types';

export const SYNC_RELEASE_QUEUE = Symbol('SYNC_RELEASE_QUEUE');

const ALLOWED_STATUS_TRANSITIONS: Partial<Record<ReleaseStatus, ReleaseStatus[]>> = {
  DRAFT: ['PENDING_REVIEW'],
  PENDING_REVIEW: ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
  CHANGES_REQUESTED: ['PENDING_REVIEW'],
  APPROVED: ['SCHEDULED', 'SUBMITTED'],
  SCHEDULED: ['SUBMITTED'],
  SUBMITTED: ['DELIVERED'],
  DELIVERED: ['LIVE'],
  LIVE: ['TAKEDOWN_REQUESTED'],
  TAKEDOWN_REQUESTED: ['TAKEN_DOWN'],
};

@Injectable()
export class ReleasesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SYNC_RELEASE_QUEUE) private readonly syncQueue: Queue,
  ) {}

  async findAll(tenantId: string, query: PaginationQuery & { status?: string; artistId?: string }) {
    const { search, sortBy = 'createdAt', sortOrder = 'desc', status, artistId } = query;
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
    if (!release) throw new NotFoundException('Release not found');
    return release;
  }

  async create(tenantId: string, dto: Record<string, unknown>, createdBy: string) {
    const { dspNames, ...data } = await this.releaseInput(tenantId, dto);
    return this.prisma.release.create({
      data: {
        tenantId,
        createdBy,
        status: 'DRAFT',
        ...(data as any),
        ...(dspNames && { dspProfiles: { create: dspNames.map((dspName) => ({ dspName })) } }),
      },
    });
  }

  async update(tenantId: string, id: string, dto: Record<string, unknown>, updatedBy: string) {
    const release = await this.findOne(tenantId, id);
    if (['LIVE', 'TAKEN_DOWN', 'ARCHIVED'].includes(release.status)) {
      throw new BadRequestException(`Cannot edit release in status ${release.status}`);
    }
    const { dspNames, ...data } = await this.releaseInput(tenantId, dto);
    return this.prisma.release.update({
      where: { id },
      data: {
        ...(data as any),
        updatedBy,
        ...(dspNames && { dspProfiles: { deleteMany: {}, create: dspNames.map((dspName) => ({ dspName })) } }),
      },
    });
  }

  async transitionStatus(tenantId: string, id: string, newStatus: ReleaseStatus, userId: string) {
    if (newStatus === 'SUBMITTED') {
      throw new BadRequestException('Use POST /releases/:id/submit to send a release to distribution');
    }
    return this.applyTransition(tenantId, id, newStatus, userId);
  }

  /** Moves an approved release to SUBMITTED and queues its delivery to the DSPs. */
  async submit(tenantId: string, id: string, userId: string) {
    const release = await this.prisma.release.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: {
        tenant: { select: { name: true } },
        artist: { select: { stageName: true } },
        coverAsset: true,
        countryRestrictions: true,
        dspProfiles: true,
        releaseTracks: { include: { track: { include: { contributors: true, audioAsset: true } } } },
      },
    });
    if (!release) throw new NotFoundException('Release not found');

    // Same checks the worker runs, so the user sees what is missing now instead of a failed job later
    const problems = deliveryProblems(release);
    if (!release.dspProfiles.some((d) => d.enabled && DSP_RECIPIENTS[d.dspName])) {
      problems.push(`Selecione ao menos uma DSP com entrega direta (${Object.keys(DSP_RECIPIENTS).join(', ')}).`);
    }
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
      await this.prisma.release.update({ where: { id }, data: { status: release.status, updatedBy: userId } });
      throw err;
    }
    return updated;
  }

  private async applyTransition(tenantId: string, id: string, newStatus: ReleaseStatus, userId: string) {
    const release = await this.findOne(tenantId, id);
    const allowed = ALLOWED_STATUS_TRANSITIONS[release.status as ReleaseStatus] ?? [];
    if (!allowed.includes(newStatus)) {
      throw new BadRequestException(`Cannot transition from ${release.status} to ${newStatus}`);
    }

    const updated = await this.prisma.release.update({
      where: { id },
      data: { status: newStatus, updatedBy: userId },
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
        after: { status: newStatus },
      },
    });

    return updated;
  }

  async remove(tenantId: string, id: string, userId: string) {
    const release = await this.findOne(tenantId, id);
    if (release.status === 'LIVE') {
      throw new BadRequestException('Cannot delete a live release. Request takedown first.');
    }
    return this.prisma.release.update({
      where: { id },
      data: { deletedAt: new Date(), updatedBy: userId },
    });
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
      if (!isValidGtin(upc)) throw new BadRequestException(`UPC/EAN invalido: ${data['upc']}`);
      data['upc'] = upc;
    }
    if (data['language'] != null && !isLanguageCode(data['language'])) {
      throw new BadRequestException(`Idioma invalido: ${data['language']} (use codigo ISO, ex.: pt, en, es)`);
    }
    if (data['artistId']) {
      const artist = await this.prisma.artist.findFirst({ where: { id: data['artistId'] as string, tenantId, deletedAt: null } });
      if (!artist) throw new BadRequestException('Artist not found');
    }
    if (data['coverAssetId']) {
      const cover = await this.prisma.asset.findFirst({
        where: { id: data['coverAssetId'] as string, tenantId, assetType: 'COVER_ART', deletedAt: null },
      });
      if (!cover) throw new BadRequestException('Cover asset not found');
    }

    const dspNames = dto['dspNames'];
    if (dspNames === undefined) return data;
    if (!Array.isArray(dspNames) || dspNames.some((d) => !DSP_RECIPIENTS[d as string])) {
      throw new BadRequestException(`dspNames deve conter apenas: ${Object.keys(DSP_RECIPIENTS).join(', ')}`);
    }
    return { ...data, dspNames: [...new Set(dspNames as string[])] };
  }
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
