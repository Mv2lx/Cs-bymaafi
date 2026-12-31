import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Boxes,
  CalendarRange,
  ClipboardList,
  Database,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { FR_LABELS } from '../i18n/fr.ts';
import type { AuthUser, ModuleId } from '../types/erp.ts';

interface LayoutProps {
  user: AuthUser;
  activeModule: ModuleId;
  onSelectModule: (m: ModuleId) => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

interface NavItem {
  id: ModuleId;
  label: string;
  permission?: string;
  icon: React.ComponentType<{ className?: string }>;
  section: 'operations' | 'referentiel' | 'admin';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: FR_LABELS.nav.dashboard, permission: 'dashboard.view', icon: LayoutDashboard, section: 'operations' },
  { id: 'arrivals', label: FR_LABELS.nav.arrivals, permission: 'arrivals.view', icon: PackagePlus, section: 'operations' },
  { id: 'mes-import', label: FR_LABELS.nav['mes-import'], permission: 'mes.import', icon: FileSpreadsheet, section: 'operations' },
  { id: 'production', label: FR_LABELS.nav.production, permission: 'production.view', icon: Activity, section: 'operations' },
  { id: 'by-line', label: FR_LABELS.nav['by-line'], permission: 'production.view', icon: BarChart3, section: 'operations' },
  { id: 'kits', label: FR_LABELS.nav.kits, permission: 'kits.view', icon: Boxes, section: 'operations' },
  { id: 'planning', label: FR_LABELS.nav.planning, permission: 'planning.view', icon: CalendarRange, section: 'referentiel' },
  { id: 'masterdata', label: FR_LABELS.nav.masterdata, permission: 'masterdata.view', icon: Database, section: 'referentiel' },
  { id: 'reports', label: FR_LABELS.nav.reports, permission: 'reports.export', icon: ClipboardList, section: 'referentiel' },
  { id: 'users', label: FR_LABELS.nav.users, permission: 'users.manage', icon: Users, section: 'admin' },
  { id: 'audit', label: FR_LABELS.nav.audit, permission: 'audit.view', icon: History, section: 'admin' },
  { id: 'settings', label: FR_LABELS.nav.settings, permission: 'settings.manage', icon: Settings, section: 'admin' },
];

export const Layout: React.FC<LayoutProps> = ({
  user,
  activeModule,
  onSelectModule,
  onSignOut,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const hasPerm = (perm?: string) =>
    !perm || user.roleCode === 'ADMINISTRATEUR' || user.permissions.includes(perm);

  const visibleItems = NAV_ITEMS.filter((item) => hasPerm(item.permission));

  const renderSection = (section: NavItem['section'], title: string) => {
    const items = visibleItems.filter((i) => i.section === section);
    if (!items.length) return null;
    return (
      <div className="mb-5">
        <div className="px-4 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400">
          {title}
        </div>
        <div className="space-y-0.5 px-2">
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectModule(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#0056B3] text-white'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0B1E3D] text-white w-64 select-none">
      <div className="px-5 py-5 border-b border-white/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded bg-[#0056B3] flex items-center justify-center font-bold text-sm tracking-tight text-white">
              CE
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white leading-tight whitespace-nowrap">
                CONDOR ERP
              </div>
              <div className="text-[11px] text-slate-400 leading-tight whitespace-nowrap">
                Production & Kits CLIM
              </div>
            </div>
          </div>
          <button
            type="button"
            className="lg:hidden text-slate-300 hover:text-white p-1"
            onClick={() => setMobileOpen(false)}
            aria-label="Fermer le menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto py-4">
        {renderSection('operations', 'Opérations')}
        {renderSection('referentiel', 'Planification & Données')}
        {renderSection('admin', 'Administration')}
      </nav>

      <div className="p-4 border-t border-white/10 bg-[#08162E]">
        <div className="flex items-center gap-2.5 mb-3">
          <div className="w-8 h-8 rounded-full bg-[#0056B3]/40 border border-white/15 flex items-center justify-center text-xs font-semibold text-white shrink-0">
            {user.fullName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
            <div className="flex items-center gap-1 text-[11px] text-slate-300 truncate">
              <ShieldCheck className="w-3 h-3 text-sky-400 shrink-0" />
              <span>{user.roleName}</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded text-xs font-medium text-slate-200 bg-white/8 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Déconnexion</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen border-r border-slate-800/40">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap hidden sm:inline">
                Condor Electronics
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">
                {FR_LABELS.nav[activeModule]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="text-xs text-slate-500 hidden md:inline whitespace-nowrap font-mono-tabular">
              Mat. {user.matricule} · {user.roleName}
            </span>
            <button
              type="button"
              onClick={() => onSelectModule('mes-import')}
              className="px-3.5 py-1.5 rounded-md bg-[#0056B3] hover:bg-[#004494] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              Importer MES
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          <div className="hidden print-header mb-6 border-b-2 border-[#0B1E3D] pb-3">
            <div className="text-lg font-bold text-[#0B1E3D]">
              CONDOR ELECTRONICS — CONDOR PRODUCTION MANAGER
            </div>
            <div className="text-xs text-slate-600">
              Module : {FR_LABELS.nav[activeModule]} · Édité le{' '}
              {new Date().toLocaleDateString('fr-FR')} par {user.fullName}
            </div>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
};
