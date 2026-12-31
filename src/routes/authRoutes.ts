import { Router } from 'express';
import { and, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { roles, userSessions, users } from '../db/schema.ts';
import {
  extractBearerToken,
  loadAuthenticatedUserById,
  requireAuth,
  type AuthRequest,
} from '../middleware/auth.ts';
import { writeAuditLog } from '../services/auditService.ts';
import { ensureSystemSeeded } from '../services/bootstrap.ts';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  validateMatricule,
  validatePasswordStrength,
  verifyPassword,
} from '../services/passwordService.ts';

export const authRoutes = Router();

const SESSION_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours

// Simple in-memory rate limit per matricule+IP to slow down brute-force attempts
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_ATTEMPTS = 8;
const LOCK_WINDOW_MS = 5 * 60 * 1000;

function checkRateLimit(key: string): boolean {
  const rec = loginAttempts.get(key);
  if (!rec) return true;
  if (Date.now() > rec.lockedUntil) {
    loginAttempts.delete(key);
    return true;
  }
  return rec.count < MAX_ATTEMPTS;
}

function recordFailedAttempt(key: string) {
  const now = Date.now();
  const rec = loginAttempts.get(key);
  if (!rec || now > rec.lockedUntil) {
    loginAttempts.set(key, { count: 1, lockedUntil: now + LOCK_WINDOW_MS });
  } else {
    rec.count += 1;
    rec.lockedUntil = now + LOCK_WINDOW_MS;
  }
}

async function hasConfiguredAdmin(): Promise<boolean> {
  await ensureSystemSeeded();
  const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMINISTRATEUR'));
  if (!adminRole) return false;
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(
      and(
        eq(users.roleId, adminRole.id),
        eq(users.isActive, true),
        isNotNull(users.matricule),
        isNotNull(users.passwordHash),
      ),
    );
  return count > 0;
}

async function createSessionForUser(userId: number): Promise<{ token: string; expiresAt: Date }> {
  // Clean up expired sessions opportunistically
  await db.delete(userSessions).where(lt(userSessions.expiresAt, new Date()));

  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await db.insert(userSessions).values({
    userId,
    tokenHash,
    expiresAt,
  });

  await db
    .update(users)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, userId));

  return { token, expiresAt };
}

// Public status check so the client knows whether first-run admin setup is ever needed
authRoutes.get('/status', async (_req, res) => {
  try {
    const initialized = await hasConfiguredAdmin();
    res.json({ initialized });
  } catch (error) {
    console.error('Auth status error:', error);
    res.status(500).json({ error: 'Impossible de vérifier l’état d’authentification.' });
  }
});

// One-time first-run admin setup ONLY if no active password-enabled admin exists in DB
authRoutes.post('/setup-admin', async (req, res) => {
  try {
    const alreadyInitialized = await hasConfiguredAdmin();
    if (alreadyInitialized) {
      res.status(403).json({ error: 'Un compte administrateur est déjà configuré.' });
      return;
    }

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
    const fullName = String(req.body.fullName ?? 'Administrateur Principal').trim();

    const [adminRole] = await db.select().from(roles).where(eq(roles.code, 'ADMINISTRATEUR'));
    if (!adminRole) {
      res.status(500).json({ error: 'Rôle administrateur introuvable.' });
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
        fullName: fullName || `Admin ${matCheck.matricule}`,
        roleId: adminRole.id,
        isActive: true,
      })
      .returning();

    const { token, expiresAt } = await createSessionForUser(created.id);
    const authUser = await loadAuthenticatedUserById(created.id);

    await writeAuditLog(db, {
      userId: created.id,
      username: matCheck.matricule,
      operationType: 'SETUP_ADMIN',
      entityType: 'users',
      entityId: created.id,
      details: `Initialisation du compte administrateur principal (${matCheck.matricule})`,
    });

    res.status(201).json({ token, expiresAt, user: authUser });
  } catch (error) {
    console.error('Setup admin error:', error);
    res.status(400).json({ error: 'Impossible d’initialiser le compte administrateur.' });
  }
});

// Login with Matricule + Password
authRoutes.post('/login', async (req, res) => {
  try {
    await ensureSystemSeeded();
    const matCheck = validateMatricule(req.body.matricule);
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!matCheck.valid || !password) {
      res.status(400).json({ error: 'Veuillez saisir un matricule et un mot de passe valides.' });
      return;
    }

    const attemptKey = `${req.ip ?? 'ip'}:${matCheck.matricule}`;
    if (!checkRateLimit(attemptKey)) {
      res.status(429).json({
        error: 'Trop de tentatives échouées. Veuillez patienter quelques minutes avant de réessayer.',
      });
      return;
    }

    const [account] = await db
      .select()
      .from(users)
      .where(eq(users.matricule, matCheck.matricule));

    const passwordValid = account
      ? await verifyPassword(password, account.passwordHash)
      : false;

    if (!account || !passwordValid) {
      recordFailedAttempt(attemptKey);
      res.status(401).json({ error: 'Matricule ou mot de passe incorrect.' });
      return;
    }

    if (!account.isActive) {
      res.status(403).json({
        error: 'Ce compte est désactivé. Contactez un administrateur.',
      });
      return;
    }

    loginAttempts.delete(attemptKey);

    const { token, expiresAt } = await createSessionForUser(account.id);
    const authUser = await loadAuthenticatedUserById(account.id);

    await writeAuditLog(db, {
      userId: account.id,
      username: matCheck.matricule,
      operationType: 'LOGIN',
      entityType: 'users',
      entityId: account.id,
      details: `Connexion réussie (Matricule ${matCheck.matricule})`,
    });

    res.json({ token, expiresAt, user: authUser });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Erreur lors de la connexion. Veuillez réessayer.' });
  }
});

// Logout revokes current session token server-side
authRoutes.post('/logout', async (req, res) => {
  try {
    const rawToken = extractBearerToken(req);
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      await db.delete(userSessions).where(eq(userSessions.tokenHash, tokenHash));
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    res.json({ ok: true });
  }
});

// Current authenticated user profile
authRoutes.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

// Allow authenticated user to change their own password
authRoutes.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

    const pwCheck = validatePasswordStrength(newPassword);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }

    const [account] = await db.select().from(users).where(eq(users.id, req.authUser!.id));
    if (!account) {
      res.status(404).json({ error: 'Compte introuvable.' });
      return;
    }

    const valid = await verifyPassword(currentPassword, account.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Mot de passe actuel incorrect.' });
      return;
    }

    const newHash = await hashPassword(newPassword);
    await db
      .update(users)
      .set({
        passwordHash: newHash,
        mustChangePassword: false,
        updatedAt: new Date(),
      })
      .where(eq(users.id, account.id));

    await writeAuditLog(db, {
      userId: account.id,
      username: req.authUser!.username,
      operationType: 'CHANGE_PASSWORD',
      entityType: 'users',
      entityId: account.id,
      details: `Mot de passe modifié par l’utilisateur (${req.authUser!.matricule})`,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Impossible de modifier le mot de passe.' });
  }
});
