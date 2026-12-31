import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Eye, Plus, Search, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/auth.ts';
import type { AuthUser, Brand, ProductionLine } from '../types/erp.ts';

interface ProductionRecordRow {
  id: number;
  workDate: string;
  rawMesCode: string;
  brandName: string;
  productionLineId: number;
  lineCode: string;
  rawLineSub: string;
  kitName: string | null;
  planQty: number;
  realQty: number;
  repairQty: number;
  ecart: number;
  tauxRealisation: number | null;
  source: string;
  importRef: string | null;
}

interface MonthlyRollupRow {
  month: string;
  planQty: number;
  realQty: number;
  repairQty: number;
  ecart: number;
  tauxRealisation: number;
}

interface ModelDrilldown {
  rawMesCode: string;
  totalProduction: number;
  totalPlan: number;
  totalRepair: number;
  ecart: number;
  tauxRealisation: number;
  dailyHistory: Array<{ workDate: string; lineCode: string; planQty: number; realQty: number; repairQty: number }>;
  monthlyHistory: Array<{ month: string; planQty: number; realQty: number; repairQty: number }>;
  byLine: Array<{ lineCode: string; planQty: number; realQty: number; repairQty: number }>;
  associatedKit: { kitName: string; variant: string; totalArrivage: number; totalProduction: number; restKit: number } | null;
}

