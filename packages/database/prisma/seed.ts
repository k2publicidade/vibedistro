import { hash } from 'bcryptjs';
import { PrismaClient } from '../src/generated';

const prisma = new PrismaClient();

const isLocalDatabase = /@(localhost|127\.0\.0\.1|postgres)[:/]/.test(process.env['DATABASE_URL'] ?? '');

/** SEED_ADMIN_PASSWORD sets (or resets) the admin password. The well-known default exists on a local database only. */
async function adminPasswordHash(): Promise<string | null> {
  const password = process.env['SEED_ADMIN_PASSWORD'];
  if (password && password.length < 12) throw new Error('SEED_ADMIN_PASSWORD precisa de ao menos 12 caracteres.');
  if (password) return hash(password, 12);
  return isLocalDatabase ? hash('admin123', 10) : null;
}

const CATALOG_PERMISSIONS = [
  'artist:create', 'artist:read', 'artist:update', 'release:create', 'release:read', 'release:update',
  'asset:create', 'asset:read', 'asset:delete', 'analytics:read', 'integration:read', 'ticket:create', 'ticket:read',
];

async function main() {
  console.log('🌱 Seeding database...');

  // System permissions
  const permissionDefs = [
    // Artists
    { resource: 'artist', action: 'create', scope: 'tenant' },
    { resource: 'artist', action: 'read', scope: 'tenant' },
    { resource: 'artist', action: 'update', scope: 'tenant' },
    { resource: 'artist', action: 'delete', scope: 'tenant' },
    // Releases
    { resource: 'release', action: 'create', scope: 'tenant' },
    { resource: 'release', action: 'read', scope: 'tenant' },
    { resource: 'release', action: 'update', scope: 'tenant' },
    { resource: 'release', action: 'delete', scope: 'tenant' },
    { resource: 'release', action: 'approve', scope: 'tenant' },
    { resource: 'release', action: 'submit', scope: 'tenant' },
    // Royalties
    { resource: 'royalty', action: 'read', scope: 'tenant' },
    { resource: 'royalty', action: 'export', scope: 'tenant' },
    { resource: 'royalty', action: 'manage', scope: 'tenant' },
    // Files
    { resource: 'asset', action: 'create', scope: 'tenant' },
    { resource: 'asset', action: 'read', scope: 'tenant' },
    { resource: 'asset', action: 'delete', scope: 'tenant' },
    // Streams
    { resource: 'analytics', action: 'read', scope: 'tenant' },
    { resource: 'analytics', action: 'manage', scope: 'tenant' },
    // Payouts
    { resource: 'payout', action: 'create', scope: 'tenant' },
    { resource: 'payout', action: 'read', scope: 'tenant' },
    { resource: 'payout', action: 'approve', scope: 'tenant' },
    // Users
    { resource: 'user', action: 'create', scope: 'tenant' },
    { resource: 'user', action: 'read', scope: 'tenant' },
    { resource: 'user', action: 'update', scope: 'tenant' },
    { resource: 'user', action: 'delete', scope: 'tenant' },
    // Tickets
    { resource: 'ticket', action: 'create', scope: 'tenant' },
    { resource: 'ticket', action: 'read', scope: 'tenant' },
    { resource: 'ticket', action: 'update', scope: 'tenant' },
    // Audit
    { resource: 'audit', action: 'read', scope: 'tenant' },
    // Tenants (global)
    { resource: 'tenant', action: 'create', scope: 'global' },
    { resource: 'tenant', action: 'read', scope: 'global' },
    { resource: 'tenant', action: 'update', scope: 'global' },
    { resource: 'tenant', action: 'delete', scope: 'global' },
    // Integrations
    { resource: 'integration', action: 'read', scope: 'tenant' },
    { resource: 'integration', action: 'manage', scope: 'global' },
  ];

  for (const perm of permissionDefs) {
    await prisma.permission.upsert({
      where: { resource_action_scope: perm },
      create: perm,
      update: {},
    });
  }

  // System roles — use findFirst + create because tenantId is nullable (upsert doesn't support null in compound unique)
  async function upsertSystemRole(slug: string, name: string, description: string) {
    const existing = await prisma.role.findFirst({ where: { slug, tenantId: null } });
    if (existing) return prisma.role.update({ where: { id: existing.id }, data: { name, description } });
    return prisma.role.create({ data: { name, slug, isSystem: true, tenantId: null, description } });
  }

  const superAdminRole = await upsertSystemRole('super_admin', 'Administrador da plataforma', 'Acesso total');
  const labelOwnerRole = await upsertSystemRole('label_owner', 'Dono do selo', 'Acesso total ao próprio selo');
  const catalogManagerRole = await upsertSystemRole('catalog_manager', 'Catálogo', 'Prepara lançamentos e faixas');
  // No permissions yet: queries are per tenant, so this role would see every artist's catalog
  await upsertSystemRole('artist', 'Artista', 'Ainda sem acesso');

  // Assign all permissions to super_admin
  const allPermissions = await prisma.permission.findMany();
  for (const perm of allPermissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: superAdminRole.id, permissionId: perm.id } },
      create: { roleId: superAdminRole.id, permissionId: perm.id },
      update: {},
    });
  }

  // Assign tenant-scoped permissions to label_owner
  const tenantPermissions = allPermissions.filter((p) => p.scope === 'tenant');
  for (const perm of tenantPermissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: labelOwnerRole.id, permissionId: perm.id } },
      create: { roleId: labelOwnerRole.id, permissionId: perm.id },
      update: {},
    });
  }

  // catalog_manager prepares releases; approving and submitting stay with the label owner
  for (const perm of tenantPermissions.filter((p) => CATALOG_PERMISSIONS.includes(`${p.resource}:${p.action}`))) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: catalogManagerRole.id, permissionId: perm.id } },
      create: { roleId: catalogManagerRole.id, permissionId: perm.id },
      update: {},
    });
  }

  // Create default tenant
  const tenant = await prisma.tenant.upsert({
    where: { slug: 'vibedistro-sandbox' },
    create: {
      slug: 'vibedistro-sandbox',
      name: 'Vibe Distro Sandbox',
      status: 'ACTIVE',
      plan: 'PRO',
      maxArtists: 100,
      maxReleases: 500,
      maxStorageGb: 50,
    },
    update: {},
  });

  const passwordHash = await adminPasswordHash();
  let adminUser = await prisma.user.findUnique({ where: { email: 'admin@vibedistro.com' } });
  if (!adminUser) {
    if (!passwordHash) throw new Error('Defina SEED_ADMIN_PASSWORD para criar o administrador fora do ambiente local.');
    adminUser = await prisma.user.create({
      data: {
        email: 'admin@vibedistro.com',
        passwordHash,
        firstName: 'Admin',
        lastName: 'VibeDistro',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        onboardingStatus: 'COMPLETED',
      },
    });
  } else if (process.env['SEED_ADMIN_PASSWORD'] && passwordHash) {
    await prisma.user.update({ where: { id: adminUser.id }, data: { passwordHash } });
  }

  // Link admin to tenant with super_admin role
  await prisma.userTenant.upsert({
    where: { userId_tenantId: { userId: adminUser.id, tenantId: tenant.id } },
    create: {
      userId: adminUser.id,
      tenantId: tenant.id,
      roleId: superAdminRole.id,
      isOwner: true,
    },
    update: {},
  });

  // Create tenant branding
  await prisma.tenantBranding.upsert({
    where: { tenantId: tenant.id },
    create: {
      tenantId: tenant.id,
      primaryColor: '#DF1E0C',
      secondaryColor: '#000000',
      accentColor: '#FF5C43',
      supportEmail: 'suporte@vibedistro.com',
    },
    update: {},
  });

  console.log('✅ Seed complete');
  console.log(`  Permissions: ${allPermissions.length}`);
  console.log(`  Roles: super_admin, label_owner, catalog_manager, artist`);
  console.log(`  Tenant: ${tenant.slug} (${tenant.id})`);
  console.log('  Admin: admin@vibedistro.com');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
