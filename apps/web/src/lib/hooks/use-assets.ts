import { errorMessage, fetchBlob, getRefreshedToken } from '../api-client';
import { getToken } from './utils';

export const fetchAssetUrl = async (path: string) => URL.createObjectURL(await fetchBlob(path));

/** Saves a protected file to the user's computer. */
export async function downloadFile(path: string, filename: string) {
  const link = document.createElement('a');
  link.href = await fetchAssetUrl(path);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Masters go straight to the API: the web app's proxy limits the size of a request body. */
const UPLOAD_URL = `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001'}/api/v1/assets/upload`;

export type UploadType = 'AUDIO' | 'COVER_ART' | 'ARTIST_PHOTO';

export async function uploadAsset(file: File, assetType: UploadType, onProgress?: (percent: number) => void): Promise<{ id: string }> {
  const send = (token?: string | null) =>
    new Promise<{ status: number; body: any }>((resolve, reject) => {
      const xhr = new XMLHttpRequest(); // fetch() does not report upload progress
      xhr.open('POST', `${UPLOAD_URL}?assetType=${assetType}`);
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.responseType = 'json';
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
      xhr.onload = () => resolve({ status: xhr.status, body: xhr.response });
      xhr.onerror = () => reject(new Error('A conexão caiu durante o envio. Tente de novo.'));
      const form = new FormData();
      form.append('file', file);
      xhr.send(form);
    });

  let res = await send(getToken());
  if (res.status === 401) res = await send(await getRefreshedToken()); // the token lasts 15 minutes
  if (res.status === 413) throw new Error('O arquivo é grande demais para este servidor.');
  if (res.status >= 300) throw new Error(errorMessage(res.body ?? undefined, res.status));
  return res.body;
}
