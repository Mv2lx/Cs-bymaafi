import { Router } from 'express';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  dailyTargets,
  inventoryTransactions,
  mesImportRows,
  mesImports,
  mesModelMappings,
  monthlyTargets,
  permissions,
  productionRecords,
  rolePermissions,
  roles,
  shipmentDetails,
  shipments,
  systemSettings,
  userSessions,
  users,
} from '../db/schema.ts';
import { requireAdmin, requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { writeAuditLog } from '../services/auditService.ts';
import {
  hashPassword,
  validateMatricule,
  validatePasswordStrength,
  verifyPassword,
} from '../services/passwordService.ts';

export const adminRoutes = Router();

// Simple in-memory rate limit for sensitive password-verified reset calls
const resetAttempts = new Map<number, { count: number; lockedUntil: number }>();
const MAX_RESET_ATTEMPTS = 5;
const RESET_LOCK_MS = 5 * 60 * 1000;

function checkResetRateLimit(userId: number): boolean {
  const rec = resetAttempts.get(userId);
  if (!rec) return true;
  if (Date.now() > rec.lockedUntil) {
    resetAttempts.delete(userId);
    return true;
  }
  return rec.count < MAX_RESET_ATTEMPTS;
}

function recordFailedResetAttempt(userId: number) {
  const now = Date.now();
  const rec = resetAttempts.get(userId);
  if (!rec || now > rec.lockedUntil) {
    resetAttempts.set(userId, { count: 1, lockedUntil: now + RESET_LOCK_MS });
  } else {
    rec.count += 1;
    rec.lockedUntil = now + RESET_LOCK_MS;
  }
}

// Current signed-in user profile & permissions
adminRoutes.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

async function countActiveAdmins(excludeUserId?: number): Promise<number> {
  const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMINISTRATEUR'));
  if (!adminRole) return 0;
  const conds = [eq(users.roleId, adminRole.id), eq(users.isActive, true)];
  if (excludeUserId !== undefined) {
    conds.push(ne(users.id, excludeUserId));
  }
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(and(...conds));
  return count;
}

// List users (Admin only — never exposes passwordHash)
adminRoutes.get('/users', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const allUsers = await db
      .select({
        id: users.id,
        uid: users.uid,
        matricule: users.matricule,
        email: users.email,
        username: users.username,
        fullName: users.fullName,
        roleId: users.roleId,
        roleCode: roles.code,
        roleName: roles.name,
        isActive: users.isActive,
        mustChangePassword: users.mustChangePassword,
        hasPassword: sql<boolean>`${users.passwordHash} IS NOT NULL`,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .orderBy(asc(users.id));

    res.json({ users: allUsers });
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des utilisateurs.' });
  }
});

// Create user account with unique Matricule and custom hashed Password (Admin only)
adminRoutes.post('/users', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const matCheck = validateMatricule(req.body.matricule);
    if (!matCheck.valid) {
      res.status(400).json({ error: matCheck.error });
      return;
    }

    const password = String(req.body.password ?? '');
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const fullName = String(req.body.fullName ?? '').trim();
    if (!fullName) {
      res.status(400).json({ error: 'Le nom complet est obligatoire.' });
      return;
    }

    const roleId = Number(req.body.roleId);
    if (!Number.isFinite(roleId)) {
      res.status(400).json({ error: 'Le rôle est obligatoire.' });
      return;
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.id, roleId));
    if (!roleRow || !['ADMINISTRATEUR', 'USER'].includes(roleRow.code)) {
      res.status(400).json({ error: 'Rôle invalide. Choisissez Admin ou User.' });
      return;
    }

    const [existingMat] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.matricule, matCheck.matricule));
    if (existingMat) {
      res.status(409).json({ error: `Le matricule ${matCheck.matricule} est déjà utilisé.` });
      return;
    }

    const passwordHash = await hashPassword(password);
    const [created] = await db
      .insert(users)
      .values({
        uid: `emp:${matCheck.matricule}`,
        matricule: matCheck.matricule,
        passwordHash,
        mustChangePassword: false,
        email: null,
        username: matCheck.matricule,
        fullName,
        roleId: roleRow.id,
        isActive: true,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        matricule: users.matricule,
        username: users.username,
        fullName: users.fullName,
        roleId: users.roleId,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.matricule,
      operationType: 'CREATE_USER',
      entityType: 'users',
      entityId: created.id,
      newValue: { matricule: matCheck.matricule, fullName, roleCode: roleRow.code },
      details: `Création du compte employé ${matCheck.matricule} (${fullName}, rôle ${roleRow.name})`,
    });

    res.status(201).json({
      ...created,
      roleCode: roleRow.code,
      roleName: roleRow.name,
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(400).json({ error: 'Impossible de créer l’utilisateur (matricule déjà enregistré).' });
  }
});

