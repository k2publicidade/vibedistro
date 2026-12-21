import type { Job } from 'bullmq';
import type { PrismaClient } from '@vibedistro/database';
import {
  buildDeliveryPackage,
  DSP_RECIPIENTS,
  type DistributionProvider,
  type Storage,
} from '@vibedistro/integrations';

export interface SyncReleaseJobData {
  releaseId: string;
  tenantId: string;
  action: 'submit' | 'status_check';
}

export interface DdexSettings {
  sender: { dpid: string; name: string };
  controlType: 'TestMessage' | 'LiveMessage';
  avsVersionId: string;
}

export function ddexSettingsFromEnv(env: NodeJS.ProcessEnv): DdexSettings {
  return {
    sender: { dpid: env['DDEX_SENDER_DPID'] ?? '', name: env['DDEX_SENDER_NAME'] ?? 'VibeDistro' },
    // Test deliveries until each DSP finishes onboarding and asks for live messages
    controlType: env['DDEX_MESSAGE_CONTROL_TYPE'] === 'LiveMessage' ? 'LiveMessage' : 'TestMessage',
    avsVersionId: env['DDEX_AVS_VERSION_ID'] ?? '4',
  };
}

/**
 * After the last failed attempt nothing will move the release anymore, so it goes back to APPROVED:
 * the user sees the delivery error and can send it again.
 */
export async function releaseFailedSubmit(
  job: Pick<Job<SyncReleaseJobData>, 'data' | 'finishedOn'>,
  prisma: PrismaClient,
): Promise<void> {
  const { releaseId, tenantId, action } = job.data;
  // finishedOn, not the attempt count: a job whose worker died twice also ends here, with attempts left
  if (action !== 'submit' || !job.finishedOn) return;
  const { count } = await prisma.release.updateMany({
    where: { id: releaseId, tenantId, status: 'SUBMITTED' },
    data: { status: 'APPROVED' },
  });
  if (!count) return;
  await prisma.auditLog.create({
    data: {
      tenantId,
      action: 'release.status_changed',
      resource: 'Release',
      resourceId: releaseId,
      before: { status: 'SUBMITTED' },
      after: { status: 'APPROVED', note: 'A entrega falhou. Veja o motivo em Lojas e envie de novo.' },
    },
  });
  const release = await prisma.release.findUnique({ where: { id: releaseId }, select: { title: true, createdBy: true } });
  if (!release?.createdBy) return;
  await prisma.notification.create({
    data: {
      tenantId,
      userId: release.createdBy,
      type: 'SYNC_FAILED',
      channel: 'IN_APP',
      title: `${release.title}: a entrega falhou`,
      body: 'Veja o motivo na página do lançamento e envie de novo.',
      data: { releaseId },
    },
  });
}

export async function syncReleaseProcessor(
  job: Job<SyncReleaseJobData>,
  prisma: PrismaClient,
  provider: DistributionProvider,
  storage: Storage,
  ddex: DdexSettings,
): Promise<void> {
  const { releaseId, tenantId, action } = job.data;

  console.log(`[sync-release] ${action} release=${releaseId} tenant=${tenantId}`);

  if (action === 'status_check') {
    // Legacy Revelator status polling; direct DSP deliveries report back through their own feeds.
    const mapping = await prisma.externalMapping.findFirst({
      where: { releaseId, provider: provider.providerName, syncStatus: 'SYNCED' },
    });
    if (!mapping) {
      console.warn(`No external mapping for release ${releaseId}, skipping status check`);
      return;
    }
    const status = await provider.getReleaseStatus(mapping.externalId);
    await prisma.externalMapping.update({
      where: { id: mapping.id },
      data: { syncStatus: status.status === 'live' ? 'SYNCED' : 'SYNCING', lastSyncedAt: new Date() },
    });
    return;
  }

  const release = await prisma.release.findFirst({
    where: { id: releaseId, tenantId, deletedAt: null },
    include: {
      tenant: { select: { name: true } },
      artist: { select: { stageName: true } },
      coverAsset: true,
      countryRestrictions: true,
      dspProfiles: true,
      releaseTracks: {
        include: { track: { include: { contributors: true, audioAsset: true } } },
        orderBy: [{ discNumber: 'asc' }, { trackNumber: 'asc' }],
      },
    },
  });
  if (!release) throw new Error(`Release ${releaseId} not found`);
  if (release.status !== 'SUBMITTED') {
    console.warn(`[sync-release] release=${releaseId} is ${release.status}, nothing to deliver`);
    return;
  }

  const targets = release.dspProfiles.filter((d) => d.enabled && DSP_RECIPIENTS[d.dspName]);
  if (!targets.length) {
    throw new Error(
      `Release ${releaseId}: nenhuma loja com entrega direta selecionada (disponíveis: ${Object.keys(DSP_RECIPIENTS).join(', ')}).`,
    );
  }

  const environment: 'PRODUCTION' | 'SANDBOX' = ddex.controlType === 'LiveMessage' ? 'PRODUCTION' : 'SANDBOX';
  // One row per release and DSP. Keyed by our id: a UPC can move to another release, even of another tenant
  const mappingKey = (provider: string) => ({
    provider_environment_entityType_externalId: {
      provider,
      environment,
      entityType: 'release',
      externalId: release.id,
    },
  });

  for (const { dspName } of targets) {
    const providerName = `ddex:${dspName}`;

    // A retry of this job must not stage a second package for a DSP that already got one
    const staged = await prisma.externalMapping.findFirst({
      where: { releaseId, provider: providerName, syncStatus: 'PENDING', lastSyncedAt: { gte: new Date(job.timestamp) } },
    });
    if (staged) continue;

    try {
      if (!ddex.sender.dpid) {
        throw new Error('DDEX_SENDER_DPID não configurado: registre a distribuidora no DDEX para obter o DPID.');
      }
      const pkg = buildDeliveryPackage(release, {
        ...ddex,
        recipient: DSP_RECIPIENTS[dspName]!,
        now: new Date(),
      });

      // The package is staged in our storage; the SFTP transport for each DSP sends it from here.
      const base = `deliveries/${dspName}/${pkg.folder}`;
      await storage.put(`${base}/${release.upc}.xml`, Buffer.from(pkg.xml, 'utf8'), 'application/xml');
      await storage.put(
        `${base}/manifest.json`,
        Buffer.from(JSON.stringify({ messageId: pkg.messageId, files: pkg.files }, null, 2), 'utf8'),
        'application/json',
      );

      await prisma.externalMapping.upsert({
        where: mappingKey(providerName),
        create: {
          tenantId,
          releaseId,
          provider: providerName,
          environment,
          entityType: 'release',
          externalId: release.id,
          externalReference: base,
          syncStatus: 'PENDING',
          lastSyncedAt: new Date(),
        },
        update: {
          externalReference: base,
          syncStatus: 'PENDING',
          lastSyncedAt: new Date(),
          lastErrorMessage: null,
        },
      });
      console.log(`[sync-release] ${dspName}: package staged at ${base}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[sync-release] ${dspName}: ${message}`); // logged first so a DB outage below cannot hide it
      // upsert: on a first delivery there is no row yet, and the failure must still be visible
      await prisma.externalMapping.upsert({
        where: mappingKey(providerName),
        create: {
          tenantId,
          releaseId,
          provider: providerName,
          environment,
          entityType: 'release',
          externalId: release.id,
          syncStatus: 'FAILED',
          lastErrorMessage: message,
          lastSyncedAt: new Date(),
        },
        update: { syncStatus: 'FAILED', lastErrorMessage: message, lastSyncedAt: new Date() },
      });
      throw err;
    }
  }
}
