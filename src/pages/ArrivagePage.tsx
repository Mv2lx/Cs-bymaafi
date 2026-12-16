import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AuthUser, KitItem } from '../types/erp.ts';

interface ShipmentDetailRow {
  id: number;
  kitId: number;
  kitNameSnapshot: string;
  modelName: string;
  brandName: string;
  quantityReceived: number;
}

interface ShipmentRecord {
  id: number;
  shipmentRef: string;
  arrivalDate: string;
  blNumber: string;
  bcNumber: string;
  supplier: string;
  observations: string;
  createdByUsername: string;
  createdAt: string;
  totalQty: number;
  details: ShipmentDetailRow[];
}

interface CumulativeKitRow {
  kitId: number;
  kitName: string;
  variant: string;
  brandName: string;
  totalReceived: number;
  shipmentCount: number;
}

export const ArrivagePage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const canWrite = user.roleCode === 'ADMINISTRATEUR' || user.permissions.includes('arrivals.write');

  const [tab, setTab] = useState<'history' | 'create' | 'cumulative'>('history');
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [cumulative, setCumulative] = useState<CumulativeKitRow[]>([]);
  const [kits, setKits] = useState<KitItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create shipment form state
  const [arrivalDate, setArrivalDate] = useState(new Date().toISOString().slice(0, 10));
  const [blNumber, setBlNumber] = useState('');
  const [bcNumber, setBcNumber] = useState('');
  const [supplier, setSupplier] = useState('');
  const [observations, setObservations] = useState('');
  const [lines, setLines] = useState<Array<{ kitId: string; quantityReceived: string }>>([
    { kitId: '', quantityReceived: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  // Edit shipment modal
  const [editing, setEditing] = useState<ShipmentRecord | null>(null);
  const [editBl, setEditBl] = useState('');
  const [editBc, setEditBc] = useState('');
  const [editSupplier, setEditSupplier] = useState('');
  const [editObs, setEditObs] = useState('');
  const [editItems, setEditItems] = useState<Array<{ id: number; kitNameSnapshot: string; quantityReceived: number }>>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (search) qs.set('search', search);
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);

      const [shipRes, mdRes] = await Promise.all([
        authFetch(`/api/shipments?${qs.toString()}`),
        authFetch('/api/master-data'),
      ]);
      if (!shipRes.ok) throw new Error('Erreur lors du chargement des arrivages.');
      const shipJson = await shipRes.json();
      setShipments(shipJson.items ?? []);
      setTotal(shipJson.total ?? 0);
      setCumulative(shipJson.cumulativeByKit ?? []);

      if (mdRes.ok) {
        const mdJson = await mdRes.json();
        setKits(mdJson.kits ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, [page, search, startDate, endDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddLine = () => setLines((prev) => [...prev, { kitId: '', quantityReceived: '' }]);
  const handleRemoveLine = (idx: number) =>
    setLines((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));

  const handleCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const itemsPayload = lines.map((l) => ({
        kitId: Number(l.kitId),
        quantityReceived: Number(l.quantityReceived),
      }));

      const res = await authFetch('/api/shipments', {
        method: 'POST',
        body: JSON.stringify({
          arrivalDate,
          blNumber,
          bcNumber,
          supplier,
          observations,
          items: itemsPayload,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Erreur lors de la création.');

      setNotice(`Arrivage ${body.shipmentRef} enregistré et stock Kits mis à jour.`);
      setBlNumber('');
      setBcNumber('');
      setSupplier('');
      setObservations('');
      setLines([{ kitId: '', quantityReceived: '' }]);
      setTab('history');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExcelImport = async (file: File) => {
    setError('');
    setNotice('');
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await authFetch('/api/shipments/import', {
        method: 'POST',
        body: form,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec import Excel arrivages.');
      setNotice(
        `${body.createdShipments} arrivage(s) importé(s).${body.warnings?.length ? ` Avertissements : ${body.warnings.join(' ; ')}` : ''}`,
      );
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur import Excel.');
    }
  };

  const downloadAuthenticatedFile = async (url: string, filename: string) => {
    const res = await authFetch(url);
    if (!res.ok) return;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(objUrl);
  };

  const openEditModal = (s: ShipmentRecord) => {
    setEditing(s);
    setEditBl(s.blNumber);
    setEditBc(s.bcNumber ?? '');
    setEditSupplier(s.supplier ?? '');
    setEditObs(s.observations ?? '');
    setEditItems(s.details.map((d) => ({ id: d.id, kitNameSnapshot: d.kitNameSnapshot, quantityReceived: d.quantityReceived })));
  };

  const saveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError('');
    try {
      const res = await authFetch(`/api/shipments/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          blNumber: editBl,
          bcNumber: editBc,
          supplier: editSupplier,
          observations: editObs,
          items: editItems.map((i) => ({ id: i.id, quantityReceived: i.quantityReceived })),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Erreur lors de la modification.');
      setNotice(`Arrivage ${editing.shipmentRef} corrigé et audité.`);
      setEditing(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur modification');
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'history' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Historique des Arrivages ({total})
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => setTab('create')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'create' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Nouvel Arrivage
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('cumulative')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'cumulative' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cumul Reçu par Kit
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void downloadAuthenticatedFile('/api/samples/shipments.xlsx', 'modele_arrivage_condor.xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Modèle Excel</span>
          </button>
          <button
            type="button"
            onClick={() => void downloadAuthenticatedFile('/api/reports/export?type=arrivals-history&format=xlsx', 'historique_arrivages_condor.xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter Excel</span>
          </button>
          {canWrite && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#0B1E3D] text-white hover:bg-[#162f59] cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              <span>Importer Excel</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleExcelImport(f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded-md border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">{notice}</div>}

      {/* TAB 1: HISTORY */}
      {tab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2" />
              <input
                type="text"
                placeholder="Rechercher par BL, BC, Kit, fournisseur ou référence…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Référence</th>
                  <th className="py-2.5 px-4">Date Arrivage</th>
                  <th className="py-2.5 px-4">N° BL / BC</th>
                  <th className="py-2.5 px-4">Fournisseur</th>
                  <th className="py-2.5 px-4">Détail Kits Reçus</th>
                  <th className="py-2.5 px-4 text-right">Total Unités</th>
                  <th className="py-2.5 px-4">Opérateur</th>
                  {canWrite && <th className="py-2.5 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">Chargement…</td>
                  </tr>
                ) : shipments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Aucun arrivage enregistré pour ces critères.
                    </td>
                  </tr>
                ) : (
                  shipments.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3 px-4 font-mono-tabular font-semibold text-[#0B1E3D] whitespace-nowrap">
                        {s.shipmentRef}
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-slate-700 whitespace-nowrap">
                        {s.arrivalDate}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">BL: {s.blNumber}</div>
                        {s.bcNumber && <div className="text-slate-500">BC: {s.bcNumber}</div>}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{s.supplier || '—'}</td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          {s.details.map((d) => (
                            <div key={d.id} className="flex items-center justify-between gap-4 text-xs">
                              <span className="font-mono-tabular text-slate-800">{d.kitNameSnapshot}</span>
                              <span className="font-mono-tabular font-semibold text-[#0056B3]">
                                +{d.quantityReceived.toLocaleString('fr-FR')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                        {s.totalQty.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{s.createdByUsername}</td>
                      {canWrite && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEditModal(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-100"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Corriger</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {total > 20 && (
            <div className="p-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>Page {page} sur {Math.ceil(total / 20)}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="px-3 py-1 border border-slate-200 rounded disabled:opacity-40"
                >
                  Précédent
                </button>
                <button
                  type="button"
                  disabled={page * 20 >= total}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1 border border-slate-200 rounded disabled:opacity-40"
                >
                  Suivant
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CREATE MULTI-KIT SHIPMENT */}
      {tab === 'create' && canWrite && (
        <form onSubmit={handleCreateShipment} className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Enregistrer un Nouvel Arrivage</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chaque arrivage est enregistré comme une transaction cumulative indépendante et crédite immédiatement le solde Rest Kit CLIM.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date Arrivage *</label>
              <input
                type="date"
                required
                value={arrivalDate}
                onChange={(e) => setArrivalDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Numéro BL *</label>
              <input
                type="text"
                required
                placeholder="ex. BL-2026-8841"
                value={blNumber}
                onChange={(e) => setBlNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Numéro BC</label>
              <input
                type="text"
                placeholder="ex. BC-2026-4410"
                value={bcNumber}
                onChange={(e) => setBcNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fournisseur</label>
              <input
                type="text"
                placeholder="Nom du fournisseur CKD"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Observations</label>
            <input
              type="text"
              placeholder="Remarques sur la réception, conteneur, contrôle qualité…"
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900">Détail des Kits reçus</h3>
              <button
                type="button"
                onClick={handleAddLine}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#0056B3] border border-[#0056B3]/30 rounded-md hover:bg-sky-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter un Kit</span>
              </button>
            </div>

            {kits.length === 0 ? (
              <div className="p-4 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Aucun Kit enregistré dans « Modèles & Kits ». Créez d’abord vos Kits (Indoor / Outdoor séparés) avant d’enregistrer un arrivage.
              </div>
            ) : (
              <div className="space-y-2.5">
                {lines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-3 items-center">
                    <div className="col-span-7">
                      <select
                        required
                        value={line.kitId}
                        onChange={(e) => {
                          const v = e.target.value;
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, kitId: v } : l)));
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                      >
                        <option value="">Sélectionner un Kit CLIM…</option>
                        {kits.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.kitName} ({k.variant})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-4">
                      <input
                        type="number"
                        required
                        min={1}
                        placeholder="Quantité reçue"
                        value={line.quantityReceived}
                        onChange={(e) => {
                          const v = e.target.value;
                          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantityReceived: v } : l)));
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md font-mono-tabular"
                      />
                    </div>
                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(idx)}
                        disabled={lines.length === 1}
                        className="p-2 text-slate-400 hover:text-red-600 disabled:opacity-30"
                        title="Retirer la ligne"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setTab('history')}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting || kits.length === 0}
              className="px-5 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md disabled:opacity-50"
            >
              {submitting ? 'Enregistrement…' : 'Valider l’Arrivage'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: CUMULATIVE BY KIT */}
      {tab === 'cumulative' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Quantités Cumulées Reçues par Kit</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Nom Kit</th>
                  <th className="py-2.5 px-4">Variante</th>
                  <th className="py-2.5 px-4">Marque</th>
                  <th className="py-2.5 px-4 text-right">Nombre de Réceptions</th>
                  <th className="py-2.5 px-4 text-right">Total Reçu Cumulé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cumulative.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">Aucun arrivage cumulé.</td>
                  </tr>
                ) : (
                  cumulative.map((c) => (
                    <tr key={c.kitId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-tabular font-semibold text-slate-900">{c.kitName}</td>
                      <td className="py-2.5 px-4 text-slate-700">{c.variant}</td>
                      <td className="py-2.5 px-4 text-slate-700">{c.brandName || 'CONDOR'}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-slate-700">{c.shipmentCount}</td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular font-bold text-[#0056B3]">
                        {c.totalReceived.toLocaleString('fr-FR')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EDIT MODAL */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={saveEditModal} className="bg-white rounded-lg border border-slate-200 max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Corriger l’arrivage {editing.shipmentRef}
              </h3>
              <button type="button" onClick={() => setEditing(null)} className="text-xs text-slate-500 hover:text-slate-800">
                Fermer
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Toute modification de quantité génère automatiquement une écriture d’ajustement dans le grand livre Kits et une trace d’audit.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">N° BL</label>
                <input
                  type="text"
                  required
                  value={editBl}
                  onChange={(e) => setEditBl(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">N° BC</label>
                <input
                  type="text"
                  value={editBc}
                  onChange={(e) => setEditBc(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Fournisseur</label>
                <input
                  type="text"
                  value={editSupplier}
                  onChange={(e) => setEditSupplier(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Observations</label>
                <input
                  type="text"
                  value={editObs}
                  onChange={(e) => setEditObs(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="text-xs font-semibold text-slate-700">Quantités par Kit</div>
              {editItems.map((item, idx) => (
                <div key={item.id} className="flex items-center justify-between gap-3">
                  <span className="text-xs font-mono-tabular text-slate-800">{item.kitNameSnapshot}</span>
                  <input
                    type="number"
                    min={0}
                    value={item.quantityReceived}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setEditItems((prev) => prev.map((x, i) => (i === idx ? { ...x, quantityReceived: val } : x)));
                    }}
                    className="w-36 px-2.5 py-1 text-xs border border-slate-200 rounded font-mono-tabular text-right"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-1.5 text-xs font-medium border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium text-white bg-[#0056B3] rounded-md"
              >
                Enregistrer la correction
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