// Edit user account information (Matricule, Full Name, Role, Active State) — Admin only
adminRoutes.patch('/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }

    const [existing] = await db.select().from(users).where(eq(users.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    let nextMatricule = existing.matricule;
    if (req.body.matricule !== undefined) {
      const matCheck = validateMatricule(req.body.matricule);
      if (!matCheck.valid) {
        res.status(400).json({ error: matCheck.error });
        return;
      }
      if (matCheck.matricule !== existing.matricule) {
        const [dup] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.matricule, matCheck.matricule), ne(users.id, id)));
        if (dup) {
          res.status(409).json({ error: `Le matricule ${matCheck.matricule} est déjà utilisé.` });
          return;
        }
        nextMatricule = matCheck.matricule;
      }
    }

    const nextFullName =
      req.body.fullName !== undefined ? String(req.body.fullName).trim() : existing.fullName;
    if (!nextFullName) {
      res.status(400).json({ error: 'Le nom complet ne peut pas être vide.' });
      return;
    }

    const nextRoleId = req.body.roleId !== undefined ? Number(req.body.roleId) : existing.roleId;
    const [targetRole] = await db.select().from(roles).where(eq(roles.id, nextRoleId));
    if (!targetRole || !['ADMINISTRATEUR', 'USER'].includes(targetRole.code)) {
      res.status(400).json({ error: 'Rôle invalide. Choisissez Admin ou User.' });
      return;
    }

    const nextIsActive =
      req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive;

    const [existingRole] = await db.select().from(roles).where(eq(roles.id, existing.roleId));

    // Self-protection rules
    if (id === req.authUser!.id && !nextIsActive) {
      res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte administrateur.' });
      return;
    }
    if (id === req.authUser!.id && targetRole.code !== 'ADMINISTRATEUR') {
      res.status(400).json({ error: 'Vous ne pouvez pas retirer vos propres privilèges Admin.' });
      return;
    }

    // Protect last active Admin account
    if (
      existingRole?.code === 'ADMINISTRATEUR' &&
      existing.isActive &&
      (!nextIsActive || targetRole.code !== 'ADMINISTRATEUR')
    ) {
      const otherAdmins = await countActiveAdmins(id);
      if (otherAdmins < 1) {
        res.status(400).json({
          error: 'Impossible de désactiver ou rétrograder le dernier compte Admin actif.',
        });
        return;
      }
    }

    const [updated] = await db
      .update(users)
      .set({
        matricule: nextMatricule,
        username: nextMatricule ?? existing.username,
        fullName: nextFullName,
        roleId: nextRoleId,
        isActive: nextIsActive,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        uid: users.uid,
        matricule: users.matricule,
        username: users.username,
        fullName: users.fullName,
        roleId: users.roleId,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      });

    // Revoke active sessions if user was disabled or role changed
    if (!nextIsActive || nextRoleId !== existing.roleId) {
      await db.delete(userSessions).where(eq(userSessions.userId, id));
    }

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.matricule,
      operationType: existing.isActive !== nextIsActive && !nextIsActive ? 'DISABLE_USER' : 'UPDATE_USER',
      entityType: 'users',
      entityId: id,
      previousValue: {
        matricule: existing.matricule,
        fullName: existing.fullName,
        roleId: existing.roleId,
        isActive: existing.isActive,
      },
      newValue: {
        matricule: updated.matricule,
        fullName: updated.fullName,
        roleId: updated.roleId,
        isActive: updated.isActive,
      },
      details: `Mise à jour compte ${updated.matricule ?? existing.email} (Rôle=${targetRole.name}, Actif=${updated.isActive})`,
    });

    res.json({
      ...updated,
      roleCode: targetRole.code,
      roleName: targetRole.name,
    });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Erreur lors de la modification de l’utilisateur.' });
  }
});

