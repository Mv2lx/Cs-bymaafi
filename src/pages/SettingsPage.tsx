import React, { useCallback, useEffect, useState } from 'react';
import { Database, Download } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface SettingItem {
  id: number;
  key: string;
  value: unknown;
  description: string;
}

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [companyName, setCompanyName] = useState('CONDOR ELECTRONICS');
  const [defaultMinStock, setDefaultMinStock] = useState(100);
  const [defaultLang, setDefaultLang] = useState('fr');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busyDemo, setBusyDemo] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const res = await authFetch('/api/settings');
      if (res.ok) {
        const json = await res.json();
        const items: SettingItem[] = json.settings ?? [];
        setSettings(items);
        const cn = items.find((s) => s.key === 'company_name');
        const ms = items.find((s) => s.key === 'default_min_stock');
        const dl = items.find((s) => s.key === 'default_language');
        if (cn && typeof cn.value === 'string') setCompanyName(cn.value);
        if (ms && typeof ms.value === 'number') setDefaultMinStock(ms.value);
        if (dl && typeof dl.value === 'string') setDefaultLang(dl.value);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          settings: [
            { key: 'company_name', value: companyName },
            { key: 'default_min_stock', value: defaultMinStock },
            { key: 'default_language', value: defaultLang },
          ],
        }),
      });
      if (!res.ok) throw new Error('Échec sauvegarde paramètres.');
      setNotice('Paramètres système enregistrés et audités.');
      await loadSettings();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur paramètres.');
    }
  };

  const handleLoadDemo = async () => {
    setError('');
    setNotice('');
    setBusyDemo(true);
    try {
      const res = await authFetch('/api/admin/load-demo', { method: 'POST' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Impossible de charger les données de démonstration.');
      setNotice('Jeu de données de démonstration Condor chargé avec succès (CS12-ALX4T3-O/I & AS-18UW4SXPHB01-O/I).');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement démo.');
    } finally {
      setBusyDemo(false);
    }
  };

  const downloadSample = async (url: string, filename: string) => {
    const res = await authFetch(url);
    if (!res.ok) return;
    const blob = await res.blob();
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(u);
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {error && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 text-xs">
        <h2 className="text-base font-semibold text-slate-900">Paramètres Généraux de l’ERP</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Raison Sociale</label>
            <input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Seuil Alerte Stock Kit par défaut</label>
            <input type="number" min={0} value={defaultMinStock} onChange={(e) => setDefaultMinStock(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Langue Principale (i18n prêt AR/EN)</label>
            <select value={defaultLang} onChange={(e) => setDefaultLang(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
              <option value="fr">Français (Principal)</option>
              <option value="en" disabled>English (Préparé)</option>
              <option value="ar" disabled>العربية (Préparé)</option>
            </select>
          </div>
        </div>
        <div className="pt-2">
          <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md">
            Enregistrer les Paramètres
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">Règles Métier Non-Négociables Actives</h3>
        <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-5">
          <li>Clé métier MES configurée : <span className="font-mono-tabular text-slate-900">Work Date + Code MES Brut + Ligne Normalisée</span>.</li>
          <li>Indoor (-I) et Outdoor (-O) suivis dans des balances de stock strictement séparées.</li>
          <li>Repair QTY isolé de la production réelle et n’entraîne aucune consommation automatique de Kit.</li>
          <li>Aucune remise à zéro journalière ou mensuelle des soldes Kits (grand livre transactionnel continu).</li>
        </ul>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">Jeux de Tests & Environnement de Démonstration</h3>
        <p className="text-xs text-slate-600">
          Téléchargez des fichiers Excel d’exemple pour tester l’import MES et les arrivages, ou chargez un jeu de démonstration complet (uniquement sur base vide).
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void downloadSample('/api/samples/mes.xlsx', 'exemple_export_mes_condor.xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Fichier Exemple MES (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => void downloadSample('/api/samples/shipments.xlsx', 'exemple_arrivage_kits_condor.xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Fichier Exemple Arrivages (.xlsx)</span>
          </button>
          <button
            type="button"
            disabled={busyDemo}
            onClick={() => void handleLoadDemo()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B1E3D] hover:bg-[#162f59] rounded-md disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{busyDemo ? 'Chargement…' : 'Charger Données de Démonstration'}</span>
          </button>
        </div>
        {settings.length > 0 && (
          <div className="text-[11px] text-slate-400 pt-2">
            {settings.length} clé(s) de configuration active(s) en base PostgreSQL.
          </div>
        )}
      </div>
    </div>
  );
};
