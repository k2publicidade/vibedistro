import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

const DAYS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

/** Start of the period: 30 days ago when the period is missing or unknown. */
function since(period: string | undefined, times = 1): Date {
  return new Date(Date.now() - (DAYS[period ?? ''] ?? 30) * times * 24 * 60 * 60 * 1000);
}

/** Streams come from the stores' royalty reports, and a period means "reports received since then". */
@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /** No revenue here: it needs the royalty permission, and stores pay in different currencies. */
  async getOverview(tenantId: string, period = '30d') {
    const from = since(period);
    const streamsIn = async (createdAt: { gte: Date; lt?: Date }) => {
      const { _sum } = await this.prisma.royaltyEntry.aggregate({ where: { tenantId, createdAt }, _sum: { streams: true } });
      return Number(_sum.streams ?? 0);
    };

    const [totalStreams, previous, totalArtists, totalReleases] = await Promise.all([
      streamsIn({ gte: from }),
      streamsIn({ gte: since(period, 2), lt: from }),
      this.prisma.artist.count({ where: { tenantId, deletedAt: null } }),
      this.prisma.release.count({ where: { tenantId, status: 'LIVE', deletedAt: null } }),
    ]);

    return {
      totalStreams,
      totalArtists,
      totalReleases,
      // null when there is no earlier number to compare with
      streamsDelta: previous === 0 ? null : ((totalStreams - previous) / previous) * 100,
      period,
    };
  }

  /** Streams per reported month (or quarter), oldest first. */
  async getStreams(tenantId: string, query: { period?: string; artistId?: string; releaseId?: string }) {
    const { period = '30d', artistId, releaseId } = query;

    let trackIsrc: { in: string[] } | undefined;
    if (releaseId || artistId) {
      const tracks = await this.prisma.track.findMany({
        where: {
          tenantId,
          isrc: { not: null },
          releaseTracks: { some: { release: { tenantId, ...(releaseId ? { id: releaseId } : { artistId }) } } },
        },
        select: { isrc: true },
      });
      trackIsrc = { in: tracks.map((t) => t.isrc!) };
    }

    const rows = await this.prisma.royaltyEntry.groupBy({
      by: ['period'],
      where: { tenantId, createdAt: { gte: since(period) }, ...(trackIsrc && { trackIsrc }) },
      _sum: { streams: true },
      orderBy: { period: 'asc' },
    });

    return { data: rows.map((r) => ({ period: r.period, streams: Number(r._sum.streams ?? 0) })), period };
  }

  async getTopReleases(tenantId: string, query: { period?: string; limit?: number }) {
    const { period = '30d' } = query;
    const rows = await this.prisma.royaltyEntry.groupBy({
      by: ['releaseUpc'],
      where: { tenantId, createdAt: { gte: since(period) }, releaseUpc: { not: null } },
      _sum: { streams: true },
      orderBy: { _sum: { streams: 'desc' } },
      take: Number(query.limit) || 10,
    });

    const releases = await this.prisma.release.findMany({
      where: { upc: { in: rows.map((r) => r.releaseUpc!) }, tenantId, deletedAt: null },
      select: { id: true, upc: true, title: true, coverAssetId: true, artist: { select: { stageName: true } } },
    });
    const byUpc = new Map(releases.map(({ upc, ...release }) => [upc, release]));

    return {
      // `release` is null when the store reported a UPC that is not in the catalog
      data: rows.map((r) => ({
        upc: r.releaseUpc,
        streams: Number(r._sum.streams ?? 0),
        release: byUpc.get(r.releaseUpc) ?? null,
      })),
      period,
    };
  }

  async getTopTracks(tenantId: string, query: { period?: string; limit?: number }) {
    const { period = '30d' } = query;
    const rows = await this.prisma.royaltyEntry.groupBy({
      by: ['trackIsrc'],
      where: { tenantId, createdAt: { gte: since(period) }, trackIsrc: { not: null } },
      _sum: { streams: true },
      orderBy: { _sum: { streams: 'desc' } },
      take: Number(query.limit) || 10,
    });

    const tracks = await this.prisma.track.findMany({
      where: { isrc: { in: rows.map((r) => r.trackIsrc!) }, tenantId },
      select: { isrc: true, title: true },
    });
    const titles = new Map(tracks.map((t) => [t.isrc, t.title]));

    return {
      data: rows.map((r) => ({
        isrc: r.trackIsrc,
        streams: Number(r._sum.streams ?? 0),
        title: titles.get(r.trackIsrc) ?? null,
      })),
      period,
    };
  }

  async getPlatforms(tenantId: string, query: { period?: string }) {
    const { period = '30d' } = query;
    const rows = await this.prisma.royaltyEntry.groupBy({
      by: ['dspName'],
      where: { tenantId, createdAt: { gte: since(period) }, dspName: { not: null } },
      _sum: { streams: true },
      orderBy: { _sum: { streams: 'desc' } },
    });

    const platforms = rows.map((r) => ({ platform: r.dspName, streams: Number(r._sum.streams ?? 0) }));
    const total = platforms.reduce((sum, p) => sum + p.streams, 0);

    return {
      data: platforms.map((p) => ({ ...p, percentage: total ? (p.streams / total) * 100 : 0 })),
      period,
    };
  }
}