// Reset user password (Admin only — revokes all existing sessions for that user)
adminRoutes.post('/users/:id/reset-password', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }

    const password = String(req.body.password ?? '');
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const [existing] = await db.select().from(users).where(eq(users.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    await db
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: false,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));

    // Invalidate all existing sessions so the new password takes immediate effect
    if (id !== req.authUser!.id) {
      await db.delete(userSessions).where(eq(userSessions.userId, id));
    }

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.matricule,
      operationType: 'RESET_PASSWORD',
      entityType: 'users',
      entityId: id,
      details: `Réinitialisation du mot de passe pour ${existing.matricule ?? existing.username}`,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Erreur lors de la réinitialisation du mot de passe.' });
  }
});

// Delete user account (Admin only — detaches historical FK references safely without losing records)
adminRoutes.delete('/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }

    if (id === req.authUser!.id) {
      res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte administrateur.' });
      return;
    }

    const [existing] = await db.select().from(users).where(eq(users.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    const [existingRole] = await db.select().from(roles).where(eq(roles.id, existing.roleId));
    if (existingRole?.code === 'ADMINISTRATEUR' && existing.isActive) {
      const otherAdmins = await countActiveAdmins(id);
      if (otherAdmins < 1) {
        res.status(400).json({
          error: 'Impossible de supprimer le dernier compte Admin actif.',
        });
        return;
      }
    }

    await db.transaction(async (tx) => {
      // Preserve all historical ERP records by nulling nullable user ID references (username snapshots remain)
      await tx.update(mesModelMappings).set({ updatedById: null }).where(eq(mesModelMappings.updatedById, id));
      await tx.update(shipments).set({ createdById: null }).where(eq(shipments.createdById, id));
      await tx.update(mesImports).set({ importedById: null }).where(eq(mesImports.importedById, id));
      await tx.update(productionRecords).set({ createdById: null }).where(eq(productionRecords.createdById, id));
      await tx.update(productionRecords).set({ updatedById: null }).where(eq(productionRecords.updatedById, id));
      await tx.update(dailyTargets).set({ createdById: null }).where(eq(dailyTargets.createdById, id));
      await tx.update(monthlyTargets).set({ createdById: null }).where(eq(monthlyTargets.createdById, id));
      await tx.update(inventoryTransactions).set({ userId: null }).where(eq(inventoryTransactions.userId, id));
      await tx.update(auditLogs).set({ userId: null }).where(eq(auditLogs.userId, id));
      await tx.update(systemSettings).set({ updatedById: null }).where(eq(systemSettings.updatedById, id));

      await tx.delete(userSessions).where(eq(userSessions.userId, id));
      await tx.delete(users).where(eq(users.id, id));

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'DELETE_USER',
        entityType: 'users',
        entityId: id,
        previousValue: {
          matricule: existing.matricule,
          fullName: existing.fullName,
          roleCode: existingRole?.code,
        },
        details: `Suppression du compte utilisateur ${existing.matricule ?? existing.email} (historique préservé)`,
      });
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Erreur lors de la suppression du compte utilisateur.' });
  }
});

