import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { isLanguageCode } from '../releases/releases.service';

@Injectable()
export class TracksService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(tenantId: string, q: any) {
    const page = Number(q.page) || 1;
    const perPage = Number(q.perPage) || 20;
    const skip = (page - 1) * perPage;
    const where = { tenantId, deletedAt: null };
    const [data, total] = await Promise.all([
      this.prisma.track.findMany({ where, skip, take: perPage }),
      this.prisma.track.count({ where }),
    ]);
    return { data, meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) } };
  }

  async findOne(tenantId: string, id: string) {
    const t = await this.prisma.track.findFirst({
      where: { id, tenantId, deletedAt: null },
      include: { contributors: true },
    });
    if (!t) throw new NotFoundException('Track not found');
    return t;
  }

  async create(tenantId: string, dto: any, createdBy: string) {
    const data = await this.trackData(tenantId, dto);
    data.isrc ??= await this.nextIsrc();

    const releaseId: string | undefined = dto.releaseId;
    if (releaseId) {
      const release = await this.prisma.release.findFirst({ where: { id: releaseId, tenantId, deletedAt: null } });
      if (!release) throw new BadRequestException('Release not found');
    }

    return this.prisma.track.create({
      data: {
        ...data,
        tenantId,
        createdBy,
        ...(releaseId && {
          releaseTracks: {
            create: {
              releaseId,
              trackNumber: Number(dto.trackNumber) || 1,
              discNumber: Number(dto.discNumber) || 1,
            },
          },
        }),
      } as any, // body fields are whitelisted by trackData()
    });
  }

  async update(tenantId: string, id: string, dto: any, updatedBy: string) {
    await this.findOne(tenantId, id);
    const data = await this.trackData(tenantId, dto);
    return this.prisma.track.update({ where: { id }, data: { ...data, updatedBy } });
  }

  /** Only editable fields from the request body; the audio asset must be this tenant's validated master. */
  private async trackData(tenantId: string, dto: any): Promise<Record<string, any>> {
    const data: Record<string, any> = {};
    for (const k of TRACK_FIELDS) if (dto[k] !== undefined) data[k] = dto[k];

    if (data.isrc !== undefined && data.isrc !== null) {
      data.isrc = String(data.isrc).replace(/-/g, '').toUpperCase();
      if (!ISRC_RE.test(data.isrc)) throw new BadRequestException(`ISRC invalido: ${dto.isrc} (formato CCXXXYYNNNNN)`);
    }
    if (data.language !== undefined && data.language !== null && !isLanguageCode(data.language)) {
      throw new BadRequestException(`Idioma invalido: ${data.language} (use codigo ISO, ex.: pt, en, es)`);
    }
    if (data.audioAssetId) {
      const asset = await this.prisma.asset.findFirst({
        where: { id: data.audioAssetId, tenantId, assetType: 'AUDIO', deletedAt: null },
      });
      if (!asset) throw new BadRequestException('Audio asset not found');
      data.durationMs ??= asset.durationMs;
    }
    return data;
  }

  /**
   * Next ISRC under our own registrant code (ISRC_REGISTRANT_PREFIX = country + registrant, e.g. "BRABC",
   * assigned by Pro-Musica Brasil). Without it no code is invented: the track stays without ISRC
   * and the release cannot be submitted until one is entered.
   * shortcut: highest code issued this year + 1; two concurrent inserts can pick the same code and one
   * fails on the unique index (retry it); move to a DB sequence if volume makes that common.
   */
  private async nextIsrc(): Promise<string | null> {
    const prefix = process.env['ISRC_REGISTRANT_PREFIX']?.toUpperCase();
    if (!prefix) return null;
    if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(prefix)) throw new Error(`ISRC_REGISTRANT_PREFIX invalido: ${prefix}`);
    const stem = `${prefix}${new Date().getFullYear().toString().slice(-2)}`;
    const last = await this.prisma.track.findFirst({
      where: { isrc: { startsWith: stem } },
      orderBy: { isrc: 'desc' },
      select: { isrc: true },
    });
    const next = (last ? Number(last.isrc!.slice(-5)) : 0) + 1;
    if (next > 99_999) throw new BadRequestException(`Sequencia de ISRC ${stem} esgotada neste ano`);
    return `${stem}${String(next).padStart(5, '0')}`;
  }
}

const ISRC_RE = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

const TRACK_FIELDS = [
  'title', 'version', 'isrc', 'explicit', 'language', 'durationMs', 'bpm', 'keySignature',
  'cLine', 'pLine', 'copyrightYear', 'publisherName', 'publishingIpi', 'audioAssetId',
] as const;
