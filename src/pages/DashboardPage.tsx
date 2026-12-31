import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Filter,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { authFetch } from '../lib/auth.ts';
import type { ModuleId } from '../types/erp.ts';

interface DashboardData {
  kpis: {
    productionTotale: number;
    productionToday: number;
    productionMonth: number;
    totalArrivage: number;
    restKitTotal: number;
    planTotal: number;
    ecartPlanReal: number;
    tauxRealisation: number;
    totalRepairQty: number;
  };
  planningDashboard?: {
    source: 'daily_targets' | 'mes_plan';
    targetCount: number;
    plannedQty: number;
    actualQty: number;
    gap: number;
    achievementRate: number;
    status: 'ABOVE' | 'EQUAL' | 'BELOW' | 'NO_TARGET';
    targetsAbove: number;
    targetsEqual: number;
    targetsBelow: number;
    dailyComparison: Array<{
      date: string;
      plannedQty: number;
      actualQty: number;
      gap: number;
      rate: number;
      status: 'ABOVE' | 'EQUAL' | 'BELOW' | 'NO_TARGET';
    }>;
  };
  charts: {
    dailyEvolution: Array<{ date: string; realQty: number; planQty: number; repairQty: number }>;
    monthlyEvolution: Array<{ month: string; realQty: number; planQty: number; repairQty: number }>;
    byLine: Array<{ lineCode: string; realQty: number; planQty: number; repairQty: number; ecart: number; rate: number }>;
    byModel: Array<{ model: string; realQty: number; planQty: number }>;
    byBrand: Array<{ brand: string; realQty: number; planQty: number }>;
    kitInventoryStatus: Array<{
      kitName: string;
      variant: string;
      totalArrivage: number;
      totalProduction: number;
      restKit: number;
      minStockThreshold: number;
      stockState: string;
    }>;
  };
  alerts: Array<{
    id: string;
    severity: 'CRITICAL' | 'WARNING' | 'INFO';
    category: string;
    title: string;
    description: string;
    module: string;
  }>;
  recentTransactions: Array<{
    id: number;
    transactionDate: string;
    kitName: string;
    transactionType: string;
    qtyIn: number;
    qtyOut: number;
    runningBalance: number;
    referenceCode: string;
  }>;
  filterOptions: {
    brands: Array<{ id: number; name: string }>;
    lines: Array<{ id: number; code: string; name: string }>;
    kits: Array<{ id: number; kitName: string; variant: string }>;
    models: string[];
  };
}

const BRAND_COLORS = ['#0056B3', '#0B1E3D', '#0284C7', '#0D9488', '#475569'];

