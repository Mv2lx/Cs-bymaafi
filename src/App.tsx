import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { ShieldCheck } from 'lucide-react';
import { Layout } from './components/Layout.tsx';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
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
  const [signedIn, setSignedIn] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');

  const fetchProfile = useCallback(async () => {
    setAuthError('');
    try {
      const res = await authFetch('/api/me');
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || 'Accès refusé.');
      }
      setUser(body.user);
    } catch (e) {
      setUser(null);
      setAuthError(e instanceof Error ? e.message : 'Erreur d’authentification.');
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setAuthReady(true);
      if (fbUser) {
        setSignedIn(true);
        void fetchProfile();
      } else {
        setSignedIn(false);
        setUser(null);
      }
    });
    return () => unsub();
  }, [fetchProfile]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : 'Connexion annulée ou impossible.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setUser(null);
    setSignedIn(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-sm text-slate-600">
        Initialisation de Condor Production Manager…
      </div>
    );
  }

  if (!signedIn || !user) {
    return (
      <div className="min-h-screen bg-[#0B1E3D] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-[#0056B3] text-white flex items-center justify-center font-bold text-base">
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

          <div className="border-t border-slate-100 pt-5 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Connexion Sécurisée Multi-Utilisateurs
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Accès centralisé à la base PostgreSQL avec contrôle par rôles (Administrateur, Opérateur, Consultation) et traçabilité complète des opérations.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="w-full py-2.5 px-4 rounded-md bg-[#0056B3] hover:bg-[#004494] text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {signingIn ? 'Connexion en cours…' : 'Se connecter avec Google'}
          </button>

          {signedIn && !user && (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full py-2 px-4 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
            >
              Changer de compte
            </button>
          )}

          <div className="flex items-center gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-4">
            <ShieldCheck className="w-4 h-4 text-[#0056B3] shrink-0" />
            <span>Journalisation d’audit active sur toutes les transactions.</span>
          </div>
        </div>
      </div>
    );
  }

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
      {activeModule === 'users' && <UsersPage />}
      {activeModule === 'audit' && <AuditPage />}
      {activeModule === 'settings' && <SettingsPage />}
    </Layout>
  );
}
