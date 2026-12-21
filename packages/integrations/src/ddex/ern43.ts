/**
 * DDEX ERN 4.3 NewReleaseMessage builder (direct delivery to DSPs, e.g. Spotify).
 * Element order and allowed values follow the official XSD vendored in ./xsd
 * (release-notification.xsd + allowed-value-sets.xsd from ddex.net); the unit test
 * validates every generated message against it.
 */

export interface DdexParty {
  /** DDEX Party ID (DPID), e.g. Spotify = PADPIDA2011072101T */
  dpid: string;
  name: string;
}

export interface DeliveryFile {
  /** Path of the file inside the release folder of the delivery package, e.g. resources/A1.flac */
  uri: string;
  sha256: string;
  sizeBytes: number;
}

export interface ErnContributor {
  name: string;
  /** Our ContributorRole enum (packages/database schema) */
  role: string;
}

export interface ErnTrack {
  isrc: string;
  title: string;
  version?: string;
  artistName: string;
  featuredArtists: string[];
  contributors: ErnContributor[];
  durationMs: number;
  explicit: boolean;
  language?: string;
  pLine: { year?: number; text: string };
  audio: DeliveryFile & { codec: 'PCM' | 'FLAC'; sampleRate: number; bitDepth: number; channels: number };
}

export interface ErnRelease {
  upc: string;
  title: string;
  version?: string;
  type: 'Single' | 'EP' | 'Album';
  artistName: string;
  labelName: string;
  genre: string;
  subgenre?: string;
  language: string;
  pLine: { year?: number; text: string };
  cLine: { year?: number; text: string };
  /** YYYY-MM-DD; also the deal start date (when the release goes live) */
  releaseDate: string;
  originalReleaseDate?: string;
  cover: DeliveryFile & { codec: 'JPEG' | 'PNG'; width: number; height: number };
  tracks: ErnTrack[];
  /** Where the release may be sold: ISO country codes or ['Worldwide'] ... */
  territories: string[];
  /** ... or, when non-empty, worldwide except these ISO country codes (territories is then ignored) */
  excludedTerritories?: string[];
}

export interface ErnMessage {
  messageId: string;
  createdAt: Date;
  sender: DdexParty;
  recipient: DdexParty;
  /** TestMessage for onboarding test deliveries, LiveMessage in production */
  controlType: 'TestMessage' | 'LiveMessage';
  /** Identifier of the AllowedValueSets version; confirm the value with each DSP at onboarding */
  avsVersionId: string;
  release: ErnRelease;
}

/** Our ContributorRole enum → DDEX avs:ContributorRole. Display artists are handled separately. */
const CONTRIBUTOR_ROLE: Record<string, string> = {
  PRODUCER: 'StudioProducer',
  COMPOSER: 'Composer',
  CO_WRITER: 'Composer',
  LYRICIST: 'Lyricist',
  ARRANGER: 'Arranger',
  MIXER: 'MixingEngineer',
  MASTERING_ENGINEER: 'MasteringEngineer',
  RECORDING_ENGINEER: 'RecordingEngineer',
  REMIXER: 'Remixer',
  PERFORMER: 'Performer',
  CONDUCTOR: 'Conductor',
  ORCHESTRA: 'Orchestra',
  PUBLISHER: 'MusicPublisher',
  SUB_PUBLISHER: 'SubPublisher',
};

