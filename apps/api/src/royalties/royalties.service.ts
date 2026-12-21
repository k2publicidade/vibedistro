import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

const REVENUE = { streams: true, grossRevenueCents: true, netRevenueCents: true } as const;

const revenue = (sum: { streams: bigint | null; grossRevenueCents: bigint | null; netRevenueCents: bigint | null }) => ({
  streams: Number(sum.streams ?? 0),
  gross: Number(sum.grossRevenueCents ?? 0),
  net: Number(sum.netRevenueCents ?? 0),
});

/** Adds each row's share of the gross revenue in its own currency, largest first. */
function withShare<T extends { currency: string; gross: number }>(rows: T[]) {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.currency, (totals.get(r.currency) ?? 0) + r.gross);
  return rows
    .map((r) => ({ ...r, percentage: totals.get(r.currency) ? (r.gross / totals.get(r.currency)!) * 100 : 0 }))
    .sort((a, b) => b.gross - a.gross);
}

/** Stores report in different currencies, so amounts are never added up across them. */
@Injectable()
export class RoyaltiesService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(tenantId: string, query: { period?: string }) {
    const where = { tenantId, ...(query.period && { period: query.period }) };

    const [entries, statements, periods] = await Promise.all([
      this.prisma.royaltyEntry.groupBy({ by: ['currency'], where, _sum: REVENUE }),
      this.prisma.royaltyStatement.groupBy({ by: ['currency', 'status'], where, _sum: { totalRevenueCents: true } }),
      this.prisma.royaltyStatement.findMany({
        where: { tenantId },
        distinct: ['period'],
        select: { period: true },
        orderBy: { period: 'desc' },
      }),
    ]);

    const currencies = [...new Set([...statements, ...entries].map((r) => r.currency))].sort();
    const statementTotal = (currency: string, final: boolean) =>
      statements
        .filter((s) => s.currency === currency && (s.status === 'FINAL') === final)
        .reduce((sum, s) => sum + Number(s._sum.totalRevenueCents ?? 0), 0);

    return {
      periods: periods.map((p) => p.period),
      totals: currencies.map((currency) => {
        const entry = entries.find((e) => e.currency === currency);
        return {
          currency,
          gross: Number(entry?._sum.grossRevenueCents ?? 0),
          net: Number(entry?._sum.netRevenueCents ?? 0),
          open: statementTotal(currency, false),
          closed: statementTotal(currency, true),
        };
      }),
    };
  }

  async getStatements(tenantId: string, query: { page?: number; perPage?: number; period?: string; status?: string }) {
    const { period, status } = query;
    const page = Number(query.page) || 1;
    const perPage = Number(query.perPage) || 20;
    const skip = (page - 1) * perPage;

    const where = {
      tenantId,
      ...(period && { period }),
      ...(status && { status: status as any }),
    };

    const [data, total] = await Promise.all([
      this.prisma.royaltyStatement.findMany({
        where,
        skip,
        take: perPage,
        orderBy: { createdAt: 'desc' as const },
      }),
      this.prisma.royaltyStatement.count({ where }),
    ]);

    return {
      data: data.map((s) => ({
        id: s.id,
        period: s.period,
        status: s.status,
        totalRevenueCents: Number(s.totalRevenueCents),
        currency: s.currency,
        processedAt: s.processedAt,
        finalizedAt: s.finalizedAt,
        createdAt: s.createdAt,
      })),
      meta: { total, page, perPage, totalPages: Math.ceil(total / perPage) },
    };
  }

  async getStatementDetail(tenantId: string, id: string) {
    const statement = await this.prisma.royaltyStatement.findFirst({
      where: { id, tenantId },
      // shortcut: sends every line, so totals and the CSV are complete; page it when statements pass ~20k lines
      include: { entries: { orderBy: { grossRevenueCents: 'desc' as const } } },
    });
    if (!statement) throw new NotFoundException('Extrato não encontrado.');

    const isrcs = [...new Set(statement.entries.flatMap((e) => e.trackIsrc ?? []))];
    const tracks = await this.prisma.track.findMany({
      where: { isrc: { in: isrcs }, tenantId },
      select: { isrc: true, title: true },
    });
    const titles = new Map(tracks.map((t) => [t.isrc, t.title]));

    return {
      id: statement.id,
      period: statement.period,
      status: statement.status,
      totalRevenueCents: Number(statement.totalRevenueCents),
      currency: statement.currency,
      processedAt: statement.processedAt,
      finalizedAt: statement.finalizedAt,
      createdAt: statement.createdAt,
      entries: statement.entries.map((e) => ({
        id: e.id,
        trackIsrc: e.trackIsrc,
        trackTitle: titles.get(e.trackIsrc) ?? null,
        releaseUpc: e.releaseUpc,
        dspName: e.dspName,
        territory: e.territory,
        period: e.period,
        currency: e.currency,
        streams: Number(e.streams),
        grossRevenueCents: Number(e.grossRevenueCents),
        netRevenueCents: Number(e.netRevenueCents),
      })),
    };
  }

  async getByArtist(tenantId: string, query: { period?: string }) {
    const rows = await this.prisma.royaltyEntry.groupBy({
      by: ['trackIsrc', 'currency'],
      where: { tenantId, ...(query.period && { period: query.period }) },
      _sum: REVENUE,
    });

    const tracks = await this.prisma.track.findMany({
      where: { isrc: { in: [...new Set(rows.flatMap((r) => r.trackIsrc ?? []))] }, tenantId },
      select: {
        isrc: true,
        releaseTracks: {
          select: { release: { select: { artist: { select: { id: true, stageName: true } } } } },
          take: 1,
        },
      },
    });
    const artistOf = new Map(tracks.map((t) => [t.isrc, t.releaseTracks[0]?.release.artist]));

    // `artist` is null for lines whose ISRC is not in the catalog: dropping them would hide money
    const grouped = new Map<string, { artist: { id: string; stageName: string } | null; currency: string; streams: number; gross: number; net: number }>();
    for (const r of rows) {
      const artist = artistOf.get(r.trackIsrc) ?? null;
      const key = `${artist?.id}|${r.currency}`;
      const row = grouped.get(key) ?? { artist, currency: r.currency, streams: 0, gross: 0, net: 0 };
      const add = revenue(r._sum);
      row.streams += add.streams;
      row.gross += add.gross;
      row.net += add.net;
      grouped.set(key, row);
    }

    return { data: withShare([...grouped.values()]) };
  }

  async getByPlatform(tenantId: string, query: { period?: string }) {
    const rows = await this.prisma.royaltyEntry.groupBy({
      by: ['dspName', 'currency'],
      where: { tenantId, ...(query.period && { period: query.period }) },
      _sum: REVENUE,
    });
    return { data: withShare(rows.map((r) => ({ platform: r.dspName, currency: r.currency, ...revenue(r._sum) }))) };
  }
}