// Roles & Permissions (returns the two active RBAC roles: Admin and User)
adminRoutes.get('/roles', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [allRoles, allPerms, allRolePerms] = await Promise.all([
      db
        .select()
        .from(roles)
        .where(inArray(roles.code, ['ADMINISTRATEUR', 'USER']))
        .orderBy(asc(roles.id)),
      db.select().from(permissions).orderBy(asc(permissions.id)),
      db.select().from(rolePermissions),
    ]);

    const permsByRole = new Map<number, number[]>();
    for (const rp of allRolePerms) {
      const arr = permsByRole.get(rp.roleId) ?? [];
      arr.push(rp.permissionId);
      permsByRole.set(rp.roleId, arr);
    }

    res.json({
      roles: allRoles.map((r) => ({
        ...r,
        permissionIds: permsByRole.get(r.id) ?? [],
      })),
      permissions: allPerms,
    });
  } catch (error) {
    console.error('List roles error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des rôles.' });
  }
});

// Audit Logs (Admin only)
adminRoutes.get('/audit-logs', requireAuth, requirePermission('audit.view'), async (req, res) => {
  try {
    const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
    const operationType = typeof req.query.operationType === 'string' ? req.query.operationType.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const limit = Math.min(300, Math.max(20, Number(req.query.limit ?? 100)));

    const conds = [];
    if (entityType) conds.push(eq(auditLogs.entityType, entityType));
    if (operationType) conds.push(eq(auditLogs.operationType, operationType));

    const rows = await db
      .select()
      .from(auditLogs)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(auditLogs.id))
      .limit(limit);

    const filtered = search
      ? rows.filter(
          (r) =>
            r.username.toLowerCase().includes(search) ||
            r.operationType.toLowerCase().includes(search) ||
            r.entityType.toLowerCase().includes(search) ||
            (r.details ?? '').toLowerCase().includes(search),
        )
      : rows;

    res.json({ logs: filtered });
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement du journal d’audit.' });
  }
});

// System Settings
adminRoutes.get('/settings', requireAuth, requirePermission('settings.manage'), async (_req, res) => {
  try {
    const rows = await db.select().from(systemSettings).orderBy(asc(systemSettings.key));
    res.json({ settings: rows });
  } catch (error) {
    console.error('Settings load error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des paramètres.' });
  }
});

adminRoutes.patch('/settings', requireAuth, requirePermission('settings.manage'), async (req: AuthRequest, res) => {
  try {
    const updates = Array.isArray(req.body.settings) ? req.body.settings : [];
    for (const item of updates) {
      const key = String(item.key ?? '').trim();
      if (!key) continue;
      const [existing] = await db.select().from(systemSettings).where(eq(systemSettings.key, key));
      if (existing) {
        await db
          .update(systemSettings)
          .set({ value: item.value, updatedById: req.authUser!.id, updatedAt: new Date() })
          .where(eq(systemSettings.id, existing.id));

        await writeAuditLog(db, {
          userId: req.authUser!.id,
          username: req.authUser!.matricule,
          operationType: 'SETTINGS_UPDATE',
          entityType: 'system_settings',
          entityId: key,
          previousValue: existing.value,
          newValue: item.value,
          details: `Modification paramètre système ${key}`,
        });
      }
    }
    const rows = await db.select().from(systemSettings).orderBy(asc(systemSettings.key));
    res.json({ settings: rows });
  } catch (error) {
    console.error('Settings update error:', error);
    res.status(500).json({ error: 'Erreur lors de la sauvegarde des paramètres.' });
  }
});

