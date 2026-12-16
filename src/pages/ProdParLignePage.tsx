import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { authFetch } from '../lib/firebase.ts';

interface LineReport {
  lineId: number;
  code: string;
  name: string;
  isActive: boolean;
  totalReal: number;
  totalPlan: number;
  totalRepair: number;
  gap: number;
  achievementRate: number;
  daily: Array<{ date: string; realQty: number; planQty: number }>;
  monthly: Array<{ month: string; realQty: number; planQty: number }>;
  modelDistribution: Array<{ rawMesCode: string; realQty: number; planQty: number }>;
}

export const ProdParLignePage: React.FC = () => {
  const [lines, setLines] = useState<LineReport[]>([]);
  const [selectedLineCode, setSelectedLineCode] = useState<string>('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [month, setMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (month) qs.set('month', month);

      const res = await authFetch(`/api/production/by-line?${qs.toString()}`);
      if (!res.ok) throw new Error('Erreur lors du chargement de la production par ligne.');
      const json = await res.json();
      const loaded: LineReport[] = json.lines ?? [];
      setLines(loaded);
      if (loaded.length > 0 && !selectedLineCode) {
        setSelectedLineCode(loaded[0].code);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, month, selectedLineCode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeLine = lines.find((l) => l.code === selectedLineCode) ?? lines[0];

  return (
    <div className="space-y-6">
      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Performance & Agrégation par Ligne de Production</h2>
          <p className="text-xs text-slate-500">Inclut AC1, AC2, AC05 et toute nouvelle ligne ajoutée dans Modèles & Kits / Paramètres.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md" />
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md" />
        </div>
      </div>

      {error && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

      {loading ? (
        <div className="h-40 bg-white border border-slate-200 rounded-lg animate-pulse" />
      ) : (
        <>
          {/* Line Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {lines.map((l) => (
              <button
                key={l.lineId}
                type="button"
                onClick={() => setSelectedLineCode(l.code)}
                className={`text-left bg-white rounded-lg p-5 border transition-colors ${
                  activeLine?.code === l.code
                    ? 'border-[#0056B3] ring-1 ring-[#0056B3]'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-base font-bold font-mono-tabular text-[#0B1E3D]">{l.code}</span>
                  <span className="text-xs font-mono-tabular font-semibold text-[#0056B3]">
                    {l.achievementRate.toFixed(1)}%
                  </span>
                </div>
                <div className="text-xs text-slate-500 mb-3">{l.name}</div>
                <div className="grid grid-cols-3 gap-2 text-xs border-t border-slate-100 pt-3">
                  <div>
                    <div className="text-slate-400">Plan</div>
                    <div className="font-mono-tabular font-semibold">{l.totalPlan.toLocaleString('fr-FR')}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Réel</div>
                    <div className="font-mono-tabular font-bold text-slate-900">{l.totalReal.toLocaleString('fr-FR')}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Écart</div>
                    <div className={`font-mono-tabular font-semibold ${l.gap >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {l.gap >= 0 ? '+' : ''}{l.gap.toLocaleString('fr-FR')}
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Comparative Chart */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Comparatif Plan vs Réalisation par Ligne</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={lines}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="totalPlan" name="Plan Ligne" fill="#CBD5E1" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="totalReal" name="Production Réelle" fill="#0056B3" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Selected Line Drilldown */}
          {activeLine && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-4 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Distribution des Modèles sur {activeLine.code}
                  </h3>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-4">Code Modèle MES</th>
                      <th className="py-2.5 px-4 text-right">Plan</th>
                      <th className="py-2.5 px-4 text-right">Réalisé</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeLine.modelDistribution.length === 0 ? (
                      <tr><td colSpan={3} className="py-6 text-center text-slate-500">Aucune production sur cette ligne.</td></tr>
                    ) : (
                      activeLine.modelDistribution.map((m) => (
                        <tr key={m.rawMesCode}>
                          <td className="py-2 px-4 font-mono-tabular font-semibold">{m.rawMesCode}</td>
                          <td className="py-2 px-4 text-right font-mono-tabular">{m.planQty.toLocaleString('fr-FR')}</td>
                          <td className="py-2 px-4 text-right font-mono-tabular font-bold text-[#0056B3]">{m.realQty.toLocaleString('fr-FR')}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-4 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Historique Journalier — {activeLine.code}
                  </h3>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4 text-right">Plan</th>
                      <th className="py-2.5 px-4 text-right">Réalisé</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeLine.daily.length === 0 ? (
                      <tr><td colSpan={3} className="py-6 text-center text-slate-500">Aucun historique journalier.</td></tr>
                    ) : (
                      activeLine.daily.slice(-15).reverse().map((d) => (
                        <tr key={d.date}>
                          <td className="py-2 px-4 font-mono-tabular">{d.date}</td>
                          <td className="py-2 px-4 text-right font-mono-tabular">{d.planQty.toLocaleString('fr-FR')}</td>
                          <td className="py-2 px-4 text-right font-mono-tabular font-bold">{d.realQty.toLocaleString('fr-FR')}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
