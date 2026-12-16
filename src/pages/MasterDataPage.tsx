import React, { useCallback, useEffect, useState } from 'react';
import { Link2, Plus } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AuthUser, Brand, KitItem, LineAlias, MesMapping, ProductionLine } from '../types/erp.ts';

export const MasterDataPage: React.FC<{ user: AuthUser }> = ({ user }) => {
  const canWrite = user.roleCode === 'ADMINISTRATEUR' || user.permissions.includes('masterdata.write');

  const [tab, setTab] = useState<'mappings' | 'kits' | 'lines' | 'brands'>('mappings');
  const [brands, setBrands] = useState<Brand[]>([]);
  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [aliases, setAliases] = useState<LineAlias[]>([]);
  const [kits, setKits] = useState<KitItem[]>([]);
  const [mappings, setMappings] = useState<MesMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Mapping form
  const [mapRawCode, setMapRawCode] = useState('');
  const [mapKitId, setMapKitId] = useState('');
  const [mapBrandId, setMapBrandId] = useState('');
  const [mapCapacity, setMapCapacity] = useState('');
  const [mapModelType, setMapModelType] = useState('');
  const [mapVariant, setMapVariant] = useState('OUTDOOR');
  const [backfillUnmapped, setBackfillUnmapped] = useState(true);

  // Kit form
  const [kitName, setKitName] = useState('');
  const [kitBrandId, setKitBrandId] = useState('');
  const [kitCapacity, setKitCapacity] = useState('');
  const [kitModelType, setKitModelType] = useState('');
  const [kitVariant, setKitVariant] = useState<'OUTDOOR' | 'INDOOR'>('OUTDOOR');
  const [kitMinStock, setKitMinStock] = useState('100');
  const [autoMapMes, setAutoMapMes] = useState(true);

  // Line & alias forms
  const [lineCode, setLineCode] = useState('');
  const [lineName, setLineName] = useState('');
  const [lineAliasesInput, setLineAliasesInput] = useState('');
  const [aliasRawCode, setAliasRawCode] = useState('');
  const [aliasLineId, setAliasLineId] = useState('');

  // Brand form
  const [brandCode, setBrandCode] = useState('');
  const [brandName, setBrandName] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/master-data');
      if (!res.ok) throw new Error('Erreur lors du chargement du référentiel.');
      const json = await res.json();
      setBrands(json.brands ?? []);
      setLines(json.productionLines ?? []);
      setAliases(json.lineAliases ?? []);
      setKits(json.kits ?? []);
      setMappings(json.mesMappings ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/master-data/mes-mappings', {
        method: 'POST',
        body: JSON.stringify({
          rawMesCode: mapRawCode,
          kitId: mapKitId ? Number(mapKitId) : null,
          brandId: mapBrandId ? Number(mapBrandId) : null,
          capacity: mapCapacity,
          modelType: mapModelType,
          variant: mapVariant,
          backfillUnmapped,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec sauvegarde mapping.');
      setNotice(
        `Mapping ${mapRawCode} enregistré (${body.backfilledCount ?? 0} production(s) rattachée(s)).`,
      );
      setMapRawCode('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur mapping.');
    }
  };

  const handleCreateKit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/master-data/kits', {
        method: 'POST',
        body: JSON.stringify({
          kitName,
          brandId: kitBrandId ? Number(kitBrandId) : null,
          capacity: kitCapacity,
          modelType: kitModelType,
          variant: kitVariant,
          minStockThreshold: Number(kitMinStock),
          autoMapMesCode: autoMapMes,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création Kit.');
      setNotice(`Kit ${kitName} (${kitVariant}) créé.`);
      setKitName('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur Kit.');
    }
  };

  const handleCreateLine = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/master-data/lines', {
        method: 'POST',
        body: JSON.stringify({
          code: lineCode,
          name: lineName,
          aliases: lineAliasesInput.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création ligne.');
      setNotice(`Ligne ${lineCode} ajoutée sans modification de code.`);
      setLineCode('');
      setLineName('');
      setLineAliasesInput('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur ligne.');
    }
  };

  const handleAddAlias = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/master-data/line-aliases', {
        method: 'POST',
        body: JSON.stringify({
          rawCode: aliasRawCode,
          productionLineId: Number(aliasLineId),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec ajout alias.');
      setNotice(`Alias ${aliasRawCode} enregistré.`);
      setAliasRawCode('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur alias.');
    }
  };

  const handleCreateBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/master-data/brands', {
        method: 'POST',
        body: JSON.stringify({ code: brandCode, name: brandName }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création marque.');
      setNotice(`Marque ${brandName} ajoutée.`);
      setBrandCode('');
      setBrandName('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur marque.');
    }
  };

  const unmappedCount = mappings.filter((m) => !m.isMapped).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('mappings')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'mappings' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Mappings MES ↔ Kits ({mappings.length}{unmappedCount > 0 ? ` · ${unmappedCount} à mapper` : ''})
          </button>
          <button
            type="button"
            onClick={() => setTab('kits')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'kits' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Kits CLIM ({kits.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('lines')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'lines' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Lignes & Alias ({lines.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('brands')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'brands' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
          >
            Marques ({brands.length})
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      {/* TAB 1: MES MAPPINGS */}
      {tab === 'mappings' && (
        <div className="space-y-5">
          {canWrite && (
            <form onSubmit={handleSaveMapping} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Link2 className="w-4 h-4 text-[#0056B3]" />
                <span>Associer un Code MES (Brut) à un Kit CLIM</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                <div className="lg:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Code MES Brut (conservé exact) *</label>
                  <input
                    type="text"
                    required
                    placeholder="ex. CS12-ALX4T3-O ou AS-18UW4SXPHB01-O"
                    value={mapRawCode}
                    onChange={(e) => setMapRawCode(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular"
                  />
                </div>
                <div className="lg:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Kit CLIM Cible *</label>
                  <select
                    required
                    value={mapKitId}
                    onChange={(e) => setMapKitId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">Sélectionner un Kit…</option>
                    {kits.map((k) => (
                      <option key={k.id} value={k.id}>{k.kitName} ({k.variant})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Variante</label>
                  <select value={mapVariant} onChange={(e) => setMapVariant(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
                    <option value="OUTDOOR">OUTDOOR (-O)</option>
                    <option value="INDOOR">INDOOR (-I)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Capacité (KBTU)</label>
                  <input type="text" placeholder="12 / 18 / 24" value={mapCapacity} onChange={(e) => setMapCapacity(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={backfillUnmapped}
                    onChange={(e) => setBackfillUnmapped(e.target.checked)}
                  />
                  <span>Déduire le Kit sur les productions déjà importées avec ce code MES non mappé</span>
                </label>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md">
                  Enregistrer le Mapping
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Code MES Brut</th>
                  <th className="py-2.5 px-4">Capacité / Type</th>
                  <th className="py-2.5 px-4">Variante</th>
                  <th className="py-2.5 px-4">Kit CLIM Associé</th>
                  <th className="py-2.5 px-4">Statut</th>
                  {canWrite && <th className="py-2.5 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-500">Chargement…</td></tr>
                ) : mappings.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-500">Aucun mapping MES enregistré.</td></tr>
                ) : (
                  mappings.map((m) => {
                    const kit = kits.find((k) => k.id === m.kitId);
                    return (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0B1E3D]">{m.rawMesCode}</td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {[m.capacity ? `${m.capacity}K` : '', m.modelType].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 px-4">{m.variant}</td>
                        <td className="py-2.5 px-4 font-mono-tabular font-medium">
                          {kit ? kit.kitName : <span className="text-amber-700">Non associé</span>}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${m.isMapped ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                            {m.isMapped ? 'MAPPÉ' : 'À MAPPER'}
                          </span>
                        </td>
                        {canWrite && (
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setMapRawCode(m.rawMesCode);
                                setMapKitId(m.kitId ? String(m.kitId) : '');
                                setMapCapacity(m.capacity);
                                setMapModelType(m.modelType);
                                setMapVariant(m.variant === 'INDOOR' ? 'INDOOR' : 'OUTDOOR');
                              }}
                              className="text-xs font-medium text-[#0056B3] hover:underline"
                            >
                              Sélectionner
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: KITS */}
      {tab === 'kits' && (
        <div className="space-y-5">
          {canWrite && (
            <form onSubmit={handleCreateKit} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Plus className="w-4 h-4 text-[#0056B3]" />
                <span>Créer un Kit CLIM (Indoor et Outdoor strictement séparés)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                <div className="lg:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Nom Exact du Kit *</label>
                  <input type="text" required placeholder="ex. CS12-ALX4T3-O" value={kitName} onChange={(e) => setKitName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Variante *</label>
                  <select value={kitVariant} onChange={(e) => setKitVariant(e.target.value as 'OUTDOOR' | 'INDOOR')} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
                    <option value="OUTDOOR">OUTDOOR (Unité Ext.)</option>
                    <option value="INDOOR">INDOOR (Unité Int.)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Marque</label>
                  <select value={kitBrandId} onChange={(e) => setKitBrandId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
                    <option value="">CONDOR</option>
                    {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Capacité</label>
                  <input type="text" placeholder="12 / 18 / 24" value={kitCapacity} onChange={(e) => setKitCapacity(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Seuil Alerte Min</label>
                  <input type="number" min={0} value={kitMinStock} onChange={(e) => setKitMinStock(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={autoMapMes} onChange={(e) => setAutoMapMes(e.target.checked)} />
                  <span>Créer automatiquement le mapping MES pour le même code ({kitName || 'Nom du Kit'})</span>
                </label>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md">
                  Créer le Kit
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Nom Kit</th>
                  <th className="py-2.5 px-4">Variante</th>
                  <th className="py-2.5 px-4">Capacité</th>
                  <th className="py-2.5 px-4 text-right">Seuil Min</th>
                  <th className="py-2.5 px-4">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {kits.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0B1E3D]">{k.kitName}</td>
                    <td className="py-2.5 px-4">{k.variant}</td>
                    <td className="py-2.5 px-4">{k.capacity || '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{k.minStockThreshold}</td>
                    <td className="py-2.5 px-4">{k.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PRODUCTION LINES & ALIASES */}
      {tab === 'lines' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            {canWrite && (
              <form onSubmit={handleCreateLine} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <h3 className="text-sm font-semibold text-slate-900">Ajouter une Ligne de Production</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Code Normalisé *</label>
                    <input type="text" required placeholder="ex. AC06" value={lineCode} onChange={(e) => setLineCode(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Libellé *</label>
                    <input type="text" required placeholder="ex. Ligne AC06" value={lineName} onChange={(e) => setLineName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Alias MES initiaux (séparés par virgule)</label>
                  <input type="text" placeholder="ex. AC6, AC06, AC6#" value={lineAliasesInput} onChange={(e) => setLineAliasesInput(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                </div>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md">
                  Ajouter la Ligne
                </button>
              </form>
            )}

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4">Code Ligne</th>
                    <th className="py-2.5 px-4">Libellé</th>
                    <th className="py-2.5 px-4">État</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-mono-tabular font-bold text-[#0B1E3D]">{l.code}</td>
                      <td className="py-2.5 px-4">{l.name}</td>
                      <td className="py-2.5 px-4">{l.isActive ? 'Active' : 'Inactive'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-4">
            {canWrite && (
              <form onSubmit={handleAddAlias} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
                <h3 className="text-sm font-semibold text-slate-900">Ajouter un Alias de Normalisation MES</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Code Brut MES *</label>
                    <input type="text" required placeholder="ex. AC01 ou AC1#" value={aliasRawCode} onChange={(e) => setAliasRawCode(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Ligne Normalisée *</label>
                    <select required value={aliasLineId} onChange={(e) => setAliasLineId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
                      <option value="">Choisir…</option>
                      {lines.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
                    </select>
                  </div>
                </div>
                <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0B1E3D] rounded-md">
                  Associer l’Alias
                </button>
              </form>
            )}

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4">Code MES Brut (Line Sub)</th>
                    <th className="py-2.5 px-4">Ligne Normalisée</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {aliases.map((a) => {
                    const line = lines.find((l) => l.id === a.productionLineId);
                    return (
                      <tr key={a.id}>
                        <td className="py-2 px-4 font-mono-tabular">{a.rawCode}</td>
                        <td className="py-2 px-4 font-mono-tabular font-semibold text-[#0056B3]">{line?.code ?? a.productionLineId}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BRANDS */}
      {tab === 'brands' && (
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={handleCreateBrand} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-end gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Code Marque *</label>
                <input type="text" required placeholder="ex. AS" value={brandCode} onChange={(e) => setBrandCode(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nom Marque *</label>
                <input type="text" required placeholder="ex. HISENSE" value={brandName} onChange={(e) => setBrandName(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md" />
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md">
                Ajouter Marque
              </button>
            </form>
          )}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Marque</th>
                  <th className="py-2.5 px-4">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {brands.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold">{b.code}</td>
                    <td className="py-2.5 px-4 font-semibold">{b.name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{b.description || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