export const ReaParJourPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const isAdmin = user.roleCode === 'ADMINISTRATEUR';
  const canWrite = isAdmin || user.permissions.includes('production.write');

  const [tab, setTab] = useState<'daily' | 'monthly'>('daily');
  const [rows, setRows] = useState<ProductionRecordRow[]>([]);
  const [monthly, setMonthly] = useState<MonthlyRollupRow[]>([]);
  const [totals, setTotals] = useState({ planQty: 0, realQty: 0, repairQty: 0, ecart: 0, tauxRealisation: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);

  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [lineId, setLineId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Manual add modal
  const [showAdd, setShowAdd] = useState(false);
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newModel, setNewModel] = useState('');
  const [newLineId, setNewLineId] = useState('');
  const [newPlan, setNewPlan] = useState('0');
  const [newReal, setNewReal] = useState('0');
  const [newRepair, setNewRepair] = useState('0');

  // Edit modal
  const [editing, setEditing] = useState<ProductionRecordRow | null>(null);
  const [editPlan, setEditPlan] = useState(0);
  const [editReal, setEditReal] = useState(0);
  const [editRepair, setEditRepair] = useState(0);

  // Drill-down modal
  const [drilldown, setDrilldown] = useState<ModelDrilldown | null>(null);

  // Admin delete modal
  const [deleteTarget, setDeleteTarget] = useState<ProductionRecordRow | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '30' });
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      if (lineId) qs.set('lineId', lineId);
      if (brandId) qs.set('brandId', brandId);
      if (search) qs.set('search', search);

      const [prodRes, mdRes] = await Promise.all([
        authFetch(`/api/production/records?${qs.toString()}`),
        authFetch('/api/master-data'),
      ]);
      if (!prodRes.ok) throw new Error('Erreur lors du chargement de la production.');
      const prodJson = await prodRes.json();
      setRows(prodJson.items ?? []);
      setMonthly(prodJson.monthlyRollup ?? []);
      setTotals(prodJson.totals ?? { planQty: 0, realQty: 0, repairQty: 0, ecart: 0, tauxRealisation: 0 });
      setTotal(prodJson.total ?? 0);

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
  }, [page, startDate, endDate, month, year, lineId, brandId, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openModelDrilldown = async (code: string) => {
    try {
      const res = await authFetch(`/api/production/model-drilldown?code=${encodeURIComponent(code)}`);
      if (res.ok) {
        const json: ModelDrilldown = await res.json();
        setDrilldown(json);
      }
    } catch {
      // ignore
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/production/records', {
        method: 'POST',
        body: JSON.stringify({
          workDate: newDate,
          rawMesCode: newModel,
          productionLineId: Number(newLineId),
          planQty: Number(newPlan),
          realQty: Number(newReal),
          repairQty: Number(newRepair),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec saisie manuelle.');
      setNotice(`Production ${newModel} enregistrée.`);
      setShowAdd(false);
      setNewModel('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur saisie.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/production/records/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          planQty: editPlan,
          realQty: editReal,
          repairQty: editRepair,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec mise à jour.');
      setNotice(`Enregistrement #${editing.id} corrigé (delta Kit ajusté sans double consommation).`);
      setEditing(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur correction.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyDelete(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/production/records/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Échec suppression de l’enregistrement.');
      setNotice(
        `Enregistrement ${deleteTarget.rawMesCode} (${deleteTarget.workDate}) supprimé et stock Kit réajusté.`,
      );
      setDeleteTarget(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur suppression.');
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Plan</div>
          <div className="text-xl font-bold font-mono-tabular mt-1">{totals.planQty.toLocaleString('fr-FR')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Réalisé</div>
          <div className="text-xl font-bold font-mono-tabular text-[#0056B3] mt-1">{totals.realQty.toLocaleString('fr-FR')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Écart</div>
          <div className={`text-xl font-bold font-mono-tabular mt-1 ${totals.ecart >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
            {totals.ecart >= 0 ? '+' : ''}{totals.ecart.toLocaleString('fr-FR')}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Taux Réalisation</div>
          <div className="text-xl font-bold font-mono-tabular mt-1">{totals.tauxRealisation.toFixed(1)}%</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Repair QTY (Séparé)</div>
          <div className="text-xl font-bold font-mono-tabular text-amber-700 mt-1">{totals.repairQty.toLocaleString('fr-FR')}</div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('daily')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'daily' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Production Journalière ({total})
          </button>
          <button
            type="button"
            onClick={() => setTab('monthly')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'monthly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Cumul Mensuel Calculé ({monthly.length})
          </button>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Saisie Manuelle Autorisée</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <div className="relative col-span-2 lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Code MES, Kit, ligne…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
          />
        </div>
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md" />
        <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md" />
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md" />
        <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white">
          <option value="">Toutes lignes</option>
          {lines.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
        </select>
        <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white">
          <option value="">Toutes marques</option>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </div>

      {error && <div className="p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded-md border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">{notice}</div>}

      {tab === 'daily' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Code MES (Brut)</th>
                  <th className="py-2.5 px-4">Marque</th>
                  <th className="py-2.5 px-4">Ligne</th>
                  <th className="py-2.5 px-4">Kit Associé</th>
                  <th className="py-2.5 px-4 text-right">Plan Qty</th>
                  <th className="py-2.5 px-4 text-right">Real QTY</th>
                  <th className="py-2.5 px-4 text-right">Écart</th>
                  <th className="py-2.5 px-4 text-right">Taux</th>
                  <th className="py-2.5 px-4 text-right">Repair QTY</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={12} className="py-8 text-center text-slate-500">Chargement…</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={12} className="py-8 text-center text-slate-500">Aucun enregistrement de production.</td></tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular whitespace-nowrap">{r.workDate}</td>
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          onClick={() => void openModelDrilldown(r.rawMesCode)}
                          className="font-mono-tabular font-semibold text-[#0056B3] hover:underline inline-flex items-center gap-1"
                        >
                          <span>{r.rawMesCode}</span>
                          <Eye className="w-3 h-3" />
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{r.brandName || 'CONDOR'}</td>
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold">{r.lineCode}</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-600">
                        {r.kitName ?? <span className="text-amber-700">Non mappé</span>}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular">{r.planQty.toLocaleString('fr-FR')}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-slate-900">{r.realQty.toLocaleString('fr-FR')}</td>
                      <td className={`py-2.5 px-4 text-right font-mono-tabular ${r.ecart >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {r.ecart >= 0 ? '+' : ''}{r.ecart.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular">
                        {r.tauxRealisation !== null ? `${r.tauxRealisation.toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-amber-700">{r.repairQty}</td>
                      <td className="py-2.5 px-4 text-slate-500">{r.importRef ?? 'MANUEL'}</td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(r);
                                setEditPlan(r.planQty);
                                setEditReal(r.realQty);
                                setEditRepair(r.repairQty);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:bg-slate-100"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Éditer</span>
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(r)}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 text-red-700 rounded hover:bg-red-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Supprimer</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {total > 30 && (
            <div className="p-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>Page {page} sur {Math.ceil(total / 30)}</span>
              <div className="flex gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 border border-slate-200 rounded disabled:opacity-40">Précédent</button>
                <button type="button" disabled={page * 30 >= total} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 border border-slate-200 rounded disabled:opacity-40">Suivant</button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Mois</th>
                  <th className="py-2.5 px-4 text-right">Plan Cumulé</th>
                  <th className="py-2.5 px-4 text-right">Réalisation Mensuelle</th>
                  <th className="py-2.5 px-4 text-right">Écart</th>
                  <th className="py-2.5 px-4 text-right">Taux Réalisation</th>
                  <th className="py-2.5 px-4 text-right">Repair QTY</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthly.map((m) => (
                  <tr key={m.month} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold">{m.month}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{m.planQty.toLocaleString('fr-FR')}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-[#0056B3]">{m.realQty.toLocaleString('fr-FR')}</td>
                    <td className={`py-2.5 px-4 text-right font-mono-tabular ${m.ecart >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {m.ecart >= 0 ? '+' : ''}{m.ecart.toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{m.tauxRealisation.toFixed(1)}%</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-amber-700">{m.repairQty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MANUAL ENTRY MODAL */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleManualCreate} className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Saisie Manuelle de Production</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Date de production *</label>
                <input type="date" required value={newDate} onChange={(e) => setNewDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Code Modèle MES (Exact) *</label>
                <input type="text" required placeholder="ex. CS12-ALX4T3-O" value={newModel} onChange={(e) => setNewModel(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Ligne de Production *</label>
                <select required value={newLineId} onChange={(e) => setNewLineId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
                  <option value="">Sélectionner…</option>
                  {lines.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Plan Qty</label>
                  <input type="number" min={0} value={newPlan} onChange={(e) => setNewPlan(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Real QTY *</label>
                  <input type="number" min={0} required value={newReal} onChange={(e) => setNewReal(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Repair QTY</label>
                  <input type="number" min={0} value={newRepair} onChange={(e) => setNewRepair(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 text-xs border border-slate-200 rounded-md">Annuler</button>
              <button type="submit" className="px-4 py-2 text-xs text-white bg-[#0056B3] rounded-md">Enregistrer</button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT MODAL */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Modifier {editing.rawMesCode} ({editing.workDate})</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-500">
              Seul l’écart net entre l’ancienne et la nouvelle Real QTY est ajusté dans le grand livre Kit.
            </p>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Plan Qty</label>
                <input type="number" min={0} value={editPlan} onChange={(e) => setEditPlan(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Real QTY</label>
                <input type="number" min={0} value={editReal} onChange={(e) => setEditReal(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Repair QTY</label>
                <input type="number" min={0} value={editRepair} onChange={(e) => setEditRepair(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-xs border border-slate-200 rounded-md">Annuler</button>
              <button type="submit" className="px-4 py-2 text-xs text-white bg-[#0056B3] rounded-md">Valider la correction</button>
            </div>
          </form>
        </div>
      )}

      {/* MODEL DRILL-DOWN MODAL */}
      {drilldown && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-3xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold font-mono-tabular text-[#0B1E3D]">
                  Fiche Analytique Modèle — {drilldown.rawMesCode}
                </h3>
                <p className="text-xs text-slate-500">
                  Historique journalier, cumul mensuel, lignes et solde Kit associé
                </p>
              </div>
              <button type="button" onClick={() => setDrilldown(null)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded border border-slate-200">
                <div className="text-slate-500">Production Totale</div>
                <div className="text-lg font-bold font-mono-tabular text-[#0056B3]">{drilldown.totalProduction.toLocaleString('fr-FR')}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded border border-slate-200">
                <div className="text-slate-500">Plan Total</div>
                <div className="text-lg font-bold font-mono-tabular">{drilldown.totalPlan.toLocaleString('fr-FR')}</div>
              </div>
              <div className="p-3 bg-slate-50 rounded border border-slate-200">
                <div className="text-slate-500">Réal / Plan</div>
                <div className="text-lg font-bold font-mono-tabular">{drilldown.tauxRealisation}% ({drilldown.ecart >= 0 ? '+' : ''}{drilldown.ecart})</div>
              </div>
              <div className="p-3 bg-slate-50 rounded border border-slate-200">
                <div className="text-slate-500">Kit & Solde Restant</div>
                <div className="text-sm font-bold font-mono-tabular">
                  {drilldown.associatedKit
                    ? `${drilldown.associatedKit.kitName} (${drilldown.associatedKit.restKit.toLocaleString('fr-FR')})`
                    : 'Non mappé'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <h4 className="font-semibold text-slate-800 mb-2">Par Ligne de Production</h4>
                <table className="w-full border border-slate-200 text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr><th className="p-2">Ligne</th><th className="p-2 text-right">Plan</th><th className="p-2 text-right">Réel</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drilldown.byLine.map((l) => (
                      <tr key={l.lineCode}><td className="p-2 font-mono-tabular font-semibold">{l.lineCode}</td><td className="p-2 text-right font-mono-tabular">{l.planQty}</td><td className="p-2 text-right font-mono-tabular">{l.realQty}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <h4 className="font-semibold text-slate-800 mb-2">Par Mois</h4>
                <table className="w-full border border-slate-200 text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr><th className="p-2">Mois</th><th className="p-2 text-right">Plan</th><th className="p-2 text-right">Réel</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drilldown.monthlyHistory.map((m) => (
                      <tr key={m.month}><td className="p-2 font-mono-tabular font-semibold">{m.month}</td><td className="p-2 text-right font-mono-tabular">{m.planQty}</td><td className="p-2 text-right font-mono-tabular">{m.realQty}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-800 mb-2">Historique Journalier</h4>
              <table className="w-full border border-slate-200 text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr><th className="p-2">Date</th><th className="p-2">Ligne</th><th className="p-2 text-right">Plan</th><th className="p-2 text-right">Réel</th><th className="p-2 text-right">Repair</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drilldown.dailyHistory.slice(0, 20).map((d, i) => (
                    <tr key={i}><td className="p-2 font-mono-tabular">{d.workDate}</td><td className="p-2 font-mono-tabular">{d.lineCode}</td><td className="p-2 text-right font-mono-tabular">{d.planQty}</td><td className="p-2 text-right font-mono-tabular font-semibold">{d.realQty}</td><td className="p-2 text-right font-mono-tabular">{d.repairQty}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN DELETE PRODUCTION RECORD MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">
              Confirmer la suppression de production
            </h3>
            <p className="text-slate-600 leading-relaxed">
              Supprimer <span className="font-mono-tabular font-semibold text-slate-900">{deleteTarget.rawMesCode}</span> du{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">{deleteTarget.workDate}</span> ({deleteTarget.realQty.toLocaleString('fr-FR')} unités) ?
              Le stock Kit associé sera automatiquement restauré par écriture compensatoire dans le grand livre.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-1.5 border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyDelete}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-1.5 text-white bg-red-600 hover:bg-red-700 rounded-md font-medium disabled:opacity-50"
              >
                {busyDelete ? 'Suppression…' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
