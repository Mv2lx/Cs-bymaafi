import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { permissions, rolePermissions, roles, users } from '../db/schema.ts';
import { ensureSystemSeeded } from '../services/bootstrap.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  username: string;
  fullName: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  isActive: boolean;
  permissions: string[];
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

const OWNER_ADMIN_EMAIL = (process.env['ADMIN_EMAIL'] ?? 'chmaafip@gmail.com').toLowerCase();

async function syncAndLoadUser(
  uid: string,
  emailRaw: string,
  displayName?: string,
): Promise<AuthenticatedUser> {
  await ensureSystemSeeded();

  const email = emailRaw.toLowerCase().trim();
  const baseUsername = email.split('@')[0] || 'utilisateur';
  const fullName = displayName?.trim() || baseUsername;

  // Check if user exists by uid or pre-invited email
  let [existing] = await db.select().from(users).where(eq(users.uid, uid));
  if (!existing && email) {
    const [byEmail] = await db.select().from(users).where(eq(users.email, email));
    if (byEmail) {
      const [updated] = await db
        .update(users)
        .set({
          uid,
          fullName: byEmail.fullName || fullName,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, byEmail.id))
        .returning();
      existing = updated;
    }
  }

  if (!existing) {
    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const shouldBeAdmin = count === 0 || email === OWNER_ADMIN_EMAIL;
    const targetRoleCode = shouldBeAdmin ? 'ADMINISTRATEUR' : 'CONSULTATION';
    const [targetRole] = await db.select().from(roles).where(eq(roles.code, targetRoleCode));
    if (!targetRole) {
      throw new Error('Rôle système introuvable.');
    }

    const [inserted] = await db
      .insert(users)
      .values({
        uid,
        email,
        username: baseUsername,
        fullName,
        roleId: targetRole.id,
        isActive: true,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning();

    existing = inserted;
  } else {
    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, existing.id));
  }

  const [roleRow] = await db.select().from(roles).where(eq(roles.id, existing.roleId));
  const permRows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, existing.roleId));

  return {
    id: existing.id,
    uid: existing.uid,
    email: existing.email,
    username: existing.username,
    fullName: existing.fullName,
    roleId: existing.roleId,
    roleCode: roleRow?.code ?? 'CONSULTATION',
    roleName: roleRow?.name ?? 'Consultation',
    isActive: existing.isActive,
    permissions: permRows.map((p) => p.code),
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification requise : jeton manquant.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentification requise : jeton vide.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    if (!email) {
      res.status(401).json({ error: 'Compte sans adresse e-mail vérifiée.' });
      return;
    }

    const authUser = await syncAndLoadUser(decoded.uid, email, decoded.name);
    if (!authUser.isActive) {
      res.status(403).json({
        error: 'Votre compte utilisateur est désactivé. Contactez un administrateur.',
      });
      return;
    }

    req.authUser = authUser;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
  }
};

export const requirePermission = (permissionCode: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Non authentifié.' });
      return;
    }
    if (user.roleCode === 'ADMINISTRATEUR' || user.permissions.includes(permissionCode)) {
      next();
      return;
    }
    res.status(403).json({
      error: `Accès refusé : permission requise (${permissionCode}).`,
    });
  };
};
