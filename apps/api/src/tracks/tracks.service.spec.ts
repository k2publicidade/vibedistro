import { BadRequestException } from '@nestjs/common';
import { TracksService } from './tracks.service';

describe('TracksService.create', () => {
  const prisma = {
    track: { create: jest.fn(), findFirst: jest.fn(), delete: jest.fn() },
    releaseTrack: { aggregate: jest.fn(), findMany: jest.fn() },
    release: { findFirst: jest.fn() },
    asset: { findFirst: jest.fn() },
  };
  const service = new TracksService(prisma as any);

  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env['ISRC_REGISTRANT_PREFIX'];
    prisma.track.create.mockImplementation(({ data }) => data);
  });

  it('links the track to its release and takes the duration from the validated master', async () => {
    prisma.release.findFirst.mockResolvedValue({ id: 'rel-1', status: 'DRAFT' });
    prisma.asset.findFirst.mockResolvedValue({ id: 'a1', durationMs: 181_000 });

    const data = await service.create(
      't1',
      { title: 'Faixa', releaseId: 'rel-1', trackNumber: 2, audioAssetId: 'a1', isrc: 'br-abc-26-00001', tenantId: 'other' },
      'u1',
    );

    expect(data).toMatchObject({
      tenantId: 't1', // body cannot pick another tenant
      title: 'Faixa',
      isrc: 'BRABC2600001',
      durationMs: 181_000,
      releaseTracks: { create: { releaseId: 'rel-1', trackNumber: 2, discNumber: 1 } },
    });
    expect(prisma.asset.findFirst).toHaveBeenCalledWith({
      where: { id: 'a1', tenantId: 't1', assetType: 'AUDIO', deletedAt: null },
    });
  });

  it('puts a new track after the last one and stores its credits', async () => {
    prisma.release.findFirst.mockResolvedValue({ id: 'rel-1', status: 'DRAFT' });
    prisma.releaseTrack.aggregate.mockResolvedValue({ _max: { trackNumber: 3 } });
    const contributors = [{ name: ' Ana ', role: 'COMPOSER' }];
    const data: any = await service.create('t1', { title: 'X', releaseId: 'rel-1', contributors }, 'u1');
    expect(data.releaseTracks.create.trackNumber).toBe(4);
    expect(data.contributors.create).toEqual([{ tenantId: 't1', name: 'Ana', role: 'COMPOSER' }]);
    await expect(service.create('t1', { title: 'X', contributors: [{ name: 'Ana', role: 'DJ' }] }, 'u1')).rejects.toThrow(BadRequestException);
  });

  it('does not touch the tracks of an approved release', async () => {
    prisma.track.findFirst.mockResolvedValue({ id: 'trk' });
    prisma.releaseTrack.findMany.mockResolvedValue([{ release: { status: 'APPROVED' } }]);
    await expect(service.remove('t1', 'trk', true)).rejects.toThrow(BadRequestException);
    await expect(service.update('t1', 'trk', { title: 'Y' }, 'u1', true)).rejects.toThrow(BadRequestException);
    expect(prisma.track.delete).not.toHaveBeenCalled();
  });

  it('issues the next ISRC under our registrant code', async () => {
    process.env['ISRC_REGISTRANT_PREFIX'] = 'brabc';
    const yy = new Date().getFullYear().toString().slice(-2);
    prisma.track.findFirst.mockResolvedValue({ isrc: `BRABC${yy}00041` }); // highest issued, even if entered by hand
    const data = await service.create('t1', { title: 'X' }, 'u1');
    expect(data.isrc).toBe(`BRABC${new Date().getFullYear().toString().slice(-2)}00042`);
  });

  it('never invents an ISRC without a registrant code', async () => {
    const data = await service.create('t1', { title: 'X' }, 'u1');
    expect(data.isrc).toBeNull();
  });

  it.each([
    [{ isrc: 'BR-VBD-26-1' }],
    [{ language: 'Portugues' }],
    [{ releaseId: 'missing' }],
    [{ audioAssetId: 'someone-elses' }],
  ])('rejects %j', async (dto) => {
    prisma.release.findFirst.mockResolvedValue(null);
    prisma.asset.findFirst.mockResolvedValue(null);
    await expect(service.create('t1', { title: 'X', ...dto }, 'u1')).rejects.toThrow(BadRequestException);
  });
});
