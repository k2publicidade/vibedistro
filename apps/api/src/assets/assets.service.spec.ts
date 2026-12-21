import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { deflateSync } from 'zlib';
import { AssetsService, STORAGE } from './assets.service';
import { PrismaService } from '../database/prisma.service';
import { inspectAudio, inspectImage } from './media-inspect';

// ---- Minimal real file headers, so the parsers run against actual bytes ----

function wav({ sampleRate = 44_100, bits = 16, channels = 2, seconds = 3 } = {}): Buffer {
  const dataSize = sampleRate * channels * (bits / 8) * seconds;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dataSize, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * channels * (bits / 8), 28);
  h.writeUInt16LE(channels * (bits / 8), 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36); h.writeUInt32LE(dataSize, 40);
  return Buffer.concat([h, Buffer.alloc(dataSize)]);
}

function flac({ sampleRate = 96_000, bits = 24, channels = 2, samples = 96_000 * 4 } = {}): Buffer {
  const b = Buffer.alloc(42);
  b.write('fLaC', 0); b[4] = 0x80; b.writeUIntBE(34, 5, 3); // last-metadata-block flag + STREAMINFO
  const s = 8;
  b[s + 10] = (sampleRate >> 12) & 0xff;
  b[s + 11] = (sampleRate >> 4) & 0xff;
  b[s + 12] = ((sampleRate & 0x0f) << 4) | ((channels - 1) << 1) | (((bits - 1) >> 4) & 1);
  b[s + 13] = (((bits - 1) & 0x0f) << 4) | Math.floor(samples / 2 ** 32);
  b.writeUInt32BE(samples % 2 ** 32, s + 14);
  return b;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, 'ascii'), data, Buffer.alloc(4)]);
}

function png({ w = 3000, h = 3000, colorType = 2, iccDesc }: { w?: number; h?: number; colorType?: number; iccDesc?: string } = {}): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = colorType;
  const chunks = [pngChunk('IHDR', ihdr)];
  if (iccDesc) {
    const profile = deflateSync(Buffer.from(`....desc....${iccDesc}....`, 'latin1'));
    chunks.push(pngChunk('iCCP', Buffer.concat([Buffer.from('ICC\0\0', 'latin1'), profile])));
  }
  chunks.push(pngChunk('IDAT', Buffer.alloc(0)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks]);
}

function jpeg({ w = 3000, h = 3000, components = 3, iccDesc }: { w?: number; h?: number; components?: number; iccDesc?: string } = {}): Buffer {
  const parts = [Buffer.from([0xff, 0xd8])];
  if (iccDesc) {
    const body = Buffer.concat([Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([1, 1]), Buffer.from(`desc${iccDesc}`, 'latin1')]);
    const head = Buffer.from([0xff, 0xe2, 0, 0]); head.writeUInt16BE(body.length + 2, 2);
    parts.push(head, body);
  }
  const sof = Buffer.alloc(2 + 8 + components * 3);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(8 + components * 3, 2);
  sof[4] = 8; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7); sof[9] = components;
  parts.push(sof);
  return Buffer.concat(parts);
}

const mockFile = (buffer: Buffer, originalname = 'track.wav', mimetype = 'application/octet-stream'): Express.Multer.File => ({
  fieldname: 'file', originalname, encoding: '7bit', mimetype, buffer, size: buffer.length,
  stream: null as any, destination: '', filename: '', path: '',
});


describe('media-inspect hardening', () => {
  it('counts only the bytes actually received in a truncated WAV', () => {
    const full = wav();
    const cut = full.subarray(0, 44 + 44_100 * 4); // 1 s of 44.1 kHz 16-bit stereo
    expect(inspectAudio(cut)!.durationMs).toBe(1000);
  });

  it('rejects a non-PCM WAV and malformed files instead of throwing', () => {
    const compressed = Buffer.from(wav());
    compressed.writeUInt16LE(3, 20); // IEEE float
    expect(inspectAudio(compressed)).toBeNull();
    expect(inspectImage(Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00]))).toBeNull();
  });

  it('refuses a PNG whose ICC profile inflates past the cap', () => {
    const { deflateSync } = require('zlib');
    const bomb = deflateSync(Buffer.alloc(4 << 20)); // 4 MB of zeros, a few KB compressed
    const iccp = Buffer.concat([Buffer.from('x\0\0'), bomb]);
    const chunk = Buffer.alloc(12 + iccp.length);
    chunk.writeUInt32BE(iccp.length, 0);
    chunk.write('iCCP', 4, 'ascii');
    iccp.copy(chunk, 8);
    const p = png();
    const withBomb = Buffer.concat([p.subarray(0, 33), chunk, p.subarray(33)]);
    expect(inspectImage(withBomb)).toBeNull();
  });
});

