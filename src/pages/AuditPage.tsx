import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface AuditRow {
  id: number;
  userId: number | null;
  username: string;
  operationType: string;
  entityType: string;
  entityId: string;
  previousValue: unknown;
  newValue: unknown;
  details: string;
  createdAt: string;
}

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [search, setSearch] = useState('');
  const [entityType, setEntityType] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '150' });
      if (search) qs.set('search', search);
      if (entityType) qs.set('entityType', entityType);
      const res = await authFetch(`/api/audit-logs?${qs.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setLogs(json.logs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [search, entityType]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Rechercher utilisateur, opération ou détail…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
          />
        </div>
        <select value={entityType} onChange={(e) => setEntityType(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white">
          <option value="">Toutes entités</option>
          <option value="shipments">Arrivages</option>
          <option value="mes_imports">Imports MES</option>
          <option value="production_records">Production</option>
          <option value="kits">Kits</option>
          <option value="mes_model_mappings">Mappings MES</option>
          <option value="users">Utilisateurs</option>
          <option value="system_settings">Paramètres</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Date & Heure</th>
                <th className="py-2.5 px-4">Utilisateur</th>
                <th className="py-2.5 px-4">Opération</th>
                <th className="py-2.5 px-4">Entité / ID</th>
                <th className="py-2.5 px-4">Détails</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={5} className="py-8 text-center text-slate-500">Chargement…</td></tr>
              ) : logs.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-slate-500">Aucune opération auditée.</td></tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50 align-top">
                    <td className="py-2.5 px-4 font-mono-tabular whitespace-nowrap text-slate-600">
                      {new Date(l.createdAt).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{l.username}</td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[#0056B3] font-semibold">{l.operationType}</td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-700">{l.entityType} #{l.entityId}</td>
                    <td className="py-2.5 px-4 text-slate-700">
                      <div>{l.details}</div>
                      {(l.previousValue || l.newValue) ? (
                        <details className="mt-1 text-[11px] text-slate-500">
                          <summary className="cursor-pointer hover:text-slate-800">Voir valeurs avant / après</summary>
                          <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono-tabular bg-slate-50 p-2 rounded border border-slate-200">
                            <div>
                              <div className="font-semibold text-slate-600">Avant :</div>
                              <pre className="whitespace-pre-wrap break-all">{JSON.stringify(l.previousValue, null, 2)}</pre>
                            </div>
                            <div>
                              <div className="font-semibold text-slate-600">Après :</div>
                              <pre className="whitespace-pre-wrap break-all">{JSON.stringify(l.newValue, null, 2)}</pre>
                            </div>
                          </div>
                        </details>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