export const DashboardPage: React.FC<{
  onNavigate: (module: ModuleId) => void;
}> = ({ onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [brandId, setBrandId] = useState('');
  const [lineId, setLineId] = useState('');
  const [kitId, setKitId] = useState('');
  const [modelCode, setModelCode] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      if (brandId) qs.set('brandId', brandId);
      if (lineId) qs.set('lineId', lineId);
      if (kitId) qs.set('kitId', kitId);
      if (modelCode) qs.set('modelCode', modelCode);

      const res = await authFetch(`/api/dashboard?${qs.toString()}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Impossible de charger le tableau de bord.');
      }
      const json: DashboardData = await res.json();
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, month, year, brandId, lineId, kitId, modelCode]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const resetFilters = () => {
    setStartDate('');
    setEndDate('');
    setMonth('');
    setYear('');
    setBrandId('');
    setLineId('');
    setKitId('');
    setModelCode('');
  };

  const fmtNum = (n: number) => n.toLocaleString('fr-FR');

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Filter className="w-4 h-4 text-[#0056B3]" />
            <span>Filtres analytiques</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              Réinitialiser
            </button>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B1E3D] hover:bg-[#162f59] rounded-md transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualiser</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Du</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Au</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Mois</label>
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Année</label>
            <input
              type="number"
              placeholder="2026"
              min="2020"
              max="2040"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Marque</label>
            <select
              value={brandId}
              onChange={(e) => setBrandId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="">Toutes</option>
              {data?.filterOptions.brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Ligne</label>
            <select
              value={lineId}
              onChange={(e) => setLineId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="">Toutes</option>
              {data?.filterOptions.lines.map((l) => (
                <option key={l.id} value={l.id}>{l.code}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Modèle MES</label>
            <select
              value={modelCode}
              onChange={(e) => setModelCode(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="">Tous</option>
              {data?.filterOptions.models.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Kit CLIM</label>
            <select
              value={kitId}
              onChange={(e) => setKitId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="">Tous</option>
              {data?.filterOptions.kits.map((k) => (
                <option key={k.id} value={k.id}>{k.kitName}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* 9 KPI Indicators */}
          <section className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Production Totale</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#0B1E3D]">
                {fmtNum(data.kpis.productionTotale)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Unités réelles produites</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Production Aujourd’hui</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#0056B3]">
                {fmtNum(data.kpis.productionToday)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Journée en cours</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Production du Mois</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-slate-900">
                {fmtNum(data.kpis.productionMonth)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Cumul mensuel calculé</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Total Arrivage</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-slate-900">
                {fmtNum(data.kpis.totalArrivage)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Kits reçus cumulés</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Rest Kit CLIM</div>
              <div
                className={`mt-1.5 text-2xl font-bold font-mono-tabular ${
                  data.kpis.restKitTotal < 0 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {fmtNum(data.kpis.restKitTotal)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Arrivages − Production</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Plan de Production</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-slate-900">
                {fmtNum(data.kpis.planTotal)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Objectif cumulé MES</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Écart Plan / Réalisation</div>
              <div
                className={`mt-1.5 text-2xl font-bold font-mono-tabular ${
                  data.kpis.ecartPlanReal >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {data.kpis.ecartPlanReal >= 0 ? '+' : ''}
                {fmtNum(data.kpis.ecartPlanReal)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Réalisation − Plan</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Taux de Réalisation</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#0056B3]">
                {data.kpis.tauxRealisation.toFixed(1)}%
              </div>
              <div className="mt-1 text-xs text-slate-500">Réal / Plan × 100</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Total Repair QTY</div>
              <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-amber-700">
                {fmtNum(data.kpis.totalRepairQty)}
              </div>
              <div className="mt-1 text-xs text-slate-500">Indicateur qualité isolé</div>
            </div>
          </section>

          {/* Planning vs Actual Production Dashboard */}
          {data.planningDashboard && (
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CalendarCheck2 className="w-4 h-4 text-[#0056B3]" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Tableau de Bord Planning vs Réalisation Journalière
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {data.planningDashboard.source === 'daily_targets'
                        ? `Comparaison automatique avec ${data.planningDashboard.targetCount} objectif(s) journalier(s) saisi(s).`
                        : 'Basé sur le Plan Qty MES (aucun objectif journalier personnalisé saisi pour ce filtre).'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {data.planningDashboard.status === 'ABOVE' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold bg-emerald-50 text-emerald-700 border-emerald-200">
                      <TrendingUp className="w-3.5 h-3.5" />
                      Objectif dépassé
                    </span>
                  )}
                  {data.planningDashboard.status === 'EQUAL' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold bg-sky-50 text-sky-700 border-sky-200">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Objectif atteint
                    </span>
                  )}
                  {data.planningDashboard.status === 'BELOW' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold bg-amber-50 text-amber-800 border-amber-200">
                      <TrendingDown className="w-3.5 h-3.5" />
                      Sous objectif
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('planning')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#0056B3] hover:bg-sky-50 rounded border border-slate-200 bg-white whitespace-nowrap"
                  >
                    <span>Gérer le Planning</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-5 grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60">
                    <div className="text-[11px] font-medium text-slate-500">Production Planifiée</div>
                    <div className="mt-1 text-xl font-bold font-mono-tabular text-[#0B1E3D]">
                      {fmtNum(data.planningDashboard.plannedQty)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60">
                    <div className="text-[11px] font-medium text-slate-500">Production Réalisée</div>
                    <div className="mt-1 text-xl font-bold font-mono-tabular text-[#0056B3]">
                      {fmtNum(data.planningDashboard.actualQty)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60">
                    <div className="text-[11px] font-medium text-slate-500">Écart de Production</div>
                    <div
                      className={`mt-1 text-xl font-bold font-mono-tabular ${
                        data.planningDashboard.gap > 0
                          ? 'text-emerald-700'
                          : data.planningDashboard.gap === 0 && data.planningDashboard.plannedQty > 0
                            ? 'text-sky-700'
                            : data.planningDashboard.gap < 0
                              ? 'text-amber-700'
                              : 'text-slate-400'
                      }`}
                    >
                      {data.planningDashboard.gap > 0 ? '+' : ''}
                      {fmtNum(data.planningDashboard.gap)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-md border border-slate-200 bg-slate-50/60">
                    <div className="text-[11px] font-medium text-slate-500">Taux de Réalisation</div>
                    <div className="mt-1 text-xl font-bold font-mono-tabular text-slate-900">
                      {data.planningDashboard.achievementRate.toFixed(1)}%
                    </div>
                    <div className="mt-1.5 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${
                          data.planningDashboard.status === 'ABOVE'
                            ? 'bg-emerald-600'
                            : data.planningDashboard.status === 'EQUAL'
                              ? 'bg-[#0056B3]'
                              : 'bg-amber-500'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, data.planningDashboard.achievementRate))}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 min-h-[180px]">
                  {data.planningDashboard.dailyComparison.length === 0 ? (
                    <div className="h-full rounded-md border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-500 p-6 text-center">
                      Aucun objectif journalier ni production sur la période sélectionnée.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height={190}>
                      <BarChart data={data.planningDashboard.dailyComparison.slice(-14)}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="plannedQty" name="Planifié" fill="#94A3B8" radius={[2, 2, 0, 0]} />
                        <Bar dataKey="actualQty" name="Réalisé" fill="#0056B3" radius={[2, 2, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Operational Alerts Center */}
          <section className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Centre d’Alertes Opérationnelles ({data.alerts.length})
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Contrôles temps réel sur stocks Kits, mappings MES et objectifs
              </span>
            </div>

            {data.alerts.length === 0 ? (
              <div className="text-sm text-slate-600 py-3">
                Aucune anomalie détectée sur la base actuelle. Tous les soldes Kits et mappings sont nominaux.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.alerts.map((al) => {
                  const badgeStyle =
                    al.severity === 'CRITICAL'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : al.severity === 'WARNING'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-sky-50 text-sky-800 border-sky-200';
                  return (
                    <div
                      key={al.id}
                      className="flex items-start justify-between gap-3 p-3 rounded-md border border-slate-200 bg-slate-50/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs mb-1">
                          <span className={`px-2 py-0.5 rounded border font-semibold ${badgeStyle}`}>
                            {al.severity === 'CRITICAL' ? 'Critique' : al.severity === 'WARNING' ? 'Attention' : 'Info'}
                          </span>
                          <span className="text-slate-500 font-medium">{al.category}</span>
                        </div>
                        <div className="text-sm font-semibold text-slate-900">{al.title}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{al.description}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate(al.module as ModuleId)}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0056B3] hover:bg-sky-50 rounded border border-slate-200 bg-white whitespace-nowrap"
                      >
                        <span>Ouvrir</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Charts Grid */}
          {data.charts.dailyEvolution.length === 0 && data.charts.kitInventoryStatus.length === 0 ? (
            <section className="bg-white border border-slate-200 rounded-lg p-8 text-center">
              <h3 className="text-base font-semibold text-slate-900">
                Base opérationnelle prête pour la production
              </h3>
              <p className="text-sm text-slate-600 mt-1 max-w-xl mx-auto">
                Aucune donnée de production ou d’arrivage enregistrée pour l’instant. Commencez par créer vos Kits CLIM, enregistrer un arrivage ou importer un export MES.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('masterdata')}
                  className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                >
                  Configurer Modèles & Kits
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('arrivals')}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[#0B1E3D] text-white hover:bg-[#162f59]"
                >
                  Enregistrer un Arrivage
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('mes-import')}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[#0056B3] text-white hover:bg-[#004494]"
                >
                  Importer un fichier MES
                </button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* 1. Daily Production Evolution (Plan vs Actual) */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  Évolution Journalière — Plan vs Réalisation
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.charts.dailyEvolution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line type="monotone" dataKey="planQty" name="Plan Qty" stroke="#94A3B8" strokeWidth={2} />
                      <Line type="monotone" dataKey="realQty" name="Real QTY" stroke="#0056B3" strokeWidth={2.5} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 2. Monthly Production Evolution */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  Évolution Mensuelle (Cumul Journalier)
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.monthlyEvolution}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="planQty" name="Plan Qty" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="realQty" name="Real QTY" fill="#0B1E3D" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 3. Production & Achievement Rate by Line */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  Production & Taux de Réalisation par Ligne
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.byLine}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="lineCode" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="planQty" name="Plan" fill="#94A3B8" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="realQty" name="Réalisé" fill="#0056B3" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 4. Production by Model */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  Production par Modèle MES (Top 12)
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.byModel} layout="vertical" margin={{ left: 40 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis type="number" tick={{ fontSize: 11 }} />
                      <YAxis dataKey="model" type="category" width={135} tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="realQty" name="Real QTY" fill="#0056B3" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 5. Kit Inventory Status */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  État des Kits CLIM (Arrivage vs Reste)
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.kitInventoryStatus}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="kitName" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="totalArrivage" name="Total Arrivage" fill="#CBD5E1" />
                      <Bar dataKey="totalProduction" name="Consommé" fill="#0B1E3D" />
                      <Bar dataKey="restKit" name="Rest Kit" fill="#16A34A" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 6. Production by Brand */}
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="text-sm font-semibold text-slate-900 mb-4">
                  Répartition par Marque
                </h3>
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.charts.byBrand}
                        dataKey="realQty"
                        nameKey="brand"
                        cx="50%"
                        cy="50%"
                        outerRadius={90}
                        label={(entry) => `${entry.name}: ${entry.value}`}
                      >
                        {data.charts.byBrand.map((_, idx) => (
                          <Cell key={idx} fill={BRAND_COLORS[idx % BRAND_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
