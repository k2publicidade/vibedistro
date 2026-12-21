import { readFileSync } from 'fs';
import { join } from 'path';
import { validateXML } from 'xmllint-wasm';
import { batchIdFor, buildDeliveryPackage, deliveryProblems, DSP_RECIPIENTS, type ReleaseForDelivery } from './package';

const xsd = (name: string) => ({ fileName: name, contents: readFileSync(join(__dirname, 'xsd', name), 'utf8') });

const asset = (over: { storageKey: string } & Record<string, unknown>) => ({ checksum: 'b'.repeat(64), fileSizeBytes: 10n, ...over });

const release = (over: Partial<ReleaseForDelivery> = {}): ReleaseForDelivery => ({
  id: 'rel-1',
  title: 'Verao',
  version: null,
  releaseType: 'SINGLE',
  upc: '7891234567895',
  releaseDate: new Date('2027-02-01T00:00:00Z'),
  originalReleaseDate: null,
  genre: 'Pop',
  subgenre: null,
  language: 'pt',
  cLine: null,
  pLine: '2026 Selo X',
  copyrightYear: 2026,
  tenant: { name: 'Selo X' },
  artist: { stageName: 'Artista Y' },
  coverAsset: asset({ storageKey: 'tenants/t1/cover_art/c.png', imageFormat: 'PNG', widthPx: 3000, heightPx: 3000 }),
  countryRestrictions: [],
  releaseTracks: [
    {
      track: {
        title: 'Verao',
        version: null,
        isrc: 'BRXXX2600010',
        explicit: false,
        language: 'pt',
        pLine: null,
        copyrightYear: null,
        durationMs: null,
        audioAsset: asset({ storageKey: 'tenants/t1/audio/a.flac', audioFormat: 'FLAC', sampleRate: 48_000, bitDepth: 24, channels: 2, durationMs: 181_000 }),
        contributors: [
          { name: 'Feat Z', role: 'FEATURING_ARTIST' },
          { name: 'Comp W', role: 'COMPOSER' },
        ],
      },
    },
  ],
  ...over,
});

const opts = {
  sender: { dpid: 'PADPIDA0000000000V', name: 'VibeDistro' },
  recipient: DSP_RECIPIENTS['spotify']!,
  controlType: 'TestMessage' as const,
  avsVersionId: '4',
  now: new Date('2026-12-21T15:04:05.678Z'),
};

describe('buildDeliveryPackage', () => {
  it('builds a schema-valid ERN plus the list of files to send', async () => {
    const pkg = buildDeliveryPackage(release(), opts);

    expect(pkg.folder).toBe('20261221150405678/7891234567895');
    expect(pkg.files).toEqual([
      { path: 'resources/7891234567895.png', storageKey: 'tenants/t1/cover_art/c.png', sha256: 'b'.repeat(64), sizeBytes: 10 },
      { path: 'resources/BRXXX2600010.flac', storageKey: 'tenants/t1/audio/a.flac', sha256: 'b'.repeat(64), sizeBytes: 10 },
    ]);
    expect(pkg.xml).toContain('<ReleaseType>Single</ReleaseType>');
    expect(pkg.xml).toContain('<URI>resources/BRXXX2600010.flac</URI>');
    expect(pkg.xml).toContain('<Duration>PT3M1S</Duration>'); // from the validated master, not user input
    expect(pkg.xml).toContain('Artista Y feat. Feat Z');

    const { errors } = await validateXML({
      xml: { fileName: 'm.xml', contents: pkg.xml },
      schema: xsd('release-notification.xsd'),
      preload: [xsd('allowed-value-sets.xsd')],
      maxMemoryPages: 16384,
    });
    expect(errors.map((e) => e.rawMessage)).toEqual([]);
  }, 60_000);

  it('honours country restrictions', () => {
    const blocked = buildDeliveryPackage(release({ countryRestrictions: [{ countryCode: 'cu', restricted: true }] }), opts);
    expect(blocked.xml).toContain('<ExcludedTerritoryCode>CU</ExcludedTerritoryCode>');

    const exclusive = buildDeliveryPackage(
      release({ countryRestrictions: [{ countryCode: 'BR', restricted: false }, { countryCode: 'CU', restricted: true }] }),
      opts,
    );
    expect(exclusive.xml).toContain('<TerritoryCode>BR</TerritoryCode>');
    expect(exclusive.xml).not.toContain('Worldwide');
  });

  it('lists every reason a release cannot be delivered and refuses to build it', () => {
    const bad = release({
      upc: null,
      genre: null,
      coverAsset: null,
      releaseTracks: [{ track: { ...release().releaseTracks[0]!.track, isrc: null, audioAsset: null } }],
    });
    expect(deliveryProblems(bad)).toEqual([
      'Release sem UPC/EAN.',
      'Release sem genero.',
      'Capa ausente ou nao validada.',
      'Faixa 1 sem ISRC.',
      'Faixa 1 sem master validado.',
    ]);
    expect(() => buildDeliveryPackage(bad, opts)).toThrow(/nao pode ser entregue/);
  });

  it('never delivers a deleted master or cover', () => {
    const r = release();
    r.coverAsset!.deletedAt = new Date();
    r.releaseTracks[0]!.track.audioAsset!.deletedAt = new Date();
    expect(deliveryProblems(r)).toEqual(['Capa ausente ou nao validada.', 'Faixa 1 sem master validado.']);
  });

  it('uses a sortable UTC timestamp as batch id', () => {
    expect(batchIdFor(new Date('2026-01-02T03:04:05.006Z'))).toBe('20260102030405006');
  });
});