// Update permissions assigned to a standard role (e.g., USER). Admin always retains unrestricted access.
adminRoutes.put('/roles/:id/permissions', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const roleId = Number(req.params.id);
    if (!Number.isFinite(roleId)) {
      res.status(400).json({ error: 'Identifiant de rôle invalide.' });
      return;
    }

    const [roleRow] = await db.select().from(roles).where(eq(roles.id, roleId));
    if (!roleRow || !['ADMINISTRATEUR', 'USER'].includes(roleRow.code)) {
      res.status(404).json({ error: 'Rôle introuvable.' });
      return;
    }

    if (roleRow.code === 'ADMINISTRATEUR') {
      res.status(400).json({
        error: 'Le rôle Admin dispose en permanence de toutes les permissions du système.',
      });
      return;
    }

    const rawIds = Array.isArray(req.body.permissionIds) ? req.body.permissionIds : [];
    const requestedIds = Array.from(
      new Set(
        rawIds
          .map((x: unknown) => Number(x))
          .filter((n: number) => Number.isInteger(n) && n > 0),
      ),
    ) as number[];

    const validPerms =
      requestedIds.length > 0
        ? await db.select().from(permissions).where(inArray(permissions.id, requestedIds))
        : [];
    const validIds = validPerms.map((p) => p.id);

    await db.transaction(async (tx) => {
      const previousRows = await tx
        .select({ permissionId: rolePermissions.permissionId })
        .from(rolePermissions)
        .where(eq(rolePermissions.roleId, roleId));

      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (validIds.length > 0) {
        await tx.insert(rolePermissions).values(
          validIds.map((permissionId) => ({
            roleId,
            permissionId,
          })),
        );
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'UPDATE_ROLE_PERMISSIONS',
        entityType: 'roles',
        entityId: roleId,
        previousValue: { permissionIds: previousRows.map((p) => p.permissionId) },
        newValue: { permissionIds: validIds, permissionCodes: validPerms.map((p) => p.code) },
        details: `Mise à jour des droits du rôle ${roleRow.name} (${validIds.length} permission(s) active(s))`,
      });
    });

    res.json({ ok: true, roleId, permissionIds: validIds });
  } catch (error) {
    console.error('Update role permissions error:', error);
    res.status(500).json({ error: 'Erreur lors de la mise à jour des permissions du rôle.' });
  }
});

type ResetScope = 'planning' | 'production' | 'arrivals' | 'all_operations';
const VALID_RESET_SCOPES: ResetScope[] = ['planning', 'production', 'arrivals', 'all_operations'];

const RESET_SCOPE_LABELS: Record<ResetScope, string> = {
  planning: 'Planification (objectifs journaliers et mensuels)',
  production: 'Production & Imports MES',
  arrivals: 'Arrivages & Réceptions Kits',
  all_operations: 'Toutes les données opérationnelles',
};

async function recalculateRunningBalances(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
) {
  const remaining = await tx
    .select({
      id: inventoryTransactions.id,
      kitId: inventoryTransactions.kitId,
      qtyIn: inventoryTransactions.qtyIn,
      qtyOut: inventoryTransactions.qtyOut,
      runningBalance: inventoryTransactions.runningBalance,
    })
    .from(inventoryTransactions)
    .orderBy(asc(inventoryTransactions.transactionDate), asc(inventoryTransactions.id));

  const balanceByKit = new Map<number, number>();
  for (const row of remaining) {
    const prev = balanceByKit.get(row.kitId) ?? 0;
    const next = prev + row.qtyIn - row.qtyOut;
    balanceByKit.set(row.kitId, next);
    if (next !== row.runningBalance) {
      await tx
        .update(inventoryTransactions)
        .set({ runningBalance: next })
        .where(eq(inventoryTransactions.id, row.id));
    }
  }
}

