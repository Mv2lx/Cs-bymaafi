import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Filter,
  Plus,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatResetSummary, ResetConfirmModal } from '../components/ResetConfirmModal.tsx';
import { authFetch } from '../lib/auth.ts';
import type { AuthUser, Brand, ProductionLine } from '../types/erp.ts';

type TargetStatus = 'ABOVE' | 'EQUAL' | 'BELOW' | 'NO_TARGET';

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
  status: TargetStatus;
  notes: string;
}

interface PlanSummary {
  plannedQty: number;
  actualQty: number;
  gap: number;
  rate: number;
  status: TargetStatus;
  aboveCount: number;
  equalCount: number;
  belowCount: number;
}

interface DailyChartPoint {
  date: string;
  plannedQty: number;
  actualQty: number;
  gap: number;
  rate: number;
  status: TargetStatus;
}

const EMPTY_SUMMARY: PlanSummary = {
  plannedQty: 0,
  actualQty: 0,
  gap: 0,
  rate: 0,
  status: 'NO_TARGET',
  aboveCount: 0,
  equalCount: 0,
  belowCount: 0,
};

function StatusBadge({ status }: { status: TargetStatus }) {
  if (status === 'ABOVE') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
        <TrendingUp className="w-3 h-3" />
        <span>Dépassé</span>
      </span>
    );
  }
  if (status === 'EQUAL') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold bg-sky-50 text-sky-700 border-sky-200 whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" />
        <span>Atteint</span>
      </span>
    );
  }
  if (status === 'BELOW') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
        <TrendingDown className="w-3 h-3" />
        <span>Sous objectif</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium bg-slate-100 text-slate-500 border-slate-200 whitespace-nowrap">
      Sans objectif
    </span>
  );
}

