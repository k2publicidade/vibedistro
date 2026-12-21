import { releaseFailedSubmit, syncReleaseProcessor, type DdexSettings } from './sync-release.processor';

const asset = (over: object) => ({ storageKey: 'k', checksum: 'c'.repeat(64), fileSizeBytes: 10n, deletedAt: null, ...over });

const release = {
  id: 'rel-1',
  status: 'SUBMITTED',
  title: 'Verao',
  version: null,
  releaseType: 'SINGLE',
  upc: '036000291452',
  releaseDate: new Date('2027-02-01T00:00:00Z'),
  originalReleaseDate: null,
  genre: 'Pop',
  subgenre: null,
  language: 'pt',
  cLine: null,
  pLine: null,
  copyrightYear: 2026,
  tenant: { name: 'Selo X' },
  artist: { stageName: 'Artista Y' },
  coverAsset: asset({ imageFormat: 'JPEG', widthPx: 3000, heightPx: 3000 }),
  countryRestrictions: [],
  dspProfiles: [{ dspName: 'spotify', enabled: true }],
  releaseTracks: [
    {
      track: {
        title: 'Verao', version: null, isrc: 'BRABC2600001', explicit: false, language: 'pt', pLine: null,
        copyrightYear: null, durationMs: null, contributors: [],
        audioAsset: asset({ audioFormat: 'WAV', sampleRate: 44_100, bitDepth: 16, channels: 2, durationMs: 180_000 }),
      },
    },
  ],
};

const ddex: DdexSettings = { sender: { dpid: 'PADPIDA0000000000V', name: 'VibeDistro' }, controlType: 'TestMessage', avsVersionId: '4' };
const job = { data: { releaseId: 'rel-1', tenantId: 't1', action: 'submit' }, timestamp: Date.now() } as any;

function setup() {
  const prisma = {
    release: { findFirst: jest.fn().mockResolvedValue(release) },
    externalMapping: { findFirst: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
  };
  const storage = { provider: 'local', bucket: 'b', put: jest.fn(), getStream: jest.fn() };
  return { prisma, storage, run: (s = ddex) => syncReleaseProcessor(job, prisma as any, {} as any, storage as any, s) };
}

describe('syncReleaseProcessor submit', () => {
  it('stages the ERN and manifest for each DSP and records it as pending', async () => {
    const { prisma, storage, run } = setup();
    await run();

    const keys = storage.put.mock.calls.map((c) => c[0] as string);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^deliveries\/spotify\/\d{17}\/036000291452\/036000291452\.xml$/);
    expect(keys[1]).toMatch(/manifest\.json$/);
    expect(prisma.externalMapping.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ provider: 'ddex:spotify', syncStatus: 'PENDING', environment: 'SANDBOX' }) }),
    );
  });

  it('does not stage a second package when the job is retried', async () => {
    const { prisma, storage, run } = setup();
    prisma.externalMapping.findFirst.mockResolvedValue({ id: 'm1' });
    await run();
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('does not package a release that was reopened meanwhile', async () => {
    const { prisma, storage, run } = setup();
    prisma.release.findFirst.mockResolvedValue({ ...release, status: 'CHANGES_REQUESTED' });
    await run();
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('records the failure even on a first delivery, then rethrows so BullMQ retries', async () => {
    const { prisma, storage, run } = setup();
    await expect(run({ ...ddex, sender: { dpid: '', name: 'X' } })).rejects.toThrow(/DDEX_SENDER_DPID/);
    expect(storage.put).not.toHaveBeenCalled();
    expect(prisma.externalMapping.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ syncStatus: 'FAILED', lastErrorMessage: expect.stringMatching(/DDEX_SENDER_DPID/) }),
      }),
    );
  });
});

describe('releaseFailedSubmit', () => {
  const failed = (finishedOn?: number) => ({ data: job.data, finishedOn }) as any;
  const setupDb = (count = 1) => ({
    release: { updateMany: jest.fn().mockResolvedValue({ count }), findUnique: jest.fn().mockResolvedValue({ title: 'Verao', createdBy: 'u1' }) },
    notification: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  });

  it('keeps the release submitted while there are attempts left', async () => {
    const db = setupDb();
    await releaseFailedSubmit(failed(), db as any);
    expect(db.release.updateMany).not.toHaveBeenCalled();
  });

  it('reopens the release and tells its author after the last attempt', async () => {
    const db = setupDb();
    await releaseFailedSubmit(failed(1), db as any);
    expect(db.release.updateMany).toHaveBeenCalledWith({
      where: { id: 'rel-1', tenantId: 't1', status: 'SUBMITTED' },
      data: { status: 'APPROVED' },
    });
    expect(db.notification.create).toHaveBeenCalledTimes(1);
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('leaves a release alone if someone already moved it on', async () => {
    const db = setupDb(0);
    await releaseFailedSubmit(failed(1), db as any);
    expect(db.notification.create).not.toHaveBeenCalled();
  });
});
