import { Injectable, NotFoundException, BadRequestException, Logger, Inject } from '@nestjs/common';
import * as crypto from 'crypto';
import { storageKeyFor, type Storage } from '@vibedistro/integrations';
import { PrismaService } from '../database/prisma.service';
import type { AssetType } from '@vibedistro/database';
import { audioProblems, coverProblems, inspectAudio, inspectImage } from './media-inspect';

export const STORAGE = Symbol('STORAGE');

const MAX_AUDIO_SIZE = 200 * 1024 * 1024; // 200MB — same as the multer limit in the controller
const MAX_IMAGE_SIZE = 20 * 1024 * 1024;  // 20MB

const MIME_BY_FORMAT: Record<string, string> = {
  WAV: 'audio/wav', FLAC: 'audio/flac', JPEG: 'image/jpeg', PNG: 'image/png',
};

@Injectable()
export class AssetsService {
  private readonly logger = new Logger(AssetsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  async upload(
    tenantId: string,
    userId: string,
    assetType: 'AUDIO' | 'COVER_ART' | 'ARTIST_PHOTO' | 'DOCUMENT',
    file: Express.Multer.File,
  ) {
    if (!file?.buffer) throw new BadRequestException('Nenhum arquivo enviado.');

    let format: string;
    let specs: Record<string, number | string | null> = {};

    if (assetType === 'AUDIO') {
      if (file.size > MAX_AUDIO_SIZE) throw new BadRequestException('Arquivo de audio excede 200MB.');
      const info = inspectAudio(file.buffer);
      const problems = audioProblems(info);
      if (problems.length) throw new BadRequestException(problems.join(' '));
      format = info!.format;
      specs = {
        audioFormat: info!.format,
        sampleRate: info!.sampleRate,
        bitDepth: info!.bitDepth,
        channels: info!.channels,
        durationMs: info!.durationMs,
      };
    } else if (assetType === 'COVER_ART' || assetType === 'ARTIST_PHOTO') {
      if (file.size > MAX_IMAGE_SIZE) throw new BadRequestException('Imagem excede 20MB.');
      const info = inspectImage(file.buffer);
      const problems = assetType === 'COVER_ART'
        ? coverProblems(info)
        : info ? [] : ['Imagem invalida. Envie JPEG ou PNG.'];
      if (problems.length) throw new BadRequestException(problems.join(' '));
      format = info!.format;
      specs = {
        imageFormat: info!.format,
        widthPx: info!.width,
        heightPx: info!.height,
        colorProfileIcc: info!.icc ? (info!.icc.srgb ? 'sRGB' : 'other') : null,
      };
    } else {
      throw new BadRequestException('Upload de documentos ainda nao suportado.');
    }

    const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const id = crypto.randomUUID();
    const storageKey = storageKeyFor(tenantId, assetType.toLowerCase(), id, file.originalname);
    const mimeType = MIME_BY_FORMAT[format]!;

    await this.storage.put(storageKey, file.buffer, mimeType);

    const asset = await this.prisma.asset.create({
      data: {
        tenantId,
        uploadedById: userId,
        assetType: assetType as AssetType,
        processingStatus: 'COMPLETED',
        storageKey,
        storageProvider: this.storage.provider,
        storageBucket: this.storage.bucket,
        originalFilename: file.originalname,
        mimeType,
        fileSizeBytes: BigInt(file.size),
        checksum,
        processedAt: new Date(),
        ...(specs as object),
      },
    });

    this.logger.log(`Asset uploaded: ${asset.id} → ${storageKey} (${assetType}, ${file.size}B)`);

    return {
      id: asset.id,
      assetType: asset.assetType,
      originalFilename: asset.originalFilename,
      mimeType: asset.mimeType,
      fileSizeBytes: Number(asset.fileSizeBytes),
      processingStatus: asset.processingStatus,
      createdAt: asset.createdAt.toISOString(),
    };
  }

  async findOne(tenantId: string, id: string) {
    const asset = await this.prisma.asset.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!asset) throw new NotFoundException('Asset nao encontrado');
    return {
      ...asset,
      fileSizeBytes: Number(asset.fileSizeBytes),
    };
  }

  async getFileStream(tenantId: string, id: string) {
    const asset = await this.findOne(tenantId, id);
    return {
      stream: await this.storage.getStream(asset.storageKey),
      mimeType: asset.mimeType,
      filename: asset.originalFilename,
    };
  }

  async delete(tenantId: string, id: string) {
    await this.findOne(tenantId, id);
    // Soft delete only: the stored master may already have been delivered to DSPs.
    await this.prisma.asset.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
