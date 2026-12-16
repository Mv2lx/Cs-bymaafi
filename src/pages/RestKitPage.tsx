import React, { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { KitSummary } from '../types/erp.ts';

interface LedgerEntry {
  id: number;
  transactionDate: string;
  kitId: number;
  kitName: string;
  variant: string;
  transactionType: string;
  referenceType: string;
  referenceCode: string;
  qtyIn: number;
  qtyOut: number;
  runningBalance: number;
  notes: string;
  username: string;
}

export const RestKitPage: React.FC = () => {
  const [tab, setTab] = useState<'summary' | 'ledger'>('summary');
  const [kits, setKits] = useState<KitSummary[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [search, setSearch] = useState('');
  const [variant, setVariant] = useState('ALL');
  const [stockState, setStockState] = useState('ALL');
  const [selectedKitId, setSelectedKitId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (variant !== 'ALL') qs.set('variant', variant);
      if (stockState !== 'ALL') qs.set('stockState', stockState);

      const ledgerQs = new URLSearchParams({ limit: '200' });
      if (selectedKitId) ledgerQs.set('kitId', selectedKitId);

      const [sumRes, ledRes] = await Promise.all([
        authFetch(`/api/kits/summary?${qs.toString()}`),
        authFetch(`/api/kits/ledger?${ledgerQs.toString()}`),
      ]);
      if (!sumRes.ok) throw new Error('Erreur lors du calcul Rest Kit CLIM.');
      const sumJson = await sumRes.json();
      setKits(sumJson.kits ?? []);

      if (ledRes.ok) {
        const ledJson = await ledRes.json();
        setLedger(ledJson.entries ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, [search, variant, stockState, selectedKitId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const exportKits = async () => {
    const res = await authFetch('/api/reports/export?type=rest-kit&format=xlsx');
    if (!res.ok) return;
    const blob = await res.blob();
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = 'etat_rest_kit_clim_condor.xlsx';
    a.click();
    URL.revokeObjectURL(u);
  };

  const totalArrivage = kits.reduce((s, k) => s + k.totalArrivage, 0);
  const totalProd = kits.reduce((s, k) => s + k.totalProduction, 0);
  const totalRest = kits.reduce((s, k) => s + k.restKit, 0);

  return (
    <div className="space-y-5">
      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Arrivages Kits</div>
          <div className="text-2xl font-bold font-mono-tabular mt-1">{totalArrivage.toLocaleString('fr-FR')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Consommé (Production)</div>
          <div className="text-2xl font-bold font-mono-tabular text-[#0056B3] mt-1">{totalProd.toLocaleString('fr-FR')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Rest Kit CLIM Global</div>
          <div className={`text-2xl font-bold font-mono-tabular mt-1 ${totalRest < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
            {totalRest.toLocaleString('fr-FR')}
          </div>
        </div>
      </div>

      {/* Tabs + Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('summary')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'summary' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            État de Stock par Kit ({kits.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'ledger' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Grand Livre (Ledger) ({ledger.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void exportKits()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 bg-white rounded-md hover:bg-slate-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exporter État Kits (.xlsx)</span>
        </button>
      </div>

      {error && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

      {tab === 'summary' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Rechercher Kit, modèle ou code MES…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <select value={variant} onChange={(e) => setVariant(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white">
              <option value="ALL">Indoor + Outdoor (Séparés)</option>
              <option value="OUTDOOR">Outdoor (-O) uniquement</option>
              <option value="INDOOR">Indoor (-I) uniquement</option>
            </select>
            <select value={stockState} onChange={(e) => setStockState(e.target.value)} className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white">
              <option value="ALL">Tous états</option>
              <option value="NORMAL">Stock Normal</option>
              <option value="BAS">Stock Bas</option>
              <option value="NEGATIF">Solde Négatif</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Nom Kit</th>
                  <th className="py-2.5 px-4">Variante</th>
                  <th className="py-2.5 px-4">Codes MES Mappés</th>
                  <th className="py-2.5 px-4 text-right">Total Arrivage</th>
                  <th className="py-2.5 px-4 text-right">Total Production</th>
                  <th className="py-2.5 px-4 text-right">Rest Kit</th>
                  <th className="py-2.5 px-4 text-right">Seuil Min</th>
                  <th className="py-2.5 px-4">État</th>
                  <th className="py-2.5 px-4 text-right">Grand Livre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={9} className="py-8 text-center text-slate-500">Chargement…</td></tr>
                ) : kits.length === 0 ? (
                  <tr><td colSpan={9} className="py-8 text-center text-slate-500">Aucun Kit trouvé.</td></tr>
                ) : (
                  kits.map((k) => (
                    <tr key={k.kitId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0B1E3D]">{k.kitName}</td>
                      <td className="py-2.5 px-4 text-slate-700">{k.variant}</td>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-600">
                        {k.mappedMesCodes.length ? k.mappedMesCodes.join(', ') : <span className="text-amber-700">Aucun mapping</span>}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular">{k.totalArrivage.toLocaleString('fr-FR')}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular">{k.totalProduction.toLocaleString('fr-FR')}</td>
                      <td className={`py-2.5 px-4 text-right font-mono-tabular font-bold ${k.restKit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                        {k.restKit.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-500">{k.minStockThreshold}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                            k.stockState === 'NEGATIF'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : k.stockState === 'BAS'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {k.stockState}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedKitId(String(k.kitId));
                            setTab('ledger');
                          }}
                          className="text-xs font-medium text-[#0056B3] hover:underline"
                        >
                          Voir mouvements
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">Grand Livre des Mouvements de Stock Kit</h3>
            <select
              value={selectedKitId}
              onChange={(e) => setSelectedKitId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="">Tous les Kits</option>
              {kits.map((k) => <option key={k.kitId} value={k.kitId}>{k.kitName}</option>)}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Kit</th>
                  <th className="py-2.5 px-4">Type Transaction</th>
                  <th className="py-2.5 px-4">Référence</th>
                  <th className="py-2.5 px-4 text-right">Entrée (+)</th>
                  <th className="py-2.5 px-4 text-right">Sortie (−)</th>
                  <th className="py-2.5 px-4 text-right">Solde Courant</th>
                  <th className="py-2.5 px-4">Utilisateur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.length === 0 ? (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-500">Aucun mouvement de stock enregistré.</td></tr>
                ) : (
                  ledger.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50">
                      <td className="py-2 px-4 font-mono-tabular">{e.transactionDate}</td>
                      <td className="py-2 px-4 font-mono-tabular font-semibold">{e.kitName}</td>
                      <td className="py-2 px-4 text-slate-700">{e.transactionType}</td>
                      <td className="py-2 px-4 font-mono-tabular text-slate-600">{e.referenceCode}</td>
                      <td className="py-2 px-4 text-right font-mono-tabular text-emerald-700 font-semibold">
                        {e.qtyIn > 0 ? `+${e.qtyIn.toLocaleString('fr-FR')}` : '—'}
                      </td>
                      <td className="py-2 px-4 text-right font-mono-tabular text-amber-700 font-semibold">
                        {e.qtyOut > 0 ? `-${e.qtyOut.toLocaleString('fr-FR')}` : '—'}
                      </td>
                      <td className={`py-2 px-4 text-right font-mono-tabular font-bold ${e.runningBalance < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                        {e.runningBalance.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-2 px-4 text-slate-600">{e.username}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
