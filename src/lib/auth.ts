export interface AuthTokenListener {
  (): void;
}

let sessionToken: string | null = null;
const unauthorizedListeners = new Set<AuthTokenListener>();

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function onUnauthorized(listener: AuthTokenListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  sessionToken = null;
  for (const listener of unauthorizedListeners) {
    listener();
  }
}

export async function loginWithMatricule(matricule: string, password: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matricule, password }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Identifiants invalides.');
  }
  setSessionToken(body.token);
  return body;
}

export async function setupInitialAdmin(matricule: string, password: string, fullName: string) {
  const res = await fetch('/api/auth/setup-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matricule, password, fullName }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body.error || 'Impossible de configurer l’administrateur.');
  }
  setSessionToken(body.token);
  return body;
}

export async function logoutSession(): Promise<void> {
  const token = sessionToken;
  setSessionToken(null);
  if (token) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore network errors on logout
    }
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  if (!sessionToken) {
    notifyUnauthorized();
    throw new Error('Authentification requise.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${sessionToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401) {
    notifyUnauthorized();
  }
  return res;
}
