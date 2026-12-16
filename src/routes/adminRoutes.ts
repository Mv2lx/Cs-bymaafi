import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  permissions,
  rolePermissions,
  roles,
  systemSettings,
  users,
} from '../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { writeAuditLog } from '../services/auditService.ts';

export const adminRoutes = Router();

// Current signed-in user profile & permissions
adminRoutes.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

// List users
adminRoutes.get('/users', requireAuth, requirePermission('users.manage'), async (_req, res) => {
  try {
    const allUsers = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        username: users.username,
        fullName: users.fullName,
        roleId: users.roleId,
        roleCode: roles.code,
        roleName: roles.name,
        isActive: users.isActive,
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

// Pre-register / invite user with specific role
adminRoutes.post('/users', requireAuth, requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const email = String(req.body.email ?? '').trim().toLowerCase();
    const fullName = String(req.body.fullName ?? '').trim();
    const roleId = Number(req.body.roleId);
    if (!email || !email.includes('@') || !Number.isFinite(roleId)) {
      res.status(400).json({ error: 'Adresse e-mail valide et rôle obligatoires.' });
      return;
    }

    const username = String(req.body.username ?? email.split('@')[0]).trim();
    const [created] = await db
      .insert(users)
      .values({
        uid: `pending:${email}`,
        email,
        username,
        fullName: fullName || username,
        roleId,
        isActive: true,
      })
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.username,
      operationType: 'CREATE_USER',
      entityType: 'users',
      entityId: created.id,
      newValue: { email, username, roleId },
      details: `Création/invitation utilisateur ${email}`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create user error:', error);
    res.status(400).json({ error: 'Impossible de créer l’utilisateur (e-mail déjà enregistré).' });
  }
});

// Update user role or active state (disabling preserves all historical records)
adminRoutes.patch('/users/:id', requireAuth, requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(users).where(eq(users.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    if (id === req.authUser!.id && req.body.isActive === false) {
      res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte administrateur.' });
      return;
    }

    const roleId = req.body.roleId !== undefined ? Number(req.body.roleId) : existing.roleId;
    const isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive;
    const fullName = req.body.fullName !== undefined ? String(req.body.fullName).trim() : existing.fullName;

    const [updated] = await db
      .update(users)
      .set({ roleId, isActive, fullName, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.username,
      operationType: existing.isActive !== isActive && !isActive ? 'DISABLE_USER' : 'UPDATE_USER',
      entityType: 'users',
      entityId: id,
      previousValue: { roleId: existing.roleId, isActive: existing.isActive },
      newValue: { roleId: updated.roleId, isActive: updated.isActive },
      details: `Mise à jour compte ${existing.email} (Actif=${updated.isActive})`,
    });

    res.json(updated);
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Erreur lors de la modification de l’utilisateur.' });
  }
});

// Roles & Permissions (extensible)
adminRoutes.get('/roles', requireAuth, requirePermission('users.manage'), async (_req, res) => {
  try {
    const [allRoles, allPerms, allRolePerms] = await Promise.all([
      db.select().from(roles).orderBy(asc(roles.id)),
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

adminRoutes.post('/roles', requireAuth, requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const name = String(req.body.name ?? '').trim();
    const description = String(req.body.description ?? '').trim();
    const permissionIds: number[] = Array.isArray(req.body.permissionIds)
      ? req.body.permissionIds.map(Number).filter(Number.isFinite)
      : [];

    if (!code || !name) {
      res.status(400).json({ error: 'Code et nom du rôle obligatoires.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [role] = await tx
        .insert(roles)
        .values({ code, name, description, isSystem: false })
        .returning();

      for (const pid of permissionIds) {
        await tx
          .insert(rolePermissions)
          .values({ roleId: role.id, permissionId: pid })
          .onConflictDoNothing();
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'CREATE_ROLE',
        entityType: 'roles',
        entityId: role.id,
        newValue: { role, permissionIds },
        details: `Création du rôle personnalisé ${name} (${code})`,
      });

      return role;
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create role error:', error);
    res.status(400).json({ error: 'Impossible de créer le rôle (code déjà utilisé).' });
  }
});

// Audit Logs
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
adminRoutes.get('/settings', requireAuth, async (_req, res) => {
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
          username: req.authUser!.username,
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
