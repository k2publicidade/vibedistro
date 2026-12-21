import { readFileSync } from 'fs';
import { join } from 'path';
import { validateXML } from 'xmllint-wasm';
import { buildErn43, isoDuration, type ErnMessage } from './ern43';

const xsd = (name: string) => ({ fileName: name, contents: readFileSync(join(__dirname, 'xsd', name), 'utf8') });
const schema = xsd('release-notification.xsd');
const avs = xsd('allowed-value-sets.xsd');

async function validate(xml: string) {
  const result = await validateXML({
    xml: { fileName: 'message.xml', contents: xml },
    schema,
    preload: [avs],
    maxMemoryPages: 16384,
  });
  return result.errors.map((e) => e.rawMessage);
}

const sha = 'a'.repeat(64);

const message = (overrides: Partial<ErnMessage['release']> = {}): ErnMessage => ({
  messageId: 'VD-20261221-0001',
  createdAt: new Date('2026-12-21T12:00:00Z'),
  sender: { dpid: 'PADPIDA0000000000V', name: 'VibeDistro' },
  recipient: { dpid: 'PADPIDA2011072101T', name: 'Spotify' },
  controlType: 'TestMessage',
  avsVersionId: '4',
  release: {
    upc: '7891234567895',
    title: 'Noites & Dias',
    type: 'Album',
    artistName: 'Banda Teste',
    labelName: 'Selo <Independente>',
    genre: 'Pop',
    subgenre: 'MPB',
    language: 'pt',
    pLine: { year: 2026, text: 'Selo Independente' },
    cLine: { year: 2026, text: 'Selo Independente' },
    releaseDate: '2027-01-15',
    cover: { uri: 'resources/cover.jpg', sha256: sha, sizeBytes: 1_234_567, codec: 'JPEG', width: 3000, height: 3000 },
    territories: ['Worldwide'],
    tracks: [
      {
        isrc: 'BRXXX2600001',
        title: 'Primeira',
        artistName: 'Banda Teste',
        featuredArtists: ['Convidada'],
        contributors: [
          { name: 'Ana Compositora', role: 'COMPOSER' },
          { name: 'Beto Produtor', role: 'PRODUCER' },
          { name: 'Banda Teste', role: 'MAIN_ARTIST' }, // display role, not a contributor credit
        ],
        durationMs: 205_000,
        explicit: true,
        language: 'pt',
        pLine: { year: 2026, text: 'Selo Independente' },
        audio: { uri: 'resources/A1.flac', sha256: sha, sizeBytes: 40_000_000, codec: 'FLAC', sampleRate: 96_000, bitDepth: 24, channels: 2 },
      },
      {
        isrc: 'BRXXX2600002',
        title: 'Segunda',
        version: 'Acustico',
        artistName: 'Banda Teste',
        featuredArtists: [],
        contributors: [],
        durationMs: 3_725_500,
        explicit: false,
        pLine: { text: 'Selo Independente' },
        audio: { uri: 'resources/A2.wav', sha256: sha, sizeBytes: 50_000_000, codec: 'PCM', sampleRate: 44_100, bitDepth: 16, channels: 2 },
      },
    ],
    ...overrides,
  },
});

describe('buildErn43', () => {
  it('produces a message that is valid against the official DDEX ERN 4.3 XSD', async () => {
    expect(await validate(buildErn43(message()))).toEqual([]);
  }, 60_000);

  it('is also valid for a single with explicit territories', async () => {
    const m = message({ type: 'Single', territories: ['BR', 'PT', 'US'] });
    m.release.tracks = [m.release.tracks[0]!];
    expect(await validate(buildErn43(m))).toEqual([]);
  }, 60_000);

  it('is valid when territories are excluded instead of listed', async () => {
    const xml = buildErn43(message({ excludedTerritories: ['CU', 'KP'] }));
    expect(xml).toContain('<ExcludedTerritoryCode>CU</ExcludedTerritoryCode>');
    expect(xml).not.toContain('<TerritoryCode>Worldwide</TerritoryCode>');
    expect(await validate(xml)).toEqual([]);
  }, 60_000);

  it('the schema check really rejects invalid messages', async () => {
    const broken = buildErn43(message()).replace('<ParentalWarningType>NotExplicit</ParentalWarningType>', '');
    expect((await validate(broken)).join()).toMatch(/ParentalWarningType/);
    const badValue = buildErn43(message()).replace('<ReleaseType>Album</ReleaseType>', '<ReleaseType>Disco</ReleaseType>');
    expect((await validate(badValue)).join()).toMatch(/enumeration/);
  }, 60_000);

  it('carries the identifiers and deal terms Spotify requires', () => {
    const xml = buildErn43(message());
    expect(xml).toContain('<ICPN>7891234567895</ICPN>');
    expect(xml).toContain('<ISRC>BRXXX2600001</ISRC>');
    expect(xml).toContain('<PartyId>PADPIDA2011072101T</PartyId>');
    expect(xml).toContain('<MessageControlType>TestMessage</MessageControlType>');
    expect(xml.match(/<CommercialModelType>SubscriptionModel<\/CommercialModelType><UseType>ConditionalDownload<\/UseType><UseType>Stream<\/UseType>/g)).toHaveLength(3);
    expect(xml.match(/<CommercialModelType>AdvertisementSupportedModel<\/CommercialModelType><UseType>Stream<\/UseType>/g)).toHaveLength(3);
    expect(xml.match(/<StartDate>2027-01-15<\/StartDate>/g)).toHaveLength(6);
    expect(xml).toContain('<Role>StudioProducer</Role>');
    expect(xml).not.toContain('MAIN_ARTIST');
  });

  it('escapes XML special characters', () => {
    const xml = buildErn43(message());
    expect(xml).toContain('Noites &amp; Dias');
    expect(xml).toContain('Selo &lt;Independente&gt;');
  });

  it('drops control characters that would make the XML invalid', async () => {
    const xml = buildErn43(message({ title: 'Noites\u0008 Dias\u001F' }));
    expect(xml).toContain('<TitleText>Noites Dias</TitleText>');
    expect(await validate(xml)).toEqual([]);
  }, 60_000);

  it('marks the product explicit when any track is explicit', () => {
    const xml = buildErn43(message());
    expect(xml).toMatch(/<ReleaseReference>R0<\/ReleaseReference>[\s\S]*<ParentalWarningType>Explicit<\/ParentalWarningType>[\s\S]*<\/Release>/);
  });

  it('formats durations as ISO 8601', () => {
    expect(isoDuration(205_000)).toBe('PT3M25S');
    expect(isoDuration(3_725_500)).toBe('PT1H2M6S');
  });
});