// Mandatory password-verified scoped system reset (Admin only)
adminRoutes.post('/admin/reset', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const scopeRaw = String(req.body.scope ?? '').trim() as ResetScope;
    if (!VALID_RESET_SCOPES.includes(scopeRaw)) {
      res.status(400).json({ error: 'Périmètre de remise à zéro invalide.' });
      return;
    }

    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({
        error: 'Le mot de passe du compte connecté est obligatoire pour exécuter une remise à zéro.',
      });
      return;
    }

    if (!checkResetRateLimit(req.authUser!.id)) {
      res.status(429).json({
        error: 'Trop de tentatives de mot de passe incorrectes. Veuillez patienter 5 minutes.',
      });
      return;
    }

    const [account] = await db
      .select({ id: users.id, passwordHash: users.passwordHash, matricule: users.matricule })
      .from(users)
      .where(eq(users.id, req.authUser!.id));

    if (!account || !account.passwordHash) {
      res.status(401).json({ error: 'Vérification du compte impossible.' });
      return;
    }

    const ok = await verifyPassword(password, account.passwordHash);
    if (!ok) {
      recordFailedResetAttempt(req.authUser!.id);
      await writeAuditLog(db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'RESET_DENIED',
        entityType: 'system_reset',
        entityId: scopeRaw,
        details: `Tentative de remise à zéro refusée (${RESET_SCOPE_LABELS[scopeRaw]}) : mot de passe invalide.`,
      });
      res.status(401).json({
        error: 'Mot de passe incorrect. La remise à zéro a été bloquée.',
      });
      return;
    }

    resetAttempts.delete(req.authUser!.id);

    const deleted: Record<string, number> = {};

    await db.transaction(async (tx) => {
      if (scopeRaw === 'planning') {
        const dt = await tx.delete(dailyTargets).returning({ id: dailyTargets.id });
        const mt = await tx.delete(monthlyTargets).returning({ id: monthlyTargets.id });
        deleted.dailyTargets = dt.length;
        deleted.monthlyTargets = mt.length;
      } else if (scopeRaw === 'production') {
        const pr = await tx.delete(productionRecords).returning({ id: productionRecords.id });
        const mir = await tx.delete(mesImportRows).returning({ id: mesImportRows.id });
        const mi = await tx.delete(mesImports).returning({ id: mesImports.id });
        const it = await tx
          .delete(inventoryTransactions)
          .where(inArray(inventoryTransactions.transactionType, ['PRODUCTION', 'CORRECTION_PRODUCTION']))
          .returning({ id: inventoryTransactions.id });
        await recalculateRunningBalances(tx);
        deleted.productionRecords = pr.length;
        deleted.mesImportRows = mir.length;
        deleted.mesImports = mi.length;
        deleted.inventoryTransactions = it.length;
      } else if (scopeRaw === 'arrivals') {
        const sd = await tx.delete(shipmentDetails).returning({ id: shipmentDetails.id });
        const sh = await tx.delete(shipments).returning({ id: shipments.id });
        const it = await tx
          .delete(inventoryTransactions)
          .where(inArray(inventoryTransactions.transactionType, ['ARRIVAGE', 'CORRECTION_ARRIVAGE']))
          .returning({ id: inventoryTransactions.id });
        await recalculateRunningBalances(tx);
        deleted.shipmentDetails = sd.length;
        deleted.shipments = sh.length;
        deleted.inventoryTransactions = it.length;
      } else if (scopeRaw === 'all_operations') {
        const dt = await tx.delete(dailyTargets).returning({ id: dailyTargets.id });
        const mt = await tx.delete(monthlyTargets).returning({ id: monthlyTargets.id });
        const pr = await tx.delete(productionRecords).returning({ id: productionRecords.id });
        const mir = await tx.delete(mesImportRows).returning({ id: mesImportRows.id });
        const mi = await tx.delete(mesImports).returning({ id: mesImports.id });
        const sd = await tx.delete(shipmentDetails).returning({ id: shipmentDetails.id });
        const sh = await tx.delete(shipments).returning({ id: shipments.id });
        const it = await tx.delete(inventoryTransactions).returning({ id: inventoryTransactions.id });
        deleted.dailyTargets = dt.length;
        deleted.monthlyTargets = mt.length;
        deleted.productionRecords = pr.length;
        deleted.mesImportRows = mir.length;
        deleted.mesImports = mi.length;
        deleted.shipmentDetails = sd.length;
        deleted.shipments = sh.length;
        deleted.inventoryTransactions = it.length;
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'SYSTEM_RESET',
        entityType: 'system_reset',
        entityId: scopeRaw,
        newValue: { scope: scopeRaw, deleted },
        details: `Remise à zéro exécutée après vérification du mot de passe — ${RESET_SCOPE_LABELS[scopeRaw]}`,
      });
    });

    res.json({ ok: true, scope: scopeRaw, deleted });
  } catch (error) {
    console.error('System reset error:', error);
    res.status(500).json({ error: 'Erreur lors de la remise à zéro des données.' });
  }
});

