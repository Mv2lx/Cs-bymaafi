import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { permissions, rolePermissions, roles, userSessions, users } from '../db/schema.ts';
import { ensureSystemSeeded, SYSTEM_PERMISSIONS } from '../services/bootstrap.ts';
import { hashSessionToken } from '../services/passwordService.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  matricule: string;
  email: string | null;
  username: string;
  fullName: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  permissions: string[];
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  sessionTokenHash?: string;
}

export async function loadAuthenticatedUserById(userId: number): Promise<AuthenticatedUser | null> {
  await ensureSystemSeeded();

  const [existing] = await db.select().from(users).where(eq(users.id, userId));
  if (!existing) return null;

  const [roleRow] = await db.select().from(roles).where(eq(roles.id, existing.roleId));
  const permRows = await db
    .select({ code: permissions.code })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, existing.roleId));

  const roleCode = roleRow?.code ?? 'USER';
  const effectivePermissions =
    roleCode === 'ADMINISTRATEUR'
      ? SYSTEM_PERMISSIONS.map((p) => p.code)
      : permRows.map((p) => p.code);

  return {
    id: existing.id,
    uid: existing.uid,
    matricule: existing.matricule ?? existing.username,
    email: existing.email ?? null,
    username: existing.username,
    fullName: existing.fullName,
    roleId: existing.roleId,
    roleCode,
    roleName: roleRow?.name ?? 'User',
    isActive: existing.isActive,
    mustChangePassword: existing.mustChangePassword,
    permissions: effectivePermissions,
  };
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token || null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const rawToken = extractBearerToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Authentification requise : veuillez vous connecter.' });
    return;
  }

  try {
    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();
    const [session] = await db
      .select({
        id: userSessions.id,
        userId: userSessions.userId,
        expiresAt: userSessions.expiresAt,
      })
      .from(userSessions)
      .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)));

    if (!session) {
      res.status(401).json({ error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
      return;
    }

    const authUser = await loadAuthenticatedUserById(session.userId);
    if (!authUser) {
      await db.delete(userSessions).where(eq(userSessions.id, session.id));
      res.status(401).json({ error: 'Compte introuvable. Veuillez vous reconnecter.' });
      return;
    }

    if (!authUser.isActive) {
      await db.delete(userSessions).where(eq(userSessions.userId, session.userId));
      res.status(403).json({
        error: 'Votre compte utilisateur est désactivé. Contactez un administrateur.',
      });
      return;
    }

    req.authUser = authUser;
    req.sessionTokenHash = tokenHash;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Session expirée ou invalide. Veuillez vous reconnecter.' });
  }
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'Non authentifié.' });
    return;
  }
  if (user.roleCode === 'ADMINISTRATEUR') {
    next();
    return;
  }
  res.status(403).json({
    error: 'Accès refusé : privilèges administrateur requis.',
  });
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
