import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { Layout } from './components/Layout.tsx';
import {
  loginWithMatricule,
  logoutSession,
  onUnauthorized,
  setupInitialAdmin,
} from './lib/auth.ts';
import { ArrivagePage } from './pages/ArrivagePage.tsx';
import { AuditPage } from './pages/AuditPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { MasterDataPage } from './pages/MasterDataPage.tsx';
import { MesImportPage } from './pages/MesImportPage.tsx';
import { PlanProductionPage } from './pages/PlanProductionPage.tsx';
import { ProdParLignePage } from './pages/ProdParLignePage.tsx';
import { ReaParJourPage } from './pages/ReaParJourPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { RestKitPage } from './pages/RestKitPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { UsersPage } from './pages/UsersPage.tsx';
import type { AuthUser, ModuleId } from './types/erp.ts';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');

  // Login / setup form state
  const [matricule, setMatricule] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setNeedsInitialSetup(data.initialized === false);
        setAuthReady(true);
      })
      .catch(() => {
        if (!active) return;
        setNeedsInitialSetup(false);
        setAuthReady(true);
      });

    const unsub = onUnauthorized(() => {
      setUser(null);
      setActiveModule('dashboard');
      setAuthError('Votre session a expiré. Veuillez vous reconnecter.');
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setSigningIn(true);
    try {
      const result = needsInitialSetup
        ? await setupInitialAdmin(matricule, password, fullName || 'Administrateur Principal')
        : await loginWithMatricule(matricule, password);
      setUser(result.user);
      setNeedsInitialSetup(false);
      setPassword('');
      setActiveModule('dashboard');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Identifiants invalides.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logoutSession();
    setUser(null);
    setPassword('');
    setAuthError('');
    setActiveModule('dashboard');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-sm text-slate-600">
        Initialisation de Condor Production Manager…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#0B1E3D] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-[#0056B3] text-white flex items-center justify-center font-bold text-base shrink-0">
              CE
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#0B1E3D] leading-tight">
                Condor Production Manager
              </h1>
              <p className="text-xs text-slate-500">
                Condor Electronics · ERP Production, MES & Kits CLIM
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-900">
              {needsInitialSetup
                ? 'Configuration du Compte Administrateur Principal'
                : 'Connexion Interne par Matricule'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {needsInitialSetup
                ? 'Aucun administrateur n’est encore configuré. Définissez le matricule et le mot de passe principal.'
                : 'Saisissez votre matricule employé et votre mot de passe pour accéder au système.'}
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {needsInitialSetup && (
              <div>
                <label
                  htmlFor="login-fullname"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Nom complet
                </label>
                <div className="relative">
                  <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Administrateur Principal"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0056B3]/30 focus:border-[#0056B3]"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="login-matricule"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Matricule (Employee ID)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="login-matricule"
                  type="text"
                  required
                  autoComplete="username"
                  autoFocus
                  value={matricule}
                  onChange={(e) => setMatricule(e.target.value)}
                  placeholder="Ex : 30596"
                  className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-tabular border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0056B3]/30 focus:border-[#0056B3]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Mot de passe
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={needsInitialSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0056B3]/30 focus:border-[#0056B3]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={signingIn}
              className="w-full py-2.5 px-4 rounded-md bg-[#0056B3] hover:bg-[#004494] text-white text-sm font-medium transition-colors disabled:opacity-50"
            >
              {signingIn
                ? 'Vérification en cours…'
                : needsInitialSetup
                  ? 'Créer le Compte Admin'
                  : 'Se connecter'}
            </button>
          </form>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-4">
            <ShieldCheck className="w-4 h-4 text-[#0056B3] shrink-0" />
            <span>Accès restreint aux employés autorisés. Journalisation d’audit active.</span>
          </div>
        </div>
      </div>
    );
  }

  const isAdmin = user.roleCode === 'ADMINISTRATEUR';

  return (
    <Layout
      user={user}
      activeModule={activeModule}
      onSelectModule={setActiveModule}
      onSignOut={() => void handleSignOut()}
    >
      {activeModule === 'dashboard' && <DashboardPage onNavigate={setActiveModule} />}
      {activeModule === 'arrivals' && <ArrivagePage user={user} />}
      {activeModule === 'mes-import' && <MesImportPage />}
      {activeModule === 'production' && <ReaParJourPage user={user} />}
      {activeModule === 'by-line' && <ProdParLignePage />}
      {activeModule === 'kits' && <RestKitPage />}
      {activeModule === 'planning' && <PlanProductionPage user={user} />}
      {activeModule === 'masterdata' && <MasterDataPage user={user} />}
      {activeModule === 'reports' && <ReportsPage />}
      {activeModule === 'users' && isAdmin && <UsersPage currentUser={user} />}
      {activeModule === 'audit' && isAdmin && <AuditPage />}
      {activeModule === 'settings' && isAdmin && <SettingsPage />}
    </Layout>
  );
}