export const PlanProductionPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const isAdmin = user.roleCode === 'ADMINISTRATEUR';
  const canWrite = isAdmin || user.permissions.includes('planning.write');

  const [level, setLevel] = useState<'daily' | 'monthly'>('daily');
  const [daily, setDaily] = useState<TargetRow[]>([]);
  const [monthly, setMonthly] = useState<TargetRow[]>([]);
  const [dailyChart, setDailyChart] = useState<DailyChartPoint[]>([]);
  const [dailySummary, setDailySummary] = useState<PlanSummary>(EMPTY_SUMMARY);
  const [monthlySummary, setMonthlySummary] = useState<PlanSummary>(EMPTY_SUMMARY);
  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterLineId, setFilterLineId] = useState('');
  const [filterBrandId, setFilterBrandId] = useState('');

  // Create form
  const [targetDate, setTargetDate] = useState(new Date().toISOString().slice(0, 10));
  const [targetMonth, setTargetMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rawMesCode, setRawMesCode] = useState('');
  const [lineId, setLineId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [targetQty, setTargetQty] = useState('');
  const [notes, setNotes] = useState('');

  // Edit modal
  const [editingTarget, setEditingTarget] = useState<TargetRow | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editQty, setEditQty] = useState(0);
  const [editNotes, setEditNotes] = useState('');

  // Delete target modal
  const [deleteTarget, setDeleteTarget] = useState<TargetRow | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  // Admin password-verified reset modal
  const [resetModalOpen, setResetModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (filterStartDate) qs.set('startDate', filterStartDate);
      if (filterEndDate) qs.set('endDate', filterEndDate);
      if (filterMonth) qs.set('month', filterMonth);
      if (filterLineId) qs.set('lineId', filterLineId);
      if (filterBrandId) qs.set('brandId', filterBrandId);

      const [planRes, mdRes] = await Promise.all([
        authFetch(`/api/production/planning?${qs.toString()}`),
        authFetch('/api/master-data'),
      ]);
      if (!planRes.ok) throw new Error('Erreur chargement planification.');
      const planJson = await planRes.json();
      setDaily(planJson.dailyTargets ?? []);
      setMonthly(planJson.monthlyTargets ?? []);
      setDailyChart(planJson.dailyChart ?? []);
      setDailySummary(planJson.dailySummary ?? EMPTY_SUMMARY);
      setMonthlySummary(planJson.monthlySummary ?? EMPTY_SUMMARY);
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
  }, [filterStartDate, filterEndDate, filterMonth, filterLineId, filterBrandId]);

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
          ? {
              targetDate,
              rawMesCode,
              productionLineId: lineId ? Number(lineId) : null,
              brandId: brandId ? Number(brandId) : null,
              targetQty: Number(targetQty),
              notes,
            }
          : {
              targetMonth,
              rawMesCode,
              productionLineId: lineId ? Number(lineId) : null,
              brandId: brandId ? Number(brandId) : null,
              targetQty: Number(targetQty),
              notes,
            };

      const res = await authFetch(url, { method: 'POST', body: JSON.stringify(payload) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création objectif.');
      setNotice('Objectif de production enregistré et comparé automatiquement à la réalisation réelle.');
      setTargetQty('');
      setNotes('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur enregistrement.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTarget || !Number.isInteger(editQty) || editQty <= 0) return;
    setError('');
    setNotice('');
    try {
      const payload: Record<string, unknown> = { targetQty: editQty, notes: editNotes };
      if (level === 'daily' && editDate) {
        payload.targetDate = editDate;
      }
      const res = await authFetch(`/api/production/planning/${level}/${editingTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec modification objectif.');
      setNotice('Objectif mis à jour.');
      setEditingTarget(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur modification.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyDelete(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/production/planning/${level}/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Échec suppression objectif.');
      setNotice(`Objectif ${deleteTarget.targetDate ?? deleteTarget.targetMonth} supprimé.`);
      setDeleteTarget(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur suppression.');
    } finally {
      setBusyDelete(false);
    }
  };

  const activeRows = level === 'daily' ? daily : monthly;
  const activeSummary = level === 'daily' ? dailySummary : monthlySummary;

  const monthlyChartData = useMemo(() => {
    const map = new Map<string, { label: string; plannedQty: number; actualQty: number }>();
    for (const r of monthly) {
      const key = r.targetMonth ?? '';
      const cur = map.get(key) ?? { label: key, plannedQty: 0, actualQty: 0 };
      cur.plannedQty += r.targetQty;
      cur.actualQty += r.actualQty;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [monthly]);

  const chartData =
    level === 'daily'
      ? dailyChart.map((d) => ({
          label: d.date,
          plannedQty: d.plannedQty,
          actualQty: d.actualQty,
        }))
      : monthlyChartData;

  const progressWidth = Math.min(100, Math.max(0, activeSummary.rate));
  const progressBarColor =
    activeSummary.status === 'ABOVE'
      ? 'bg-emerald-600'
      : activeSummary.status === 'EQUAL'
        ? 'bg-[#0056B3]'
        : 'bg-amber-500';

  const fmtNum = (n: number) => n.toLocaleString('fr-FR');

  return (
    <div className="space-y-5">
      {/* Header toggle & Admin Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setLevel('daily')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${level === 'daily' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Planning Journalier ({daily.length})
          </button>
          <button
            type="button"
            onClick={() => setLevel('monthly')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${level === 'monthly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Planning Mensuel ({monthly.length})
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500 hidden md:inline">
            Comparaison automatique avec la production réelle enregistrée.
          </span>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setError('');
                setNotice('');
                setResetModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Remise à zéro Planning</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <section className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Filter className="w-3.5 h-3.5 text-[#0056B3]" />
            <span>Filtrer la période et le périmètre</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFilterStartDate('');
              setFilterEndDate('');
              setFilterMonth('');
              setFilterLineId('');
              setFilterBrandId('');
            }}
            className="text-[11px] font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded px-2.5 py-1"
          >
            Réinitialiser filtres
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Du</label>
            <input type="date" value={filterStartDate} onChange={(e) => setFilterStartDate(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Au</label>
            <input type="date" value={filterEndDate} onChange={(e) => setFilterEndDate(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Mois</label>
            <input type="month" value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md" />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Ligne</label>
            <select value={filterLineId} onChange={(e) => setFilterLineId(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white">
              <option value="">Toutes lignes</option>
              {lines.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Marque</label>
            <select value={filterBrandId} onChange={(e) => setFilterBrandId(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md bg-white">
              <option value="">Toutes marques</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        </div>
      </section>

      {error && <div role="alert" className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      {/* Planning vs Actual Dashboard KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Production Planifiée</div>
          <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#0B1E3D]">
            {fmtNum(activeSummary.plannedQty)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Objectif cible cumulé</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Production Réalisée</div>
          <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#0056B3]">
            {fmtNum(activeSummary.actualQty)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Données réelles synchronisées</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Écart de Production</div>
          <div
            className={`mt-1.5 text-2xl font-bold font-mono-tabular ${
              activeSummary.gap > 0
                ? 'text-emerald-700'
                : activeSummary.gap === 0 && activeSummary.plannedQty > 0
                  ? 'text-sky-700'
                  : activeSummary.gap < 0
                    ? 'text-amber-700'
                    : 'text-slate-400'
            }`}
          >
            {activeSummary.gap > 0 ? '+' : ''}
            {fmtNum(activeSummary.gap)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Réalisé − Planifié</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Taux de Réalisation</div>
            <StatusBadge status={activeSummary.status} />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-slate-900">
            {activeSummary.rate.toFixed(1)}%
          </div>
          <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div className={`h-full transition-all ${progressBarColor}`} style={{ width: `${progressWidth}%` }} />
          </div>
        </div>
      </section>

      {/* Status breakdown strip */}
      <div className="flex flex-wrap items-center gap-4 text-xs bg-white border border-slate-200 rounded-lg px-4 py-2.5">
        <span className="font-semibold text-slate-700">Synthèse des objectifs :</span>
        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
          <TrendingUp className="w-3.5 h-3.5" />
          <span className="font-mono-tabular font-bold">{activeSummary.aboveCount}</span> dépassé(s)
        </span>
        <span className="inline-flex items-center gap-1.5 text-sky-700 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span className="font-mono-tabular font-bold">{activeSummary.equalCount}</span> atteint(s)
        </span>
        <span className="inline-flex items-center gap-1.5 text-amber-800 font-medium">
          <TrendingDown className="w-3.5 h-3.5" />
          <span className="font-mono-tabular font-bold">{activeSummary.belowCount}</span> sous objectif
        </span>
      </div>

      {/* Create Target Form */}
      {canWrite && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Plus className="w-4 h-4 text-[#0056B3]" />
            <span>{level === 'daily' ? 'Saisir un Objectif Journalier' : 'Saisir un Objectif Mensuel'}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3 text-xs">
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
              <label className="block font-medium text-slate-700 mb-1">Modèle MES</label>
              <input type="text" placeholder="Optionnel" value={rawMesCode} onChange={(e) => setRawMesCode(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-tabular" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Marque</label>
              <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md bg-white">
                <option value="">Toutes</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Quantité Planifiée *</label>
              <input type="number" required min={1} value={targetQty} onChange={(e) => setTargetQty(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md font-mono-tabular" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Notes</label>
              <input type="text" placeholder="Commentaire…" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-2.5 py-2 border border-slate-200 rounded-md" />
            </div>
            <div className="flex items-end">
              <button type="submit" className="w-full px-4 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md">
                Enregistrer
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Planning vs Actual Comparison Chart */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Comparaison Planifié vs Réalisé ({level === 'daily' ? 'Par Jour' : 'Par Mois'})
          </h3>
          <span className="text-[11px] text-slate-500">
            Mise à jour automatique dès qu’une production ou un objectif change
          </span>
        </div>
        {chartData.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-500">
            Ajoutez un objectif ou importez une production pour visualiser la courbe comparative.
          </div>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="plannedQty" name="Planifié (Objectif)" fill="#94A3B8" radius={[3, 3, 0, 0]} />
                <Bar dataKey="actualQty" name="Réalisé (Réel)" fill="#0056B3" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Targets Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">{level === 'daily' ? 'Date' : 'Mois'}</th>
                <th className="py-2.5 px-4">Ligne</th>
                <th className="py-2.5 px-4">Modèle MES</th>
                <th className="py-2.5 px-4">Marque</th>
                <th className="py-2.5 px-4 text-right">Planifié</th>
                <th className="py-2.5 px-4 text-right">Réalisé</th>
                <th className="py-2.5 px-4 text-right">Écart</th>
                <th className="py-2.5 px-4 text-right">Taux</th>
                <th className="py-2.5 px-4">Statut</th>
                {canWrite && <th className="py-2.5 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={10} className="py-8 text-center text-slate-500">Chargement…</td></tr>
              ) : activeRows.length === 0 ? (
                <tr><td colSpan={10} className="py-8 text-center text-slate-500">Aucun objectif défini pour ces critères.</td></tr>
              ) : (
                activeRows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold whitespace-nowrap">{r.targetDate ?? r.targetMonth}</td>
                    <td className="py-2.5 px-4 font-mono-tabular">{r.lineCode}</td>
                    <td className="py-2.5 px-4 font-mono-tabular">
                      <div>{r.rawMesCode || 'Tous modèles'}</div>
                      {r.notes && <div className="text-[10px] font-sans text-slate-400 truncate max-w-[180px]">{r.notes}</div>}
                    </td>
                    <td className="py-2.5 px-4">{r.brandName}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold">{fmtNum(r.targetQty)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-[#0056B3]">{fmtNum(r.actualQty)}</td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono-tabular font-semibold ${
                        r.gap > 0 ? 'text-emerald-700' : r.gap === 0 ? 'text-sky-700' : 'text-amber-700'
                      }`}
                    >
                      {r.gap > 0 ? '+' : ''}
                      {fmtNum(r.gap)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{r.rate.toFixed(1)}%</td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={r.status} />
                    </td>
                    {canWrite && (
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTarget(r);
                              setEditDate(r.targetDate ?? '');
                              setEditQty(r.targetQty);
                              setEditNotes(r.notes ?? '');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:bg-slate-100"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Modifier</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 text-red-700 rounded hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Supprimer</span>
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Modal */}
      {editingTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEdit} className="bg-white rounded-lg border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Modifier l’objectif ({editingTarget.targetDate ?? editingTarget.targetMonth})
              </h3>
              <button type="button" onClick={() => setEditingTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-slate-600">
              Ligne : <span className="font-mono-tabular font-semibold">{editingTarget.lineCode}</span> · Modèle :{' '}
              <span className="font-mono-tabular">{editingTarget.rawMesCode || 'Tous'}</span>
            </div>
            {level === 'daily' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Date de planification</label>
                <input
                  type="date"
                  required
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-md"
                />
              </div>
            )}
            <div>
              <label className="block font-medium text-slate-700 mb-1">Quantité Planifiée</label>
              <input
                type="number"
                required
                min={1}
                value={editQty}
                onChange={(e) => setEditQty(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-tabular"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTarget(null)}
                className="px-4 py-1.5 border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-white bg-[#0056B3] rounded-md font-medium"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Target Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-sm w-full p-6 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Supprimer l’objectif ?</h3>
            <p className="text-slate-600 leading-relaxed">
              Voulez-vous supprimer l’objectif du{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {deleteTarget.targetDate ?? deleteTarget.targetMonth}
              </span>{' '}
              ({fmtNum(deleteTarget.targetQty)} unités) ? La production réelle ne sera pas affectée.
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

      {/* Password-Verified Planning Reset Modal (Admin) */}
      {resetModalOpen && (
        <ResetConfirmModal
          scope="planning"
          onClose={() => setResetModalOpen(false)}
          onSuccess={async (deleted) => {
            setResetModalOpen(false);
            setNotice(`Remise à zéro Planning effectuée : ${formatResetSummary(deleted)}.`);
            await loadData();
          }}
        />
      )}
    </div>
  );
};