describe('media-inspect', () => {
  it('reads WAV specs', () => {
    expect(inspectAudio(wav({ sampleRate: 48_000, bits: 24, seconds: 3 }))).toEqual({
      format: 'WAV', sampleRate: 48_000, bitDepth: 24, channels: 2, durationMs: 3000,
    });
  });

  it('reads FLAC STREAMINFO', () => {
    expect(inspectAudio(flac())).toEqual({
      format: 'FLAC', sampleRate: 96_000, bitDepth: 24, channels: 2, durationMs: 4000,
    });
  });

  it('reads PNG and JPEG dimensions, color model and ICC profile', () => {
    expect(inspectImage(png({ w: 3000, h: 2999 }))).toMatchObject({ format: 'PNG', width: 3000, height: 2999, rgb8: true, icc: null });
    expect(inspectImage(png({ iccDesc: 'Display P3' }))).toMatchObject({ icc: { srgb: false } });
    expect(inspectImage(jpeg({ iccDesc: 'sRGB IEC61966-2.1' }))).toMatchObject({ format: 'JPEG', width: 3000, rgb8: true, icc: { srgb: true } });
    expect(inspectImage(jpeg({ iccDesc: '\0s\0R\0G\0B' }))).toMatchObject({ icc: { srgb: true } }); // ICC v4: UTF-16BE
    expect(inspectImage(jpeg({ components: 4 }))).toMatchObject({ rgb8: false });
  });

  it('returns null for unknown bytes', () => {
    expect(inspectAudio(Buffer.from('ID3 mp3 data'))).toBeNull();
    expect(inspectImage(Buffer.from('GIF89a'))).toBeNull();
  });
});

