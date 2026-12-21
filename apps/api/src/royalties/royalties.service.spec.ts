import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { RoyaltiesService } from './royalties.service';
import { PrismaService } from '../database/prisma.service';

const sum = (gross: number, net = gross, streams = 0) => ({
  streams: BigInt(streams),
  grossRevenueCents: BigInt(gross),
  netRevenueCents: BigInt(net),
});

describe('RoyaltiesService', () => {
  let service: RoyaltiesService;
  let prisma: {
    royaltyEntry: { groupBy: jest.Mock };
    royaltyStatement: { groupBy: jest.Mock; findMany: jest.Mock; findFirst: jest.Mock };
    track: { findMany: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      royaltyEntry: { groupBy: jest.fn() },
      royaltyStatement: { groupBy: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
      track: { findMany: jest.fn() },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [RoyaltiesService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(RoyaltiesService);
  });

  it('keeps one total per currency and splits open from closed statements', async () => {
    prisma.royaltyEntry.groupBy.mockResolvedValue([{ currency: 'USD', _sum: sum(1000, 850) }]);
    prisma.royaltyStatement.groupBy.mockResolvedValue([
      { currency: 'USD', status: 'FINAL', _sum: { totalRevenueCents: 700n } },
      { currency: 'USD', status: 'DRAFT', _sum: { totalRevenueCents: 200n } },
      { currency: 'USD', status: 'DISPUTED', _sum: { totalRevenueCents: 100n } },
      { currency: 'BRL', status: 'FINAL', _sum: { totalRevenueCents: 5000n } },
    ]);
    prisma.royaltyStatement.findMany.mockResolvedValue([{ period: '2026-02' }, { period: '2026-01' }]);

    expect(await service.getSummary('t1', {})).toEqual({
      periods: ['2026-02', '2026-01'],
      totals: [
        { currency: 'BRL', gross: 0, net: 0, open: 0, closed: 5000 },
        { currency: 'USD', gross: 1000, net: 850, open: 300, closed: 700 },
      ],
    });
  });

  it('groups tracks by artist, keeps lines outside the catalog and shares each currency on its own', async () => {
    prisma.royaltyEntry.groupBy.mockResolvedValue([
      { trackIsrc: 'A', currency: 'USD', _sum: sum(300, 300, 3) },
      { trackIsrc: 'B', currency: 'USD', _sum: sum(300, 200, 4) },
      { trackIsrc: 'X', currency: 'USD', _sum: sum(400) },
      { trackIsrc: 'A', currency: 'BRL', _sum: sum(50) },
    ]);
    const artist = { id: 'a1', stageName: 'Ana' };
    const releaseTracks = [{ release: { artist } }];
    prisma.track.findMany.mockResolvedValue([{ isrc: 'A', releaseTracks }, { isrc: 'B', releaseTracks }]);

    expect((await service.getByArtist('t1', {})).data).toEqual([
      { artist, currency: 'USD', streams: 7, gross: 600, net: 500, percentage: 60 },
      { artist: null, currency: 'USD', streams: 0, gross: 400, net: 400, percentage: 40 },
      { artist, currency: 'BRL', streams: 0, gross: 50, net: 50, percentage: 100 },
    ]);
    expect(prisma.track.findMany.mock.calls[0][0].where.tenantId).toBe('t1');
  });

  it('reads a statement and its track titles inside the tenant only', async () => {
    prisma.royaltyStatement.findFirst.mockResolvedValue({
      id: 's1', totalRevenueCents: 10n,
      entries: [{ id: 'e1', trackIsrc: 'A', streams: 1n, grossRevenueCents: 10n, netRevenueCents: 8n }],
    });
    prisma.track.findMany.mockResolvedValue([{ isrc: 'A', title: 'Faixa' }]);

    const detail = await service.getStatementDetail('t1', 's1');

    expect(prisma.royaltyStatement.findFirst.mock.calls[0][0].where).toEqual({ id: 's1', tenantId: 't1' });
    expect(prisma.track.findMany.mock.calls[0][0].where).toEqual({ isrc: { in: ['A'] }, tenantId: 't1' });
    expect(JSON.parse(JSON.stringify(detail)).entries[0]).toMatchObject({ trackTitle: 'Faixa', netRevenueCents: 8 });

    prisma.royaltyStatement.findFirst.mockResolvedValue(null);
    await expect(service.getStatementDetail('t1', 's2')).rejects.toThrow(NotFoundException);
  });
});
