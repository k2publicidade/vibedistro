import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { isValidGtin, ReleasesService, SYNC_RELEASE_QUEUE } from './releases.service';
import { PrismaService } from '../database/prisma.service';

const mockRelease = {
  id: 'rel-1',
  tenantId: 'tenant-1',
  artistId: 'artist-1',
  title: 'Test Single',
  status: 'DRAFT',
  releaseType: 'SINGLE',
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  artist: { stageName: 'Test Artist' },
  releaseTracks: [],
  dspProfiles: [],
  countryRestrictions: [],
  externalMappings: [],
  approvalFlow: null,
};

const author = { id: 'user-1', tenantId: 'tenant-1', roleSlug: 'catalog_manager', permissions: ['release:update:tenant'] } as any;
const reviewer = { ...author, id: 'user-2', permissions: ['release:update:tenant', 'release:approve:tenant'] };

describe('ReleasesService', () => {
  let service: ReleasesService;
  let prisma: {
    release: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    auditLog: { create: jest.Mock };
    notification: { create: jest.Mock };
    artist: { findFirst: jest.Mock };
    asset: { findFirst: jest.Mock };
    track: { deleteMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let queue: { add: jest.Mock };

  beforeEach(async () => {
    prisma = {
      release: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      auditLog: { create: jest.fn() },
      track: { deleteMany: jest.fn() },
      $transaction: jest.fn((ops) => Promise.all(ops)),
      notification: { create: jest.fn() },
      artist: { findFirst: jest.fn() },
      asset: { findFirst: jest.fn() },
    };
    queue = { add: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReleasesService,
        { provide: PrismaService, useValue: prisma },
        { provide: SYNC_RELEASE_QUEUE, useValue: queue },
      ],
    }).compile();

    service = module.get<ReleasesService>(ReleasesService);
  });

  describe('findAll', () => {
    it('should return paginated releases', async () => {
      prisma.release.findMany.mockResolvedValue([mockRelease]);
      prisma.release.count.mockResolvedValue(1);

      const result = await service.findAll('tenant-1', { page: 1, perPage: 20 });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      expect(result.meta.page).toBe(1);
      expect(prisma.release.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1' }) }),
      );
    });

    it('should filter by status', async () => {
      prisma.release.findMany.mockResolvedValue([]);
      prisma.release.count.mockResolvedValue(0);

      await service.findAll('tenant-1', { status: 'LIVE' });

      expect(prisma.release.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ status: 'LIVE' }) }),
      );
    });
  });

  describe('findOne', () => {
    it('should return a release by id', async () => {
      prisma.release.findFirst.mockResolvedValue(mockRelease);

      const result = await service.findOne('tenant-1', 'rel-1');
      expect(result.id).toBe('rel-1');
    });

    it('should throw NotFoundException for missing release', async () => {
      prisma.release.findFirst.mockResolvedValue(null);

      await expect(service.findOne('tenant-1', 'missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('should create a release with DRAFT status', async () => {
      prisma.release.create.mockResolvedValue(mockRelease);
      prisma.artist.findFirst.mockResolvedValue({ id: 'a1' });

      const result = await service.create('tenant-1', { title: 'New', artistId: 'a1', releaseType: 'SINGLE' }, 'user-1');
      expect(prisma.release.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tenantId: 'tenant-1', status: 'DRAFT', createdBy: 'user-1' }),
        }),
      );
    });
  });

  describe('transitionStatus', () => {
    it('should allow DRAFT -> PENDING_REVIEW', async () => {
      prisma.release.findFirst.mockResolvedValue(mockRelease);
      prisma.release.update.mockResolvedValue({ ...mockRelease, status: 'PENDING_REVIEW' });
      prisma.auditLog.create.mockResolvedValue({});

      const result = await service.transitionStatus(author, 'rel-1', 'PENDING_REVIEW');
      expect(result.status).toBe('PENDING_REVIEW');
    });

    it('should reject invalid transitions (DRAFT -> LIVE)', async () => {
      prisma.release.findFirst.mockResolvedValue(mockRelease);

      await expect(
        service.transitionStatus(reviewer, 'rel-1', 'LIVE'),
      ).rejects.toThrow(BadRequestException);
    });

    it('lets only a reviewer approve, and tells the author', async () => {
      const pending = { ...mockRelease, status: 'PENDING_REVIEW', createdBy: 'user-1' };
      prisma.release.findFirst.mockResolvedValue(pending);
      prisma.release.update.mockResolvedValue({ ...pending, status: 'APPROVED' });

      await expect(service.transitionStatus(author, 'rel-1', 'APPROVED')).rejects.toThrow(ForbiddenException);
      expect(prisma.release.update).not.toHaveBeenCalled();

      await service.transitionStatus(reviewer, 'rel-1', 'APPROVED');
      expect(prisma.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 'user-1', data: { releaseId: 'rel-1' } }) });
    });
  });

  describe('submit', () => {
    const track = { isrc: 'BRXXX2600001', audioAsset: { checksum: 'x', sampleRate: 44_100 }, contributors: [] };
    const approved = {
      ...mockRelease,
      status: 'APPROVED',
      upc: '7891234567895',
      genre: 'Pop',
      tenant: { name: 'Selo' },
      coverAsset: { checksum: 'y', widthPx: 3000 },
      dspProfiles: [{ dspName: 'spotify', enabled: true }],
      releaseTracks: [{ track }],
    };

    beforeEach(() => {
      prisma.release.findFirst.mockResolvedValue(approved);
      prisma.release.update.mockImplementation(({ data }) => ({ ...approved, ...data }));
      prisma.auditLog.create.mockResolvedValue({});
    });

    it('marks the release SUBMITTED and queues the delivery job', async () => {
      const result = await service.submit('tenant-1', 'rel-1', 'user-1');

      expect(result.status).toBe('SUBMITTED');
      expect(queue.add).toHaveBeenCalledWith(
        'submit',
        { releaseId: 'rel-1', tenantId: 'tenant-1', action: 'submit' },
        expect.objectContaining({ attempts: 5 }),
      );
    });

    it('rolls the status back when the job cannot be queued', async () => {
      queue.add.mockRejectedValue(new Error('redis down'));

      await expect(service.submit('tenant-1', 'rel-1', 'user-1')).rejects.toThrow('redis down');
      expect(prisma.release.updateMany).toHaveBeenLastCalledWith({
        where: { id: 'rel-1', status: 'SUBMITTED' },
        data: { status: 'APPROVED', updatedBy: 'user-1' },
      });
      expect(prisma.auditLog.create.mock.lastCall[0].data.after).toMatchObject({ status: 'APPROVED' });
    });

    it.each([
      ['no cover', { coverAsset: null }, /capa/],
      ['no tracks', { releaseTracks: [] }, /Nenhuma faixa/],
      ['no UPC', { upc: null }, /UPC/],
      ['a track without ISRC', { releaseTracks: [{ track: { ...track, isrc: null } }] }, /ISRC/],
      ['a track without master', { releaseTracks: [{ track: { ...track, audioAsset: null } }] }, /master/],
      ['no direct-delivery DSP', { dspProfiles: [{ dspName: 'tidal', enabled: true }] }, /loja/],
    ])('refuses to submit a release with %s', async (_label, patch, reason) => {
      prisma.release.findFirst.mockResolvedValue({ ...approved, ...patch });

      await expect(service.submit('tenant-1', 'rel-1', 'user-1')).rejects.toThrow(reason);
      expect(queue.add).not.toHaveBeenCalled();
      expect(prisma.release.update).not.toHaveBeenCalled();
    });

    it('refuses to submit a release that was not approved', async () => {
      prisma.release.findFirst.mockResolvedValue({ ...approved, status: 'DRAFT' });

      await expect(service.submit('tenant-1', 'rel-1', 'user-1')).rejects.toThrow(BadRequestException);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('cannot be bypassed through the generic status endpoint', async () => {
      await expect(
        service.transitionStatus(reviewer, 'rel-1', 'SUBMITTED'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.release.update).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('should reject edits on LIVE releases', async () => {
      prisma.release.findFirst.mockResolvedValue({ ...mockRelease, status: 'LIVE' });

      await expect(
        service.update('tenant-1', 'rel-1', { title: 'New Name' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('update by status', () => {
    it.each([
      ['DRAFT', false, true], ['CHANGES_REQUESTED', false, true], ['PENDING_REVIEW', false, false],
      ['PENDING_REVIEW', true, true], ['APPROVED', true, false], ['SUBMITTED', true, false],
    ])('%s, reviewer=%s: editable=%s', async (status, isReviewer, editable) => {
      prisma.release.findFirst.mockResolvedValue({ ...mockRelease, status });
      const edit = service.update('tenant-1', 'rel-1', { title: 'Novo' }, 'user-1', isReviewer);
      if (editable) await expect(edit).resolves.not.toThrow();
      else await expect(edit).rejects.toThrow(BadRequestException);
    });
  });

  describe('remove', () => {
    it('should soft-delete a DRAFT release', async () => {
      prisma.release.findFirst.mockResolvedValue(mockRelease);
      prisma.release.update.mockResolvedValue({ ...mockRelease, deletedAt: new Date() });

      await service.remove('tenant-1', 'rel-1', 'user-1');
      expect(prisma.release.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ deletedAt: expect.any(Date), upc: null }),
        }),
      );
      expect(prisma.track.deleteMany).toHaveBeenCalled();
    });

    it('keeps codes and tracks of a release a store already received', async () => {
      prisma.release.findFirst.mockResolvedValue({ ...mockRelease, status: 'TAKEN_DOWN', distributionDeliveredAt: new Date() });

      await service.remove('tenant-1', 'rel-1', 'user-1');
      expect(prisma.release.update.mock.lastCall[0].data).not.toHaveProperty('upc');
      expect(prisma.track.deleteMany).not.toHaveBeenCalled();
    });

    it.each([
      [{ status: 'TAKEN_DOWN' }],
      [{ status: 'CHANGES_REQUESTED', externalMappings: [{ syncStatus: 'FAILED', externalReference: 'deliveries/spotify/1/2' }] }],
    ])('keeps the tracks when an older release shows a trace of delivery: %j', async (over) => {
      prisma.release.findFirst.mockResolvedValue({ ...mockRelease, ...over });
      await service.remove('tenant-1', 'rel-1', 'user-1');
      expect(prisma.track.deleteMany).not.toHaveBeenCalled();
    });

    it('should reject deleting LIVE releases', async () => {
      prisma.release.findFirst.mockResolvedValue({ ...mockRelease, status: 'LIVE' });

      await expect(service.remove('tenant-1', 'rel-1', 'user-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('create input', () => {
    it('stores the selected DSPs and a normalized UPC', async () => {
      prisma.release.create.mockResolvedValue({ id: 'rel-2' });
      await service.create('tenant-1', { title: 'X', upc: '0 36000 29145 2', dspNames: ['spotify'] }, 'user-1');
      expect(prisma.release.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ upc: '036000291452', dspProfiles: { create: [{ dspName: 'spotify' }] } }),
      });
    });

    it('ignores fields the client may not set (status, tenant, audit)', async () => {
      prisma.release.create.mockResolvedValue({ id: 'rel-2' });
      await service.create('tenant-1', { title: 'X', status: 'APPROVED', tenantId: 'other', createdBy: 'x' }, 'user-1');
      expect(prisma.release.create).toHaveBeenCalledWith({
        data: { tenantId: 'tenant-1', createdBy: 'user-1', status: 'DRAFT', language: 'pt', title: 'X' },
      });
    });

    it('only accepts a cover and an artist of the same tenant', async () => {
      prisma.asset.findFirst.mockResolvedValue(null);
      await expect(service.create('tenant-1', { title: 'X', coverAssetId: 'foreign' }, 'u')).rejects.toThrow(/Capa/);
      expect(prisma.asset.findFirst).toHaveBeenCalledWith({
        where: { id: 'foreign', tenantId: 'tenant-1', assetType: 'COVER_ART', deletedAt: null },
      });
      prisma.artist.findFirst.mockResolvedValue(null);
      await expect(service.create('tenant-1', { title: 'X', artistId: 'foreign' }, 'u')).rejects.toThrow(/Artista/);
    });

    it.each([
      [{ language: 'Portugues' }, /Idioma/],
      [{ upc: '036000291453' }, /UPC/],
      [{ dspNames: ['napster'] }, /dspNames/],
      [{ releaseDate: '31/02/2027x' }, /Data/],
    ])('rejects bad input %j', async (dto, reason) => {
      await expect(service.create('tenant-1', { title: 'X', ...dto }, 'user-1')).rejects.toThrow(reason);
    });
  });

  it('validates GTIN check digits', () => {
    expect(isValidGtin('036000291452')).toBe(true); // UPC-A
    expect(isValidGtin('4006381333931')).toBe(true); // EAN-13
    expect(isValidGtin('4006381333932')).toBe(false);
  });
});