// Control characters are illegal in XML 1.0 (they sneak in by copy-paste) and would make the file unparseable
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** milliseconds → ISO 8601 duration (PT3M25S), as required by xs:duration */
export function isoDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ''}${m}M${s}S`;
}

const parentalWarning = (explicit: boolean) => (explicit ? 'Explicit' : 'NotExplicit');

export function buildErn43(msg: ErnMessage): string {
  const r = msg.release;
  if (!r.tracks.length) throw new Error('ERN: release has no tracks');

  // ---- Parties: one per distinct name (artists, contributors, label) ----
  const parties = new Map<string, string>(); // name → PartyReference
  const partyRef = (name: string) => {
    if (!parties.has(name)) parties.set(name, `P${parties.size + 1}`);
    return parties.get(name)!;
  };
  const labelRef = partyRef(r.labelName);
  const releaseArtistRef = partyRef(r.artistName);

  const displayArtists = (main: string, featured: string[]) =>
    [
      `<DisplayArtist SequenceNumber="1"><ArtistPartyReference>${partyRef(main)}</ArtistPartyReference><DisplayArtistRole>MainArtist</DisplayArtistRole></DisplayArtist>`,
      ...featured.map(
        (f, i) =>
          `<DisplayArtist SequenceNumber="${i + 2}"><ArtistPartyReference>${partyRef(f)}</ArtistPartyReference><DisplayArtistRole>FeaturedArtist</DisplayArtistRole></DisplayArtist>`,
      ),
    ].join('');

  const displayArtistName = (main: string, featured: string[]) =>
    esc(featured.length ? `${main} feat. ${featured.join(', ')}` : main);

  const title = (t: string, version?: string) =>
    `<DisplayTitleText>${esc(version ? `${t} (${version})` : t)}</DisplayTitleText>` +
    `<DisplayTitle><TitleText>${esc(t)}</TitleText>${version ? `<SubTitle>${esc(version)}</SubTitle>` : ''}</DisplayTitle>`;

  const pLine = (p: { year?: number; text: string }) =>
    `<PLine>${p.year ? `<Year>${p.year}</Year>` : ''}<PLineText>${esc(p.text)}</PLineText></PLine>`;
  const cLine = (c: { year?: number; text: string }) =>
    `<CLine><CLineText>${esc(c.year ? `${c.year} ${c.text}` : c.text)}</CLineText></CLine>`;

  const file = (f: DeliveryFile) =>
    `<File><URI>${esc(f.uri)}</URI><HashSum><Algorithm>SHA-256</Algorithm><HashSumValue>${f.sha256}</HashSumValue></HashSum><FileSize>${f.sizeBytes}</FileSize></File>`;

  // ---- Resources: A1..An sound recordings, then the front cover ----
  const soundRecordings = r.tracks.map((t, i) => {
    const contributors = t.contributors
      .filter((c) => CONTRIBUTOR_ROLE[c.role])
      .map(
        (c, n) =>
          `<Contributor SequenceNumber="${n + 1}"><ContributorPartyReference>${partyRef(c.name)}</ContributorPartyReference><Role>${CONTRIBUTOR_ROLE[c.role]}</Role></Contributor>`,
      )
      .join('');
    return (
      `<SoundRecording>` +
      `<ResourceReference>A${i + 1}</ResourceReference>` +
      `<Type>MusicalWorkSoundRecording</Type>` +
      `<SoundRecordingEdition>` +
      `<ResourceId><ISRC>${esc(t.isrc)}</ISRC></ResourceId>` +
      pLine(t.pLine) +
      `<TechnicalDetails>` +
      `<TechnicalResourceDetailsReference>T${i + 1}</TechnicalResourceDetailsReference>` +
      `<DeliveryFile>` +
      `<Type>AudioFile</Type>` +
      `<AudioCodecType>${t.audio.codec}</AudioCodecType>` +
      `<NumberOfChannels>${t.audio.channels}</NumberOfChannels>` +
      `<SamplingRate UnitOfMeasure="Hz">${t.audio.sampleRate}</SamplingRate>` +
      `<BitsPerSample>${t.audio.bitDepth}</BitsPerSample>` +
      file(t.audio) +
      `</DeliveryFile>` +
      `</TechnicalDetails>` +
      `</SoundRecordingEdition>` +
      title(t.title, t.version) +
      `<DisplayArtistName>${displayArtistName(t.artistName, t.featuredArtists)}</DisplayArtistName>` +
      displayArtists(t.artistName, t.featuredArtists) +
      contributors +
      `<Duration>${isoDuration(t.durationMs)}</Duration>` +
      `<ParentalWarningType>${parentalWarning(t.explicit)}</ParentalWarningType>` +
      (t.language ? `<LanguageOfPerformance>${esc(t.language)}</LanguageOfPerformance>` : '') +
      `</SoundRecording>`
    );
  });

  const coverRef = `A${r.tracks.length + 1}`;
  const image =
    `<Image>` +
    `<ResourceReference>${coverRef}</ResourceReference>` +
    `<Type>FrontCoverImage</Type>` +
    `<ResourceId><ProprietaryId Namespace="DPID:${esc(msg.sender.dpid)}">${esc(r.upc)}-cover</ProprietaryId></ResourceId>` +
    `<TechnicalDetails>` +
    `<TechnicalResourceDetailsReference>T${r.tracks.length + 1}</TechnicalResourceDetailsReference>` +
    `<ImageCodecType>${r.cover.codec}</ImageCodecType>` +
    `<ImageHeight UnitOfMeasure="Pixel">${r.cover.height}</ImageHeight>` +
    `<ImageWidth UnitOfMeasure="Pixel">${r.cover.width}</ImageWidth>` +
    file(r.cover) +
    `</TechnicalDetails>` +
    `</Image>`;

  // ---- Releases: R0 = the product, R1..Rn = one TrackRelease per recording ----
  const genre = `<Genre><GenreText>${esc(r.genre)}</GenreText>${r.subgenre ? `<SubGenre>${esc(r.subgenre)}</SubGenre>` : ''}</Genre>`;
  const label = `<ReleaseLabelReference>${labelRef}</ReleaseLabelReference>`;
  const explicit = r.tracks.some((t) => t.explicit);

  const mainRelease =
    `<Release>` +
    `<ReleaseReference>R0</ReleaseReference>` +
    `<ReleaseType>${r.type}</ReleaseType>` +
    `<ReleaseId><ICPN>${esc(r.upc)}</ICPN></ReleaseId>` +
    title(r.title, r.version) +
    `<DisplayArtistName>${esc(r.artistName)}</DisplayArtistName>` +
    `<DisplayArtist SequenceNumber="1"><ArtistPartyReference>${releaseArtistRef}</ArtistPartyReference><DisplayArtistRole>MainArtist</DisplayArtistRole></DisplayArtist>` +
    label +
    pLine(r.pLine) +
    cLine(r.cLine) +
    genre +
    `<ReleaseDate>${r.releaseDate}</ReleaseDate>` +
    (r.originalReleaseDate ? `<OriginalReleaseDate>${r.originalReleaseDate}</OriginalReleaseDate>` : '') +
    `<ParentalWarningType>${parentalWarning(explicit)}</ParentalWarningType>` +
    `<ResourceGroup>` +
    // Disc 1: a "Component" sub-group holds the tracks in play order
    `<ResourceGroup ResourceGroupType="Component">` +
    `<SequenceNumber>1</SequenceNumber>` +
    r.tracks
      .map(
        (_t, i) =>
          `<ResourceGroupContentItem><SequenceNumber>${i + 1}</SequenceNumber><ReleaseResourceReference>A${i + 1}</ReleaseResourceReference></ResourceGroupContentItem>`,
      )
      .join('') +
    `</ResourceGroup>` +
    `<LinkedReleaseResourceReference LinkDescription="CoverArt">${coverRef}</LinkedReleaseResourceReference>` +
    `</ResourceGroup>` +
    `</Release>`;

  const trackReleases = r.tracks.map(
    (t, i) =>
      `<TrackRelease>` +
      `<ReleaseReference>R${i + 1}</ReleaseReference>` +
      // ReleaseId has no ISRC element; the ISRC goes in as a proprietary id in our DPID namespace
      `<ReleaseId><ProprietaryId Namespace="DPID:${esc(msg.sender.dpid)}">${esc(t.isrc)}</ProprietaryId></ReleaseId>` +
      `<ReleaseResourceReference>A${i + 1}</ReleaseResourceReference>` +
      label +
      genre +
      `</TrackRelease>`,
  );

  // ---- Deals: Spotify requires both tiers with the same start date ----
  const territories = r.excludedTerritories?.length
    ? r.excludedTerritories.map((t) => `<ExcludedTerritoryCode>${esc(t)}</ExcludedTerritoryCode>`).join('')
    : r.territories.map((t) => `<TerritoryCode>${esc(t)}</TerritoryCode>`).join('');
  const deal = (model: string, useTypes: string[]) =>
    `<Deal><DealTerms>` +
    territories +
    `<ValidityPeriod><StartDate>${r.releaseDate}</StartDate></ValidityPeriod>` +
    `<CommercialModelType>${model}</CommercialModelType>` +
    useTypes.map((u) => `<UseType>${u}</UseType>`).join('') +
    `</DealTerms></Deal>`;
  const deals = (ref: string) =>
    `<ReleaseDeal><DealReleaseReference>${ref}</DealReleaseReference>` +
    deal('SubscriptionModel', ['ConditionalDownload', 'Stream']) +
    deal('AdvertisementSupportedModel', ['Stream']) +
    `</ReleaseDeal>`;

  const partyList = [...parties.entries()]
    .map(([name, ref]) => `<Party><PartyReference>${ref}</PartyReference><PartyName><FullName>${esc(name)}</FullName></PartyName></Party>`)
    .join('');

  const messagingParty = (tag: string, p: DdexParty) =>
    `<${tag}><PartyId>${esc(p.dpid)}</PartyId><PartyName><FullName>${esc(p.name)}</FullName></PartyName></${tag}>`;

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<ern:NewReleaseMessage xmlns:ern="http://ddex.net/xml/ern/43" ` +
    `ReleaseProfileVersionId="Audio" LanguageAndScriptCode="${esc(r.language)}" AvsVersionId="${esc(msg.avsVersionId)}">` +
    `<MessageHeader>` +
    `<MessageThreadId>${esc(msg.messageId)}</MessageThreadId>` +
    `<MessageId>${esc(msg.messageId)}</MessageId>` +
    messagingParty('MessageSender', msg.sender) +
    messagingParty('MessageRecipient', msg.recipient) +
    `<MessageCreatedDateTime>${msg.createdAt.toISOString()}</MessageCreatedDateTime>` +
    `<MessageControlType>${msg.controlType}</MessageControlType>` +
    `</MessageHeader>` +
    `<PartyList>${partyList}</PartyList>` +
    `<ResourceList>${soundRecordings.join('')}${image}</ResourceList>` +
    `<ReleaseList>${mainRelease}${trackReleases.join('')}</ReleaseList>` +
    `<DealList>${deals('R0')}${r.tracks.map((_t, i) => deals(`R${i + 1}`)).join('')}</DealList>` +
    `</ern:NewReleaseMessage>\n`
  );
}
