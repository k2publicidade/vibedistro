/**
 * Fills the demo environment through the real API, as the demo client: fictional label, artists and releases.
 * Safe to run on every start: what already exists is kept, only the client's password is set again.
 */
import { hash } from 'bcryptjs';
import sharp from 'sharp';
import { prisma } from '@vibedistro/database';

const API = `http://localhost:${process.env['PORT'] ?? 3001}/api/v1`;
const EMAIL = 'cliente@demo.vibedistro.com';
const DAY = 86_400_000;

const password = process.env['DEMO_CLIENT_PASSWORD'] ?? '';
let token = '';

async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(API + path, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : undefined;
}

async function until(what: string, check: () => Promise<boolean>) {
  for (let i = 0; i < 90; i++) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`demo: ${what} demorou demais`);
}

async function upload(assetType: 'AUDIO' | 'COVER_ART', name: string, type: string, data: Buffer): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(data)], { type }), name);
  return (await call('POST', `/assets/upload?assetType=${assetType}`, form)).id;
}

const cover = (shapes: string) =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="3000" viewBox="0 0 300 300">${shapes}</svg>`))
    .jpeg({ quality: 85 })
    .withIccProfile('srgb')
    .toBuffer();

/** 20 s, 44.1 kHz, 16-bit stereo: a slow chord, so the demo has a master that passes the checks. */
function master(root: number): Buffer {
  const rate = 44_100;
  const frames = rate * 20;
  const wav = Buffer.alloc(44 + frames * 4);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + frames * 4, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const fade = Math.min(1, t / 2, (20 - t) / 2);
    const tone = [1, 1.25, 1.5].reduce((sum, ratio) => sum + Math.sin(2 * Math.PI * root * ratio * t), 0);
    const sample = Math.round(tone * fade * 4000);
    wav.writeInt16LE(sample, 44 + i * 4);
    wav.writeInt16LE(sample, 46 + i * 4);
  }
  return wav;
}

const RELEASES = [
  {
    artist: 'Lia Moura', title: 'Maré Alta', releaseType: 'SINGLE', genre: 'MPB', upc: '2000000000015', inDays: -200, target: 'LIVE',
    tracks: ['Maré Alta'],
    cover: '<rect width="300" height="300" fill="#0b3d5c"/><path d="M0 190q75-50 150 0t150 0v110H0z" fill="#f2b705"/>',
  },
  {
    artist: 'Os Diurnos', title: 'Noite em Claro', releaseType: 'EP', genre: 'Indie', upc: '2000000000022', inDays: 45, target: 'SUBMITTED',
    tracks: ['Farol', 'Janela Aberta', 'Noite em Claro', 'Padaria'],
    cover: '<rect width="300" height="300" fill="#1b1033"/><circle cx="150" cy="150" r="70" fill="#ec4f8c"/>',
  },
  {
    artist: 'Os Diurnos', title: 'Ferro-velho', releaseType: 'SINGLE', genre: 'Rock', upc: '2000000000039', inDays: 70, target: 'PENDING_REVIEW',
    tracks: ['Ferro-velho'],
    cover: '<rect width="300" height="300" fill="#7a2e12"/><path d="M50 60h85v190H50zM165 105h85v145h-85z" fill="#e8d9b0"/>',
  },
  {
    artist: 'Lia Moura', title: 'Quintal', releaseType: 'SINGLE', genre: 'Samba', upc: undefined, inDays: 100, target: 'DRAFT',
    tracks: ['Quintal'],
    cover: '<rect width="300" height="300" fill="#12492f"/><path d="M150 50l90 200H60z" fill="#f4efe4"/>',
  },
] as const;

const PATH_TO_LIVE = ['PENDING_REVIEW', 'APPROVED', 'SUBMITTED', 'DELIVERED', 'LIVE'];

async function client(): Promise<string> {
  const passwordHash = await hash(password, 12);
  const role = await prisma.role.findFirstOrThrow({ where: { slug: 'label_owner' } });
  const tenant = await prisma.tenant.upsert({
    where: { slug: 'demo' },
    create: { slug: 'demo', name: 'Selo Horizonte', status: 'ACTIVE', plan: 'PRO', maxArtists: 100, maxReleases: 500 },
    update: {},
  });
  const user = await prisma.user.upsert({
    where: { email: EMAIL },
    create: {
      email: EMAIL, passwordHash, firstName: 'Cliente', lastName: 'Demonstração', status: 'ACTIVE',
      emailVerifiedAt: new Date(), onboardingStatus: 'COMPLETED',
    },
    update: { passwordHash },
  });
  await prisma.userTenant.upsert({
    where: { userId_tenantId: { userId: user.id, tenantId: tenant.id } },
    create: { userId: user.id, tenantId: tenant.id, roleId: role.id },
    update: {},
  });
  return tenant.id;
}

async function release(spec: (typeof RELEASES)[number], artistId: string, tenantId: string) {
  const existing = await prisma.release.findFirst({ where: { tenantId, title: spec.title }, include: { releaseTracks: true } });
  if (existing && (existing.deletedAt || existing.status !== 'DRAFT')) return; // it belongs to whoever is using the demo
  let id = existing?.id;
  if (!id) {
    const coverAssetId = await upload('COVER_ART', `${spec.title}.jpg`, 'image/jpeg', await cover(spec.cover));
    const created = await call('POST', '/releases', {
      title: spec.title, releaseType: spec.releaseType, genre: spec.genre, upc: spec.upc, language: 'zxx', artistId, coverAssetId,
      releaseDate: new Date(Date.now() + spec.inDays * DAY).toISOString().slice(0, 10), dspNames: ['spotify'],
    });
    id = created.id as string;
  }
  for (const [i, title] of spec.tracks.entries()) {
    if (i < (existing?.releaseTracks.length ?? 0)) continue;
    const audioAssetId = spec.target === 'DRAFT' ? undefined : await upload('AUDIO', `${title}.wav`, 'audio/wav', master(110 + i * 27.5));
    await call('POST', '/tracks', { title, releaseId: id, audioAssetId });
  }
  for (const status of PATH_TO_LIVE.slice(0, PATH_TO_LIVE.indexOf(spec.target) + 1)) {
    if (status !== 'SUBMITTED') {
      await call('POST', `/releases/${id}/status`, { status });
      continue;
    }
    await call('POST', `/releases/${id}/submit`);
    await until(`o pacote de ${spec.title}`, async () =>
      (await prisma.externalMapping.count({ where: { releaseId: id, syncStatus: 'PENDING' } })) > 0);
  }
}

async function royalties(tenantId: string) {
  if (await prisma.royaltyStatement.count({ where: { tenantId } })) return;
  const live = await prisma.release.findFirstOrThrow({
    where: { tenantId, upc: '2000000000015' }, include: { releaseTracks: { include: { track: true } } },
  });
  const wallet = await prisma.wallet.create({ data: { tenantId, currency: 'BRL' } });
  const now = new Date();
  for (let i = 0; i < 5; i++) {
    const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1)).toISOString().slice(0, 7);
    const entries = [['spotify', 1], ['deezer', 0.4]].map(([dspName, share]) => {
      const streams = Math.round(12_000 * (1 + i * 0.35) * (share as number));
      const gross = Math.round(streams * 1.6);
      const fee = Math.round(gross * 0.15);
      return {
        walletId: wallet.id, tenantId, period, dspName: dspName as string, territory: 'BR', currency: 'BRL',
        trackIsrc: live.releaseTracks[0]!.track.isrc, releaseUpc: live.upc,
        streams: BigInt(streams), grossRevenueCents: BigInt(gross), platformFeeCents: BigInt(fee), netRevenueCents: BigInt(gross - fee),
      };
    });
    await prisma.royaltyStatement.create({
      data: {
        tenantId, period, currency: 'BRL', status: i < 4 ? 'FINAL' : 'DRAFT',
        totalRevenueCents: entries.reduce((sum, e) => sum + e.grossRevenueCents, BigInt(0)),
        entries: { create: entries },
      },
    });
  }
}

async function main() {
  if (password.length < 12) throw new Error('DEMO_CLIENT_PASSWORD precisa de ao menos 12 caracteres.');
  await until('a API', async () => (await fetch(`${API}/health`)).ok);
  const tenantId = await client();
  token = (await call('POST', '/auth/login', { email: EMAIL, password })).tokens.accessToken;

  const artists = new Map<string, string>();
  for (const stageName of ['Lia Moura', 'Os Diurnos']) {
    const found = await prisma.artist.findFirst({ where: { tenantId, stageName } });
    artists.set(stageName, found?.id ?? (await call('POST', '/artists', { stageName, legalName: stageName, country: 'BR' })).id);
  }
  for (const spec of RELEASES) await release(spec, artists.get(spec.artist)!, tenantId);
  await royalties(tenantId);
  console.log(`demo: pronto. Entrada do cliente: ${EMAIL}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
