import { createReadStream } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, join, resolve, sep } from 'path';
import type { Readable } from 'stream';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * Own storage for masters and artwork (S3, Cloudflare R2 or MinIO; local folder in dev).
 * The files here are the source of truth for every DSP delivery.
 */
export interface Storage {
  readonly provider: string;
  readonly bucket: string;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  getStream(key: string): Promise<Readable>;
}

export function createStorage(env: NodeJS.ProcessEnv = process.env): Storage {
  const provider = env['STORAGE_PROVIDER'] ?? 'local';
  const bucket = env['STORAGE_BUCKET'] ?? 'vibedistro-local';

  if (provider === 'local') {
    const root = resolve(env['STORAGE_LOCAL_DIR'] ?? '.storage', bucket);
    const pathFor = (key: string) => {
      const path = resolve(root, key);
      if (!path.startsWith(root + sep)) throw new Error(`Invalid storage key: ${key}`);
      return path;
    };
    return {
      provider,
      bucket,
      async put(key, body) {
        const path = pathFor(key);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, body);
      },
      async getStream(key) {
        return createReadStream(pathFor(key));
      },
    };
  }

  const s3 = new S3Client({
    region: env['STORAGE_REGION'] ?? 'auto',
    endpoint: env['STORAGE_ENDPOINT'] || undefined,
    forcePathStyle: provider === 'minio',
    credentials: {
      accessKeyId: env['STORAGE_ACCESS_KEY_ID'] ?? '',
      secretAccessKey: env['STORAGE_SECRET_ACCESS_KEY'] ?? '',
    },
  });

  return {
    provider,
    bucket,
    async put(key, body, contentType) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async getStream(key) {
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res.Body) throw new Error(`Storage object not found: ${key}`);
      return res.Body as Readable;
    },
  };
}

/** tenants/<tenantId>/<kind>/<id>-<safe filename> */
export function storageKeyFor(tenantId: string, kind: string, id: string, filename: string): string {
  const safe = filename.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-120);
  return join('tenants', tenantId, kind, `${id}-${safe}`).split(sep).join('/');
}
