import { buildErn43, type DdexParty, type ErnMessage, type ErnRelease } from './ern43';

/**
 * DSPs we deliver to directly, by DspProfile.dspName.
 * Add each DSP here once its contract is signed and it has given us its DPID and delivery spec.
 */
export const DSP_RECIPIENTS: Record<string, DdexParty> = {
  spotify: { dpid: 'PADPIDA2011072101T', name: 'Spotify' }, // Spotify onboarding guideline
};

/** Release as loaded by the worker (Prisma row with relations), reduced to what delivery needs. */
export interface ReleaseForDelivery {
  id: string;
  title: string;
  version: string | null;
  releaseType: string;
  upc: string | null;
  releaseDate: Date | null;
  originalReleaseDate: Date | null;
  genre: string | null;
  subgenre: string | null;
  language: string | null;
  cLine: string | null;
  pLine: string | null;
  copyrightYear: number | null;
  tenant: { name: string };
  artist: { stageName: string };
  coverAsset: AssetForDelivery | null;
  /** restricted=true blocks the country; restricted=false makes the release exclusive to it */
  countryRestrictions: Array<{ countryCode: string; restricted: boolean }>;
  releaseTracks: Array<{
    track: {
      title: string;
      version: string | null;
      isrc: string | null;
      explicit: boolean;
      language: string | null;
      pLine: string | null;
      copyrightYear: number | null;
      durationMs: number | null;
      audioAsset: AssetForDelivery | null;
      contributors: Array<{ name: string; role: string }>;
    };
  }>;
}

interface AssetForDelivery {
  storageKey: string;
  checksum: string | null;
  deletedAt?: Date | null;
  fileSizeBytes: bigint | number;
  audioFormat?: string | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  channels?: number | null;
  durationMs?: number | null;
  imageFormat?: string | null;
  widthPx?: number | null;
  heightPx?: number | null;
}

export interface DeliveryPackage {
  /** Folder of this release inside the batch, e.g. 20261221120000000/7891234567895 */
  folder: string;
  messageId: string;
  xml: string;
  /** Every file the DSP must receive, relative to `folder`, with where to read it from */
  files: Array<{ path: string; storageKey: string; sha256: string; sizeBytes: number }>;
}

const RELEASE_TYPE: Record<string, ErnRelease['type']> = { SINGLE: 'Single', EP: 'EP' };

/** Batch id per the DDEX SFTP choreography convention: timestamp yyyyMMddHHmmssSSS (UTC). */
export function batchIdFor(date: Date): string {
  return date.toISOString().replace(/[-:TZ.]/g, '');
}

/** Lists everything that would make the DSP reject the release; empty = ready. */
export function deliveryProblems(r: ReleaseForDelivery): string[] {
  const p: string[] = [];
  if (!r.upc) p.push('Release sem UPC/EAN.');
  if (!r.genre) p.push('Release sem genero.');
  if (!r.coverAsset?.checksum || !r.coverAsset.widthPx || r.coverAsset.deletedAt) p.push('Capa ausente ou nao validada.');
  if (!r.releaseTracks.length) p.push('Release sem faixas.');
  r.releaseTracks.forEach(({ track: t }, i) => {
    if (!t.isrc) p.push(`Faixa ${i + 1} sem ISRC.`);
    if (!t.audioAsset?.checksum || !t.audioAsset.sampleRate || t.audioAsset.deletedAt) p.push(`Faixa ${i + 1} sem master validado.`);
  });
  return p;
}

export function buildDeliveryPackage(
  r: ReleaseForDelivery,
  opts: {
    sender: DdexParty;
    recipient: DdexParty;
    controlType: ErnMessage['controlType'];
    avsVersionId: string;
    now: Date;
  },
): DeliveryPackage {
  const problems = deliveryProblems(r);
  if (problems.length) throw new Error(`Release ${r.id} nao pode ser entregue: ${problems.join(' ')}`);

  const upc = r.upc!;
  const cover = r.coverAsset!;
  const coverExt = cover.imageFormat === 'PNG' ? 'png' : 'jpg';
  const files: DeliveryPackage['files'] = [
    { path: `resources/${upc}.${coverExt}`, storageKey: cover.storageKey, sha256: cover.checksum!, sizeBytes: Number(cover.fileSizeBytes) },
  ];

  const tracks = r.releaseTracks.map(({ track: t }) => {
    const a = t.audioAsset!;
    const ext = a.audioFormat === 'FLAC' ? 'flac' : 'wav';
    const file = { path: `resources/${t.isrc}.${ext}`, storageKey: a.storageKey, sha256: a.checksum!, sizeBytes: Number(a.fileSizeBytes) };
    files.push(file);
    return {
      isrc: t.isrc!,
      title: t.title,
      version: t.version ?? undefined,
      artistName: r.artist.stageName,
      featuredArtists: t.contributors.filter((c) => c.role === 'FEATURING_ARTIST').map((c) => c.name),
      contributors: t.contributors,
      durationMs: a.durationMs ?? t.durationMs ?? 0,
      explicit: t.explicit,
      language: t.language ?? undefined,
      pLine: { year: t.copyrightYear ?? r.copyrightYear ?? undefined, text: t.pLine ?? r.pLine ?? r.tenant.name },
      audio: {
        uri: file.path,
        sha256: file.sha256,
        sizeBytes: file.sizeBytes,
        codec: a.audioFormat === 'FLAC' ? ('FLAC' as const) : ('PCM' as const),
        sampleRate: a.sampleRate!,
        bitDepth: a.bitDepth!,
        channels: a.channels!,
      },
    };
  });

  const batchId = batchIdFor(opts.now);
  const messageId = `${batchId}-${upc}`;
  const xml = buildErn43({
    messageId,
    createdAt: opts.now,
    sender: opts.sender,
    recipient: opts.recipient,
    controlType: opts.controlType,
    avsVersionId: opts.avsVersionId,
    release: {
      upc,
      title: r.title,
      version: r.version ?? undefined,
      type: RELEASE_TYPE[r.releaseType] ?? 'Album',
      artistName: r.artist.stageName,
      labelName: r.tenant.name,
      genre: r.genre!,
      subgenre: r.subgenre ?? undefined,
      language: r.language ?? 'en',
      pLine: { year: r.copyrightYear ?? undefined, text: r.pLine ?? r.tenant.name },
      cLine: { year: r.copyrightYear ?? undefined, text: r.cLine ?? r.tenant.name },
      // No date = as soon as possible
      releaseDate: (r.releaseDate ?? opts.now).toISOString().slice(0, 10),
      originalReleaseDate: r.originalReleaseDate?.toISOString().slice(0, 10),
      cover: {
        uri: files[0]!.path,
        sha256: cover.checksum!,
        sizeBytes: Number(cover.fileSizeBytes),
        codec: cover.imageFormat === 'PNG' ? 'PNG' : 'JPEG',
        width: cover.widthPx!,
        height: cover.heightPx!,
      },
      tracks,
      ...territoriesFor(r.countryRestrictions),
    },
  });

  return { folder: `${batchId}/${upc}`, messageId, xml, files };
}

function territoriesFor(rs: ReleaseForDelivery['countryRestrictions']) {
  const exclusive = rs.filter((c) => !c.restricted).map((c) => c.countryCode.toUpperCase());
  if (exclusive.length) return { territories: exclusive };
  const blocked = rs.filter((c) => c.restricted).map((c) => c.countryCode.toUpperCase());
  return { territories: ['Worldwide'], excludedTerritories: blocked };
}
