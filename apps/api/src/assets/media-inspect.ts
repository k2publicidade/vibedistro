import { inflateSync } from 'zlib';

/**
 * Reads the technical specs of masters and cover art from the file bytes
 * (never from the browser's MIME type) and checks them against what the DSPs accept.
 * Specs: Spotify onboarding guideline (FLAC/WAV, >=44.1 kHz, 16/24-bit, stereo, >=2 s;
 * cover sRGB, RGB 8-bit, square) + Apple's 3000x3000 minimum cover size.
 */

export interface AudioInfo {
  format: 'WAV' | 'FLAC';
  sampleRate: number;
  bitDepth: number;
  channels: number;
  durationMs: number;
}

export interface ImageInfo {
  format: 'JPEG' | 'PNG';
  width: number;
  height: number;
  /** true when every channel is 8-bit RGB (no alpha, no grayscale, no CMYK) */
  rgb8: boolean;
  /** null = no embedded ICC profile; otherwise whether it is an sRGB profile */
  icc: { srgb: boolean } | null;
}

/** Malformed or truncated files are invalid uploads (null), never a server error. */
const safe =
  <T>(parse: (buf: Buffer) => T | null) =>
  (buf: Buffer): T | null => {
    try {
      return parse(buf);
    } catch {
      return null;
    }
  };

export const inspectAudio = safe(parseAudio);
export const inspectImage = safe(parseImage);

function parseAudio(buf: Buffer): AudioInfo | null {
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    let fmt: { channels: number; sampleRate: number; bitDepth: number } | null = null;
    let pcm = false;
    let dataSize = 0;
    for (let off = 12; off + 8 <= buf.length; ) {
      const id = buf.toString('ascii', off, off + 4);
      const size = buf.readUInt32LE(off + 4);
      if (id === 'fmt ' && off + 24 <= buf.length) {
        pcm = [1, 0xfffe].includes(buf.readUInt16LE(off + 8)); // PCM or WAVE_FORMAT_EXTENSIBLE
        fmt = {
          channels: buf.readUInt16LE(off + 10),
          sampleRate: buf.readUInt32LE(off + 12),
          bitDepth: buf.readUInt16LE(off + 22),
        };
      } else if (id === 'data') {
        dataSize = Math.min(size, buf.length - (off + 8)); // a truncated upload counts only the bytes received
        break;
      }
      off += 8 + size + (size % 2);
    }
    if (!fmt || !pcm || !dataSize) return null;
    const bytesPerSecond = fmt.sampleRate * fmt.channels * (fmt.bitDepth / 8);
    return { format: 'WAV', ...fmt, durationMs: Math.round((dataSize / bytesPerSecond) * 1000) };
  }

  // FLAC: "fLaC" + first metadata block is always STREAMINFO (34 bytes)
  if (buf.length >= 42 && buf.toString('ascii', 0, 4) === 'fLaC' && (buf[4]! & 0x7f) === 0) {
    const s = 8; // STREAMINFO body
    const sampleRate = (buf[s + 10]! << 12) | (buf[s + 11]! << 4) | (buf[s + 12]! >> 4);
    const channels = ((buf[s + 12]! >> 1) & 0x07) + 1;
    const bitDepth = (((buf[s + 12]! & 0x01) << 4) | (buf[s + 13]! >> 4)) + 1;
    const totalSamples = (buf[s + 13]! & 0x0f) * 2 ** 32 + buf.readUInt32BE(s + 14);
    return { format: 'FLAC', sampleRate, bitDepth, channels, durationMs: Math.round((totalSamples / sampleRate) * 1000) };
  }
  return null;
}

