import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AuthUser, Brand, ProductionLine } from '../types/erp.ts';

interface TargetRow {
  id: number;
  targetDate?: string;
  targetMonth?: string;
  rawMesCode: string;
  lineCode: string;
  brandName: string;
  targetQty: number;
  actualQty: number;
  gap: number;
  rate: number;
  notes: string;
}

export const PlanProductionPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const canWrite = user.roleCode === 'ADMINISTRATEUR' || user.permissions.includes('planning.write');

  const [level, setLevel] = useState<'daily' | 'monthly'>('daily');
  const [daily, setDaily] = useState<TargetRow[]>([]);
  const [monthly, setMonthly] = useState<TargetRow[]>([]);
  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Form
  const [targetDate, setTargetDate] = useState(new Date().toISOString().slice(0, 10));
  const [targetMonth, setTargetMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rawMesCode, setRawMesCode] = useState('');
  const [lineId, setLineId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [targetQty, setTargetQty] = useState('');
  const [notes, setNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [planRes, mdRes] = await Promise.all([
        authFetch('/api/production/planning'),
        authFetch('/api/master-data'),
      ]);
      if (!planRes.ok) throw new Error('Erreur chargement planification.');
      const planJson = await planRes.json();
      setDaily(planJson.dailyTargets ?? []);
      setMonthly(planJson.monthlyTargets ?? []);
      if (mdRes.ok) {
        const mdJson = await mdRes.json();
        setLines(mdJson.productionLines ?? []);
        setBrands(mdJson.brands ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const url = level === 'daily' ? '/api/production/planning/daily' : '/api/production/planning/monthly';
      const payload =
        level === 'daily'
          ? { targetDate, rawMesCode, productionLineId: lineId ? Number(lineId) : null, brandId: brandId ? Number(brandId) : null, targetQty: Number(targetQty), notes }
          : { targetMonth, rawMesCode, productionLineId: lineId ? Number(lineId) : null, brandId: brandId ? Number(brandId) : null, targetQty: Number(targetQty), notes };

      const res = await authFetch(url, { method: 'POST', body: JSON.stringify(payload) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création objectif.');
      setNotice('Objectif enregistré.');
      setTargetQty('');
      setNotes('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur enregistrement.');
    }
  };

  const [editingTarget, setEditingTarget] = useState<TargetRow | null>(null);
  const [editQty, setEditQty] = useState(0);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTarget || !Number.isInteger(editQty) || editQty <= 0) return;

    const res = await authFetch(`/api/production/planning/${level}/${editingTarget.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ targetQty: editQty }),
    });
    if (res.ok) {
      setNotice('Objectif mis à jour.');
      setEditingTarget(null);
      await loadData();
    }
  };

  const activeRows = level === 'daily' ? daily : monthly;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setLevel('daily')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${level === 'daily' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Objectif Journalier ({daily.length})
          </button>
          <button
            type="button"
            onClick={() => setLevel('monthly')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${level === 'monthly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Objectif Mensuel ({monthly.length})
          </button>
        </div>
        <span className="text-xs text-slate-500">
          Les objectifs journaliers et mensuels sont stockés séparément et comparés à la réalisation réelle.
        </span>
      </div>

      {error && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      {canWrite && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Plus className="w-4 h-4 text-[#0056B3]" />
            <span>{level === 'daily' ? 'Définir un Objectif Journalier' : 'Définir un Objectif Mensuel'}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                {level === 'daily' ? 'Date *' : 'Mois *'}
              </label>
              {level === 'daily' ? (
                <input type="date" required value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md" />
              ) : (
                <input type="month" required value={targetMonth} onChange={(e) => setTargetMonth(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md" />
              )}
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ligne</label>
              <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white">
                <option value="">Toutes</option>
                {lines.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Modèle MES (optionnel)</label>
              <input type="text" placeholder="ex. CS12-ALX4T3-O" value={rawMesCode} onChange={(e) => setRawMesCode(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-tabular" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Marque</label>
              <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white">
                <option value="">Toutes</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Objectif (Qté) *</label>
              <input type="number" required min={1} value={targetQty} onChange={(e) => setTargetQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-tabular" />
            </div>
            <div className="flex items-end">
              <button type="submit" className="w-full px-4 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md">
                Enregistrer
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">{level === 'daily' ? 'Date' : 'Mois'}</th>
                <th className="py-2.5 px-4">Ligne</th>
                <th className="py-2.5 px-4">Modèle MES</th>
                <th className="py-2.5 px-4">Marque</th>
                <th className="py-2.5 px-4 text-right">Objectif</th>
                <th className="py-2.5 px-4 text-right">Réalisation</th>
                <th className="py-2.5 px-4 text-right">Écart</th>
                <th className="py-2.5 px-4 text-right">Taux</th>
                {canWrite && <th className="py-2.5 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={9} className="py-8 text-center text-slate-500">Chargement…</td></tr>
              ) : activeRows.length === 0 ? (
                <tr><td colSpan={9} className="py-8 text-center text-slate-500">Aucun objectif défini.</td></tr>
              ) : (
                activeRows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold">{r.targetDate ?? r.targetMonth}</td>
                    <td className="py-2.5 px-4 font-mono-tabular">{r.lineCode}</td>
                    <td className="py-2.5 px-4 font-mono-tabular">{r.rawMesCode || 'Tous modèles'}</td>
                    <td className="py-2.5 px-4">{r.brandName}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold">{r.targetQty.toLocaleString('fr-FR')}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-[#0056B3]">{r.actualQty.toLocaleString('fr-FR')}</td>
                    <td className={`py-2.5 px-4 text-right font-mono-tabular font-semibold ${r.gap >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {r.gap >= 0 ? '+' : ''}{r.gap.toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{r.rate.toFixed(1)}%</td>
                    {canWrite && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTarget(r);
                            setEditQty(r.targetQty);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:bg-slate-100"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Modifier</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editingTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-lg border border-slate-200 max-w-sm w-full p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Modifier l’objectif ({editingTarget.targetDate ?? editingTarget.targetMonth})
            </h3>
            <div className="text-xs text-slate-600">
              Ligne : <span className="font-mono-tabular font-semibold">{editingTarget.lineCode}</span> · Modèle :{' '}
              <span className="font-mono-tabular">{editingTarget.rawMesCode || 'Tous'}</span>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nouvelle Quantité Objectif</label>
              <input
                type="number"
                required
                min={1}
                value={editQty}
                onChange={(e) => setEditQty(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-tabular"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTarget(null)}
                className="px-4 py-1.5 text-xs border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs text-white bg-[#0056B3] rounded-md"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