describe('AssetsService', () => {
  let service: AssetsService;
  let prisma: { asset: { create: jest.Mock; findFirst: jest.Mock; update: jest.Mock; count: jest.Mock } };
  let storage: { provider: string; bucket: string; put: jest.Mock; getStream: jest.Mock };

  beforeEach(async () => {
    prisma = {
      asset: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'asset-1', createdAt: new Date(), ...data })),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };
    storage = { provider: 'r2', bucket: 'vibedistro-assets', put: jest.fn(), getStream: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssetsService,
        { provide: PrismaService, useValue: prisma },
        { provide: STORAGE, useValue: storage },
      ],
    }).compile();

    service = module.get<AssetsService>(AssetsService);
  });

  describe('upload', () => {
    it('stores a valid WAV master in own storage and records its specs', async () => {
      const file = mockFile(wav({ bits: 24, sampleRate: 48_000 }), 'Minha Faixa (Master).wav');

      const result = await service.upload('tenant-1', 'user-1', 'AUDIO', file);

      expect(result.id).toBe('asset-1');
      const [key, body, mime] = storage.put.mock.calls[0];
      expect(key).toMatch(/^tenants\/tenant-1\/audio\/[0-9a-f-]{36}-Minha_Faixa_Master_.wav$/);
      expect(body).toBe(file.buffer);
      expect(mime).toBe('audio/wav');
      expect(prisma.asset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          storageKey: key, storageProvider: 'r2', storageBucket: 'vibedistro-assets',
          audioFormat: 'WAV', sampleRate: 48_000, bitDepth: 24, channels: 2, durationMs: 3000,
        }),
      });
    });

    it('accepts FLAC masters regardless of the MIME type the browser sent', async () => {
      await service.upload('tenant-1', 'user-1', 'AUDIO', mockFile(flac(), 'x.flac', 'audio/x-flac'));
      expect(storage.put.mock.calls[0][2]).toBe('audio/flac');
    });

    it.each([
      ['MP3 / unknown bytes', Buffer.from('ID3 not a master')],
      ['22 kHz', wav({ sampleRate: 22_050 })],
      ['8-bit', wav({ bits: 8 })],
      ['mono', wav({ channels: 1 })],
      ['shorter than 2s', wav({ seconds: 1 })],
    ])('rejects audio: %s', async (_label, buffer) => {
      await expect(service.upload('tenant-1', 'user-1', 'AUDIO', mockFile(buffer))).rejects.toThrow(BadRequestException);
      expect(storage.put).not.toHaveBeenCalled();
      expect(prisma.asset.create).not.toHaveBeenCalled();
    });

    it('accepts a 3000x3000 sRGB cover', async () => {
      await service.upload('tenant-1', 'user-1', 'COVER_ART', mockFile(jpeg({ iccDesc: 'sRGB IEC61966-2.1' }), 'cover.jpg'));
      expect(prisma.asset.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ imageFormat: 'JPEG', widthPx: 3000, heightPx: 3000, colorProfileIcc: 'sRGB' }),
      });
    });

    it.each([
      ['not square', png({ w: 3000, h: 3100 })],
      ['too small', jpeg({ w: 1400, h: 1400 })],
      ['CMYK', jpeg({ components: 4 })],
      ['with alpha', png({ colorType: 6 })],
      ['non-sRGB profile', png({ iccDesc: 'Adobe RGB (1998)' })],
      ['GIF', Buffer.from('GIF89a')],
    ])('rejects cover: %s', async (_label, buffer) => {
      await expect(service.upload('tenant-1', 'user-1', 'COVER_ART', mockFile(buffer, 'c.png'))).rejects.toThrow(BadRequestException);
      expect(storage.put).not.toHaveBeenCalled();
    });

    it('accepts any valid image as artist photo (no cover rules)', async () => {
      await service.upload('tenant-1', 'user-1', 'ARTIST_PHOTO', mockFile(png({ w: 800, h: 600 }), 'artist.png'));
      expect(storage.put).toHaveBeenCalled();
    });

    it('rejects DOCUMENT uploads', async () => {
      await expect(service.upload('tenant-1', 'user-1', 'DOCUMENT', mockFile(Buffer.from('%PDF')))).rejects.toThrow(BadRequestException);
    });

    it('does not create the DB record when storage fails', async () => {
      storage.put.mockRejectedValue(new Error('R2 down'));
      await expect(service.upload('tenant-1', 'user-1', 'AUDIO', mockFile(wav()))).rejects.toThrow('R2 down');
      expect(prisma.asset.create).not.toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException for missing asset', async () => {
      prisma.asset.findFirst.mockResolvedValue(null);
      await expect(service.findOne('tenant-1', 'missing')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getFileStream', () => {
    it('streams the file from storage', async () => {
      prisma.asset.findFirst.mockResolvedValue({ id: 'asset-1', storageKey: 'k1', mimeType: 'audio/wav', originalFilename: 't.wav', fileSizeBytes: 1n });
      const stream = { pipe: jest.fn() };
      storage.getStream.mockResolvedValue(stream);

      const result = await service.getFileStream('tenant-1', 'asset-1');
      expect(result).toEqual({ stream, mimeType: 'audio/wav', filename: 't.wav' });
      expect(storage.getStream).toHaveBeenCalledWith('k1');
    });
  });

  describe('delete', () => {
    it('soft-deletes the asset and keeps the stored file', async () => {
      prisma.asset.findFirst.mockResolvedValue({ id: 'asset-1', storageKey: 'k1', fileSizeBytes: 1n });
      prisma.asset.update.mockResolvedValue({});

      await service.delete('tenant-1', 'asset-1');

      expect(prisma.asset.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ deletedAt: expect.any(Date) }) }),
      );
    });

    it('refuses to delete a file a release still uses', async () => {
      prisma.asset.findFirst.mockResolvedValue({ id: 'asset-1' });
      prisma.asset.count.mockResolvedValue(1);
      await expect(service.delete('tenant-1', 'asset-1')).rejects.toThrow(/em uso/);
      expect(prisma.asset.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for a missing asset', async () => {
      prisma.asset.findFirst.mockResolvedValue(null);
      await expect(service.delete('tenant-1', 'missing')).rejects.toThrow(NotFoundException);
    });
  });
});