function parseImage(buf: Buffer): ImageInfo | null {
  // PNG: signature, IHDR first, optional iCCP/sRGB chunks before IDAT
  if (buf.length >= 33 && buf.readUInt32BE(0) === 0x89504e47) {
    const bitDepth = buf[24]!;
    const colorType = buf[25]!;
    let icc: ImageInfo['icc'] = null;
    for (let off = 8; off + 8 <= buf.length; ) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString('ascii', off + 4, off + 8);
      if (type === 'IDAT' || type === 'IEND') break;
      if (type === 'sRGB') icc = { srgb: true };
      if (type === 'iCCP') {
        const body = buf.subarray(off + 8, off + 8 + len);
        const nameEnd = body.indexOf(0);
        // ICC profiles are a few KB; the cap stops a decompression bomb
        icc = { srgb: isSrgbProfile(inflateSync(body.subarray(nameEnd + 2), { maxOutputLength: 1 << 20 })) };
      }
      off += 12 + len;
    }
    return {
      format: 'PNG',
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      rgb8: colorType === 2 && bitDepth === 8,
      icc,
    };
  }

  // JPEG: walk markers until the start-of-frame
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    const iccChunks: Buffer[] = [];
    for (let off = 2; off + 4 <= buf.length; ) {
      if (buf[off] !== 0xff) return null;
      const marker = buf[off + 1]!;
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        off += 2;
        continue;
      }
      const len = buf.readUInt16BE(off + 2);
      if (marker === 0xe2 && buf.toString('ascii', off + 4, off + 15) === 'ICC_PROFILE') {
        iccChunks.push(buf.subarray(off + 18, off + 2 + len));
      }
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        const precision = buf[off + 4]!;
        const components = buf[off + 9]!;
        return {
          format: 'JPEG',
          height: buf.readUInt16BE(off + 5),
          width: buf.readUInt16BE(off + 7),
          rgb8: components === 3 && precision === 8,
          icc: iccChunks.length ? { srgb: isSrgbProfile(Buffer.concat(iccChunks)) } : null,
        };
      }
      off += 2 + len;
    }
  }
  return null;
}

// shortcut: matches the profile by its description text ("sRGB IEC61966-2.1" etc.),
// upgrade to a full ICC parser if a DSP rejects a profile this lets through.
function isSrgbProfile(profile: Buffer): boolean {
  // v2 profiles name themselves in ASCII, v4 in UTF-16BE: without the NUL bytes both read the same
  return profile.toString('latin1').replace(/\0/g, '').includes('sRGB');
}

export const AUDIO_RULES = { minSampleRate: 44_100, bitDepths: [16, 24], channels: 2, minDurationMs: 2_000 };
export const COVER_RULES = { minPx: 3_000, maxPx: 10_000 };

/** Returns the reasons the master would be rejected; empty = OK. */
export function audioProblems(info: AudioInfo | null): string[] {
  if (!info) return ['Arquivo de áudio inválido. Envie o master em WAV ou FLAC.'];
  const p: string[] = [];
  if (info.sampleRate < AUDIO_RULES.minSampleRate)
    p.push(`Taxa de amostragem ${info.sampleRate} Hz: o mínimo é 44,1 kHz.`);
  if (!AUDIO_RULES.bitDepths.includes(info.bitDepth))
    p.push(`Profundidade de ${info.bitDepth} bits: use 16 ou 24 bits.`);
  if (info.channels !== AUDIO_RULES.channels)
    p.push(`${info.channels} canal(is): o master precisa ser estéreo (2 canais).`);
  if (info.durationMs === 0) p.push('O arquivo não informa a duração do áudio: reexporte o master.');
  else if (info.durationMs < AUDIO_RULES.minDurationMs) p.push('Faixa com menos de 2 segundos.');
  return p;
}

/** Returns the reasons the cover would be rejected; empty = OK. */
export function coverProblems(info: ImageInfo | null): string[] {
  if (!info) return ['Imagem inválida. Envie a capa em JPEG ou PNG.'];
  const p: string[] = [];
  if (info.width !== info.height) p.push(`Capa ${info.width}x${info.height}: precisa ser quadrada.`);
  if (Math.min(info.width, info.height) < COVER_RULES.minPx)
    p.push(`Capa ${info.width}x${info.height}: o mínimo é 3000x3000 px.`);
  if (Math.max(info.width, info.height) > COVER_RULES.maxPx)
    p.push(`Capa ${info.width}x${info.height}: o máximo é 10000x10000 px.`);
  if (!info.rgb8) p.push('A capa precisa ser RGB 8 bits (sem CMYK, tons de cinza ou transparência).');
  if (info.icc && !info.icc.srgb) p.push('O perfil de cor da capa precisa ser sRGB.');
  return p;
}
