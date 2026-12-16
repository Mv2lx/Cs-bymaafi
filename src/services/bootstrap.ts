import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  brands,
  lineAliases,
  permissions,
  productionLines,
  rolePermissions,
  roles,
  systemSettings,
} from '../db/schema.ts';

export const SYSTEM_PERMISSIONS = [
  { code: 'dashboard.view', module: 'Tableau de bord', label: 'Consulter le tableau de bord exécutif' },
  { code: 'arrivals.view', module: 'Arrivage', label: 'Consulter les arrivages' },
  { code: 'arrivals.write', module: 'Arrivage', label: 'Créer et modifier les arrivages' },
  { code: 'mes.import', module: 'Import MES', label: 'Importer et valider les fichiers MES' },
  { code: 'production.view', module: 'Production', label: 'Consulter la production (Jour / Ligne)' },
  { code: 'production.write', module: 'Production', label: 'Saisir et corriger les productions' },
  { code: 'kits.view', module: 'Rest Kit CLIM', label: 'Consulter les stocks et le grand livre Kit' },
  { code: 'kits.write', module: 'Rest Kit CLIM', label: 'Gérer et ajuster les Kits CLIM' },
  { code: 'planning.view', module: 'Plan de Production', label: 'Consulter les objectifs journaliers et mensuels' },
  { code: 'planning.write', module: 'Plan de Production', label: 'Créer et modifier les objectifs de production' },
  { code: 'masterdata.view', module: 'Modèles & Kits', label: 'Consulter le référentiel (modèles, lignes, mappings)' },
  { code: 'masterdata.write', module: 'Modèles & Kits', label: 'Gérer les modèles, kits, lignes et mappings MES' },
  { code: 'reports.export', module: 'Rapports', label: 'Exporter les rapports (Excel, CSV, PDF)' },
  { code: 'users.manage', module: 'Utilisateurs', label: 'Gérer les utilisateurs et les rôles' },
  { code: 'audit.view', module: 'Historique', label: 'Consulter le journal d’audit' },
  { code: 'settings.manage', module: 'Paramètres', label: 'Configurer les paramètres système' },
] as const;

const SYSTEM_ROLES = [
  {
    code: 'ADMINISTRATEUR',
    name: 'Administrateur',
    description: 'Accès complet à l’ensemble des modules, utilisateurs, paramètres et audit.',
    isSystem: true,
    perms: SYSTEM_PERMISSIONS.map((p) => p.code),
  },
  {
    code: 'OPERATEUR',
    name: 'Opérateur',
    description: 'Saisie des arrivages, imports MES, objectifs et corrections autorisées.',
    isSystem: true,
    perms: [
      'dashboard.view',
      'arrivals.view',
      'arrivals.write',
      'mes.import',
      'production.view',
      'production.write',
      'kits.view',
      'planning.view',
      'planning.write',
      'masterdata.view',
      'masterdata.write',
      'reports.export',
    ],
  },
  {
    code: 'CONSULTATION',
    name: 'Consultation',
    description: 'Accès en lecture seule aux tableaux de bord, stocks Kits et rapports.',
    isSystem: true,
    perms: [
      'dashboard.view',
      'arrivals.view',
      'production.view',
      'kits.view',
      'planning.view',
      'masterdata.view',
      'reports.export',
    ],
  },
] as const;

let seedPromise: Promise<void> | null = null;

export async function ensureSystemSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeed().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // 1. Seed permissions
  for (const perm of SYSTEM_PERMISSIONS) {
    await db
      .insert(permissions)
      .values({ code: perm.code, module: perm.module, label: perm.label })
      .onConflictDoNothing({ target: permissions.code });
  }

  const allPerms = await db.select().from(permissions);
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  // 2. Seed roles and role_permissions
  for (const roleDef of SYSTEM_ROLES) {
    await db
      .insert(roles)
      .values({
        code: roleDef.code,
        name: roleDef.name,
        description: roleDef.description,
        isSystem: roleDef.isSystem,
      })
      .onConflictDoNothing({ target: roles.code });

    const [roleRow] = await db.select().from(roles).where(eq(roles.code, roleDef.code));
    if (roleRow) {
      const existingCountResult = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, roleRow.id));
      if ((existingCountResult[0]?.count ?? 0) === 0) {
        for (const permCode of roleDef.perms) {
          const permId = permByCode.get(permCode);
          if (permId) {
            await db
              .insert(rolePermissions)
              .values({ roleId: roleRow.id, permissionId: permId })
              .onConflictDoNothing();
          }
        }
      }
    }
  }

  // 3. Seed default Condor brand
  await db
    .insert(brands)
    .values({
      code: 'CS',
      name: 'CONDOR',
      description: 'Condor Electronics — Division Climatisation',
      isActive: true,
    })
    .onConflictDoNothing({ target: brands.code });

  // 4. Seed initial production lines (AC1, AC2, AC05) and normalization aliases
  const initialLines = [
    { code: 'AC1', name: 'Ligne AC1', description: 'Ligne d’assemblage Climatiseurs 1', aliases: ['AC1', 'AC01', 'AC1#', 'LIGNE1'] },
    { code: 'AC2', name: 'Ligne AC2', description: 'Ligne d’assemblage Climatiseurs 2', aliases: ['AC2', 'AC02', 'AC2#', 'LIGNE2'] },
    { code: 'AC05', name: 'Ligne AC05', description: 'Ligne d’assemblage Climatiseurs 05', aliases: ['AC05', 'AC5', 'AC5#', 'AC05#'] },
  ];

  for (const lineDef of initialLines) {
    await db
      .insert(productionLines)
      .values({
        code: lineDef.code,
        name: lineDef.name,
        description: lineDef.description,
        isActive: true,
      })
      .onConflictDoNothing({ target: productionLines.code });

    const [lineRow] = await db
      .select()
      .from(productionLines)
      .where(eq(productionLines.code, lineDef.code));

    if (lineRow) {
      for (const alias of lineDef.aliases) {
        await db
          .insert(lineAliases)
          .values({ rawCode: alias, productionLineId: lineRow.id })
          .onConflictDoNothing({ target: lineAliases.rawCode });
      }
    }
  }

  // 5. Seed system settings
  const defaultSettings = [
    {
      key: 'company_name',
      value: 'CONDOR ELECTRONICS',
      description: 'Nom officiel affiché sur les rapports et exports',
    },
    {
      key: 'matching_key',
      value: ['workDate', 'rawMesCode', 'productionLineId'],
      description: 'Clé métier de détection des doublons et conflits MES',
    },
    {
      key: 'default_min_stock',
      value: 100,
      description: 'Seuil d’alerte stock bas par défaut pour les nouveaux Kits',
    },
    {
      key: 'repair_consumes_kit',
      value: false,
      description: 'Indique si Repair QTY consomme un Kit supplémentaire (désactivé par défaut)',
    },
    {
      key: 'default_language',
      value: 'fr',
      description: 'Langue principale de l’interface (fr, prêt pour ar/en)',
    },
  ];

  for (const setting of defaultSettings) {
    await db
      .insert(systemSettings)
      .values({
        key: setting.key,
        value: setting.value,
        description: setting.description,
      })
      .onConflictDoNothing({ target: systemSettings.key });
  }
}
