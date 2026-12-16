import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface MesMappingConfig {
  no: string;
  line: string;
  lineSub: string;
  siteName: string;
  workDate: string;
  classesName: string;
  model: string;
  modelTypeValue: string;
  brand: string;
  taktQty: string;
  realTake: string;
  realQty: string;
  planQty: string;
  repairQty: string;
  createUser: string;
  createDate: string;
}

interface InspectInfo {
  sheetName: string;
  headerRowNumber: number;
  mergedCellCount: number;
  totalRows: number;
  missingRequiredColumns: string[];
  missingOptionalColumns: string[];
}

interface ReconciliationDailyCheck {
  rowIndex: number;
  label: string;
  workDate: string;
  extractedReal: number;
  extractedPlan: number;
  extractedRepair: number;
  summaryReal: number;
  summaryPlan: number;
  summaryRepair: number;
  matches: boolean;
}

interface PreviewResponse {
  importId: number;
  importRef: string;
  filename: string;
  sheetName: string;
  headerRowNumber: number;
  mergedCellCount: number;
  sameFileImportedBefore: boolean;
  headers: string[];
  missingExpectedColumns: string[];
  summary: {
    totalRows: number;
    productionRows: number;
    summaryRows: number;
    validRows: number;
    duplicateRows: number;
    conflictRows: number;
    invalidRows: number;
    unknownModelRows: number;
  };
  reconciliation: {
    extractedProduction: {
      rowCount: number;
      realQty: number;
      planQty: number;
      repairQty: number;
    };
    totalDaySummary: {
      rowCount: number;
      realQty: number;
      planQty: number;
      repairQty: number;
      matchesExtracted: boolean | null;
    };
    grandTotalSummary: {
      rowCount: number;
      realQty: number;
      planQty: number;
      repairQty: number;
      matchesExtracted: boolean | null;
    };
    dailyChecks: ReconciliationDailyCheck[];
  };
  rows: Array<{
    id: number;
    rowIndex: number;
    recordType: 'PRODUCTION' | 'TOTAL_DAY' | 'TOTAL';
    no: string;
    rawLine: string;
    rawLineSub: string;
    normalizedLineCode: string | null;
    siteName: string;
    workDate: string;
    classesName: string;
    rawMesModel: string;
    modelTypeValue: string;
    rawBrand: string;
    taktQty: string;
    realTake: string;
    realQty: number;
    planQty: number;
    repairQty: number;
    createUser: string;
    createDate: string;
    status: string;
    errorMessage: string;
    existingRecord: { id: number; realQty: number; planQty: number; repairQty: number } | null;
    isModelMapped: boolean;
  }>;
}

interface ImportHistoryItem {
  id: number;
  importRef: string;
  filename: string;
  totalRows: number;
  importedRows: number;
  duplicateRows: number;
  conflictRows: number;
  invalidRows: number;
  unknownModelRows: number;
  rejectedRows: number;
  status: string;
  importedByUsername: string;
  createdAt: string;
}

const EMPTY_MAPPING: MesMappingConfig = {
  no: '',
  line: '',
  lineSub: '',
  siteName: '',
  workDate: '',
  classesName: '',
  model: '',
  modelTypeValue: '',
  brand: '',
  taktQty: '',
  realTake: '',
  realQty: '',
  planQty: '',
  repairQty: '',
  createUser: '',
  createDate: '',
};

const MAPPING_FIELDS: Array<{
  key: keyof MesMappingConfig;
  label: string;
  required: boolean;
}> = [
  { key: 'no', label: 'NO.', required: false },
  { key: 'line', label: 'Line', required: false },
  { key: 'lineSub', label: 'Sub Line / Line Sub *', required: true },
  { key: 'siteName', label: 'Site Name', required: false },
  { key: 'workDate', label: 'Work Date *', required: true },
  { key: 'classesName', label: 'Classes Name', required: false },
  { key: 'model', label: 'Model (Code MES) *', required: true },
  { key: 'modelTypeValue', label: 'Model Type Value', required: false },
  { key: 'brand', label: 'Brand', required: false },
  { key: 'taktQty', label: 'Takt Qty(S)', required: false },
  { key: 'realTake', label: 'Real Take(S)', required: false },
  { key: 'realQty', label: 'Real Production QTY *', required: true },
  { key: 'planQty', label: 'Plan Qty', required: false },
  { key: 'repairQty', label: 'Repair QTY', required: false },
  { key: 'createUser', label: 'Create User', required: false },
  { key: 'createDate', label: 'Create Date', required: false },
];

export const MesImportPage: React.FC = () => {
  const [step, setStep] = useState<'upload' | 'mapping' | 'preview' | 'result'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [inspectInfo, setInspectInfo] = useState<InspectInfo | null>(null);
  const [mapping, setMapping] = useState<MesMappingConfig>(EMPTY_MAPPING);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [rowFilter, setRowFilter] = useState<'ALL' | 'PRODUCTION' | 'SUMMARY' | 'ISSUES'>('ALL');
  const [conflictResolutions, setConflictResolutions] = useState<Record<number, 'ADD' | 'REPLACE' | 'IGNORE'>>({});
  const [allowUnmappedModels, setAllowUnmappedModels] = useState(true);
  const [confirmResult, setConfirmResult] = useState<ImportHistoryItem | null>(null);
  const [history, setHistory] = useState<ImportHistoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    try {
      const res = await authFetch('/api/mes/history');
      if (res.ok) {
        const json = await res.json();
        setHistory(json.imports ?? []);
      }
    } catch {
      // ignore initial
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleInspectFile = async (selected: File) => {
    setError('');
    setBusy(true);
    setFile(selected);
    try {
      const form = new FormData();
      form.append('file', selected);
      const res = await authFetch('/api/mes/inspect', { method: 'POST', body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Fichier MES invalide.');
      setHeaders(body.headers ?? []);
      setInspectInfo({
        sheetName: body.sheetName ?? '',
        headerRowNumber: body.headerRowNumber ?? 1,
        mergedCellCount: body.mergedCellCount ?? 0,
        totalRows: body.totalRows ?? 0,
        missingRequiredColumns: body.missingRequiredColumns ?? [],
        missingOptionalColumns: body.missingOptionalColumns ?? [],
      });
      setMapping({
        no: body.detectedMapping?.no ?? '',
        line: body.detectedMapping?.line ?? '',
        lineSub: body.detectedMapping?.lineSub ?? '',
        siteName: body.detectedMapping?.siteName ?? '',
        workDate: body.detectedMapping?.workDate ?? '',
        classesName: body.detectedMapping?.classesName ?? '',
        model: body.detectedMapping?.model ?? '',
        modelTypeValue: body.detectedMapping?.modelTypeValue ?? '',
        brand: body.detectedMapping?.brand ?? '',
        taktQty: body.detectedMapping?.taktQty ?? '',
        realTake: body.detectedMapping?.realTake ?? '',
        realQty: body.detectedMapping?.realQty ?? '',
        planQty: body.detectedMapping?.planQty ?? '',
        repairQty: body.detectedMapping?.repairQty ?? '',
        createUser: body.detectedMapping?.createUser ?? '',
        createDate: body.detectedMapping?.createDate ?? '',
      });
      setStep('mapping');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur lecture fichier.');
    } finally {
      setBusy(false);
    }
  };

  const handleGeneratePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('columnMapping', JSON.stringify(mapping));
      const res = await authFetch('/api/mes/preview', { method: 'POST', body: form });
      const body: PreviewResponse & { error?: string } = await res.json();
      if (!res.ok) throw new Error(body.error || 'Erreur prévisualisation MES.');
      setPreview(body);
      setRowFilter('ALL');
      setConflictResolutions({});
      setStep('preview');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur prévisualisation.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview) return;
    setError('');
    setBusy(true);
    try {
      const res = await authFetch('/api/mes/confirm', {
        method: 'POST',
        body: JSON.stringify({
          importId: preview.importId,
          allowUnmappedModels,
          conflictResolutions,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Impossible de confirmer l’import.');
      setConfirmResult(body);
      setStep('result');
      await loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur confirmation.');
    } finally {
      setBusy(false);
    }
  };

  const downloadFile = async (url: string, filename: string) => {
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

  const unresolvedConflicts = preview
    ? preview.rows.filter((r) => r.status === 'CONFLICT' && !conflictResolutions[r.id]).length
    : 0;

  const filteredPreviewRows = preview
    ? preview.rows.filter((r) => {
        if (rowFilter === 'PRODUCTION') return r.recordType === 'PRODUCTION';
        if (rowFilter === 'SUMMARY') return r.recordType !== 'PRODUCTION';
        if (rowFilter === 'ISSUES') {
          return r.status === 'CONFLICT' || r.status === 'INVALID' || r.status === 'UNKNOWN_MODEL';
        }
        return true;
      })
    : [];

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Moteur d’Importation MES (.xlsx, .xls, .csv)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Détection automatique d’en-tête et cellules fusionnées, extraction des 16 colonnes MES, séparation TotalDay/Total pour réconciliation et normalisation des lignes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void downloadFile('/api/samples/mes.xlsx', 'exemple_export_mes_condor.xlsx')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Télécharger Exemple MES (.xlsx)</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-md border border-red-200 bg-red-50 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* STEP 1: UPLOAD */}
      {step === 'upload' && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center">
          <Upload className="w-8 h-8 text-[#0056B3] mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-900">Sélectionner un export MES d’usine</h3>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            Formats acceptés : Excel (.xlsx, .xls natif ou HTML MES) et CSV. Taille maximale : 25 Mo.
          </p>
          <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#0056B3] hover:bg-[#004494] text-white text-xs font-medium cursor-pointer">
            <span>{busy ? 'Analyse en cours…' : 'Choisir un fichier MES'}</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={busy}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleInspectFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      )}

      {/* STEP 2: COLUMN MAPPING */}
      {step === 'mapping' && (
        <form onSubmit={handleGeneratePreview} className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Correspondance des Colonnes — {file?.name}
              </h3>
              <p className="text-xs text-slate-500">
                {inspectInfo
                  ? `Feuille : ${inspectInfo.sheetName || 'Principale'} · En-tête détecté ligne #${inspectInfo.headerRowNumber} · ${inspectInfo.totalRows} lignes lues · ${inspectInfo.mergedCellCount} plage(s) fusionnée(s)`
                  : 'Vérifiez ou ajustez le mapping automatique des colonnes MES avant la validation.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep('upload')}
              className="text-xs text-slate-600 hover:text-slate-900"
            >
              Changer de fichier
            </button>
          </div>

          {inspectInfo && inspectInfo.missingRequiredColumns.length > 0 && (
            <div className="p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800">
              Colonnes obligatoires non détectées automatiquement :{' '}
              <span className="font-semibold">{inspectInfo.missingRequiredColumns.join(', ')}</span>. Veuillez les sélectionner manuellement ci-dessous.
            </div>
          )}

          {inspectInfo &&
            inspectInfo.missingRequiredColumns.length === 0 &&
            inspectInfo.missingOptionalColumns.length > 0 && (
              <div className="p-3 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-900">
                Colonnes MES complémentaires absentes de ce fichier :{' '}
                <span className="font-medium">{inspectInfo.missingOptionalColumns.join(', ')}</span>.
              </div>
            )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {MAPPING_FIELDS.map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-slate-700 mb-1">{field.label}</label>
                <select
                  required={field.required}
                  value={mapping[field.key]}
                  onChange={(e) =>
                    setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="">{field.required ? 'Sélectionner…' : '(Ignorer)'}</option>
                  {headers.map((h, idx) => (
                    <option key={`${h}-${idx}`} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setStep('upload')}
              className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-md"
            >
              Retour
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md disabled:opacity-50"
            >
              {busy ? 'Analyse…' : 'Prévisualiser & Contrôler les Doublons'}
            </button>
          </div>
        </form>
      )}

      {/* STEP 3: PREVIEW & CONFLICT RESOLUTION */}
      {step === 'preview' && preview && (
        <div className="space-y-4">
          {preview.sameFileImportedBefore && (
            <div className="p-3.5 rounded-md border border-amber-300 bg-amber-50 text-xs text-amber-900">
              Attention : un fichier strictement identique a déjà été importé précédemment. Les lignes identiques sont bloquées automatiquement en tant que doublons pour éviter tout double comptage.
            </div>
          )}

          {/* File Metadata + Reconciliation Strip */}
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-700">
                <span className="font-semibold text-slate-900">{preview.filename}</span>
                {' · '}Feuille <span className="font-mono-tabular font-medium">{preview.sheetName}</span>
                {' · '}En-tête ligne <span className="font-mono-tabular font-medium">#{preview.headerRowNumber}</span>
                {preview.mergedCellCount > 0 && (
                  <>
                    {' · '}
                    <span className="font-mono-tabular">{preview.mergedCellCount}</span> fusion(s) résolue(s)
                  </>
                )}
              </div>
              <div className="text-slate-500">
                {preview.summary.productionRows} ligne(s) de production · {preview.summary.summaryRows} ligne(s) récapitulative(s) TotalDay/Total
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded border border-slate-200 bg-slate-50">
                <div className="font-semibold text-slate-800 mb-1">
                  Cumul Extrait (Production Unitaire)
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                  <div>
                    <div className="text-[11px] text-slate-500">Real</div>
                    <div className="font-bold text-slate-900">{preview.reconciliation.extractedProduction.realQty.toLocaleString('fr-FR')}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Plan</div>
                    <div className="font-semibold text-slate-700">{preview.reconciliation.extractedProduction.planQty.toLocaleString('fr-FR')}</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Repair</div>
                    <div className="font-semibold text-amber-700">{preview.reconciliation.extractedProduction.repairQty.toLocaleString('fr-FR')}</div>
                  </div>
                </div>
              </div>

              <div
                className={`p-3 rounded border ${
                  preview.reconciliation.totalDaySummary.rowCount === 0
                    ? 'border-slate-200 bg-white'
                    : preview.reconciliation.totalDaySummary.matchesExtracted
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-slate-800">
                    Lignes TotalDay ({preview.reconciliation.totalDaySummary.rowCount})
                  </span>
                  {preview.reconciliation.totalDaySummary.rowCount > 0 && (
                    <span
                      className={`text-[11px] font-semibold ${
                        preview.reconciliation.totalDaySummary.matchesExtracted
                          ? 'text-emerald-700'
                          : 'text-amber-800'
                      }`}
                    >
                      {preview.reconciliation.totalDaySummary.matchesExtracted ? 'Équilibre OK' : 'Écart détecté'}
                    </span>
                  )}
                </div>
                {preview.reconciliation.totalDaySummary.rowCount === 0 ? (
                  <div className="text-[11px] text-slate-500">Aucune ligne TotalDay dans ce fichier.</div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                    <div>
                      <div className="text-[11px] text-slate-500">Real</div>
                      <div className="font-bold text-slate-900">{preview.reconciliation.totalDaySummary.realQty.toLocaleString('fr-FR')}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Plan</div>
                      <div className="font-semibold text-slate-700">{preview.reconciliation.totalDaySummary.planQty.toLocaleString('fr-FR')}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Repair</div>
                      <div className="font-semibold text-amber-700">{preview.reconciliation.totalDaySummary.repairQty.toLocaleString('fr-FR')}</div>
                    </div>
                  </div>
                )}
              </div>

              <div
                className={`p-3 rounded border ${
                  preview.reconciliation.grandTotalSummary.rowCount === 0
                    ? 'border-slate-200 bg-white'
                    : preview.reconciliation.grandTotalSummary.matchesExtracted
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-semibold text-slate-800">
                    Ligne Total ({preview.reconciliation.grandTotalSummary.rowCount})
                  </span>
                  {preview.reconciliation.grandTotalSummary.rowCount > 0 && (
                    <span
                      className={`text-[11px] font-semibold ${
                        preview.reconciliation.grandTotalSummary.matchesExtracted
                          ? 'text-emerald-700'
                          : 'text-amber-800'
                      }`}
                    >
                      {preview.reconciliation.grandTotalSummary.matchesExtracted ? 'Équilibre OK' : 'Écart détecté'}
                    </span>
                  )}
                </div>
                {preview.reconciliation.grandTotalSummary.rowCount === 0 ? (
                  <div className="text-[11px] text-slate-500">Aucune ligne Total dans ce fichier.</div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                    <div>
                      <div className="text-[11px] text-slate-500">Real</div>
                      <div className="font-bold text-slate-900">{preview.reconciliation.grandTotalSummary.realQty.toLocaleString('fr-FR')}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Plan</div>
                      <div className="font-semibold text-slate-700">{preview.reconciliation.grandTotalSummary.planQty.toLocaleString('fr-FR')}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Repair</div>
                      <div className="font-semibold text-amber-700">{preview.reconciliation.grandTotalSummary.repairQty.toLocaleString('fr-FR')}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Total Lignes</div>
              <div className="text-lg font-bold font-mono-tabular">{preview.summary.totalRows}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Valides</div>
              <div className="text-lg font-bold font-mono-tabular text-emerald-700">{preview.summary.validRows}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">TotalDay / Total</div>
              <div className="text-lg font-bold font-mono-tabular text-indigo-700">{preview.summary.summaryRows}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Doublons Ignorés</div>
              <div className="text-lg font-bold font-mono-tabular text-slate-600">{preview.summary.duplicateRows}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Conflits</div>
              <div className="text-lg font-bold font-mono-tabular text-amber-700">{preview.summary.conflictRows}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Modèles Inconnus</div>
              <div className="text-lg font-bold font-mono-tabular text-[#0056B3]">{preview.summary.unknownModelRows}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Invalides</div>
              <div className="text-lg font-bold font-mono-tabular text-red-600">{preview.summary.invalidRows}</div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={allowUnmappedModels}
                    onChange={(e) => setAllowUnmappedModels(e.target.checked)}
                  />
                  <span>
                    Importer quand même les codes MES non mappés (alerte active jusqu’au mapping dans Modèles & Kits)
                  </span>
                </label>

                <div className="inline-flex border border-slate-200 rounded-md overflow-hidden text-xs">
                  {(
                    [
                      ['ALL', 'Toutes'],
                      ['PRODUCTION', 'Production'],
                      ['SUMMARY', 'TotalDay / Total'],
                      ['ISSUES', 'Anomalies / Conflits'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setRowFilter(val)}
                      className={`px-2.5 py-1 font-medium ${
                        rowFilter === val
                          ? 'bg-[#0B1E3D] text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep('mapping')}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md"
                >
                  Modifier le mapping
                </button>
                <button
                  type="button"
                  disabled={busy || unresolvedConflicts > 0}
                  onClick={() => void handleConfirmImport()}
                  className="px-4 py-1.5 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md disabled:opacity-50"
                >
                  {unresolvedConflicts > 0
                    ? `Résoudre ${unresolvedConflicts} conflit(s) requis`
                    : busy
                      ? 'Enregistrement…'
                      : 'Confirmer l’Importation'}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold z-10">
                  <tr>
                    <th className="py-2 px-2.5">Excel #</th>
                    <th className="py-2 px-2.5">NO.</th>
                    <th className="py-2 px-2.5">Line</th>
                    <th className="py-2 px-2.5">Sub Line → Norm.</th>
                    <th className="py-2 px-2.5">Site Name</th>
                    <th className="py-2 px-2.5">Work Date</th>
                    <th className="py-2 px-2.5">Classes</th>
                    <th className="py-2 px-2.5">Model (Code MES)</th>
                    <th className="py-2 px-2.5">Model Type</th>
                    <th className="py-2 px-2.5">Brand</th>
                    <th className="py-2 px-2.5 text-right">Takt(S)</th>
                    <th className="py-2 px-2.5 text-right">Real(S)</th>
                    <th className="py-2 px-2.5 text-right">Real QTY</th>
                    <th className="py-2 px-2.5 text-right">Plan Qty</th>
                    <th className="py-2 px-2.5 text-right">Repair QTY</th>
                    <th className="py-2 px-2.5">Create User</th>
                    <th className="py-2 px-2.5">Create Date</th>
                    <th className="py-2 px-2.5">Statut / Décision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPreviewRows.map((r) => {
                    const isSummary = r.recordType !== 'PRODUCTION';
                    return (
                      <tr
                        key={r.id}
                        className={
                          isSummary
                            ? 'bg-indigo-50/40 font-medium'
                            : 'hover:bg-slate-50/70'
                        }
                      >
                        <td className="py-2 px-2.5 font-mono-tabular text-slate-500">#{r.rowIndex}</td>
                        <td className="py-2 px-2.5 font-mono-tabular text-slate-600">{r.no || '—'}</td>
                        <td className="py-2 px-2.5 font-mono-tabular text-slate-600">{r.rawLine || '—'}</td>
                        <td className="py-2 px-2.5 font-mono-tabular">
                          {isSummary ? (
                            <span className="text-indigo-800 font-semibold">
                              {r.recordType === 'TOTAL_DAY' ? 'TotalDay' : 'Total'}
                            </span>
                          ) : (
                            <>
                              {r.rawLineSub || '—'} →{' '}
                              <span className="font-semibold text-[#0B1E3D]">
                                {r.normalizedLineCode ?? 'Inconnue'}
                              </span>
                            </>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-slate-700">{r.siteName || '—'}</td>
                        <td className="py-2 px-2.5 font-mono-tabular">{r.workDate || '—'}</td>
                        <td className="py-2 px-2.5 text-slate-700">{r.classesName || '—'}</td>
                        <td className="py-2 px-2.5 font-mono-tabular font-medium">{r.rawMesModel || '—'}</td>
                        <td className="py-2 px-2.5 font-mono-tabular text-slate-600">{r.modelTypeValue || '—'}</td>
                        <td className="py-2 px-2.5 text-slate-700">{r.rawBrand || '—'}</td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-slate-600">{r.taktQty || '—'}</td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-slate-600">{r.realTake || '—'}</td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular font-semibold">{r.realQty}</td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular">{r.planQty}</td>
                        <td className="py-2 px-2.5 text-right font-mono-tabular text-amber-700">{r.repairQty}</td>
                        <td className="py-2 px-2.5 text-slate-600">{r.createUser || '—'}</td>
                        <td className="py-2 px-2.5 font-mono-tabular text-slate-600">{r.createDate || '—'}</td>
                        <td className="py-2 px-2.5 whitespace-normal min-w-[240px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                r.status === 'VALID'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : r.status === 'SUMMARY_TOTAL_DAY' || r.status === 'SUMMARY_TOTAL'
                                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                    : r.status === 'CONFLICT'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : r.status === 'INVALID'
                                        ? 'bg-red-50 text-red-700 border-red-200'
                                        : r.status === 'UNKNOWN_MODEL'
                                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                                          : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {r.status}
                            </span>
                            {r.status === 'CONFLICT' && (
                              <select
                                value={conflictResolutions[r.id] ?? ''}
                                onChange={(e) =>
                                  setConflictResolutions((prev) => ({
                                    ...prev,
                                    [r.id]: e.target.value as 'ADD' | 'REPLACE' | 'IGNORE',
                                  }))
                                }
                                className="px-2 py-1 text-xs border border-amber-300 rounded bg-white font-medium"
                              >
                                <option value="">Choisir action…</option>
                                <option value="ADD">ADD (Ajouter au cumul {r.existingRecord?.realQty ?? 0})</option>
                                <option value="REPLACE">REPLACE (Remplacer {r.existingRecord?.realQty ?? 0})</option>
                                <option value="IGNORE">IGNORE (Conserver l’existant)</option>
                              </select>
                            )}
                          </div>
                          {r.errorMessage && (
                            <div className="text-[11px] text-slate-500 mt-0.5">{r.errorMessage}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: RESULT */}
      {step === 'result' && confirmResult && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="w-5 h-5" />
            <h3 className="text-base font-semibold">
              Import {confirmResult.importRef} terminé avec succès
            </h3>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
            <div className="p-3 bg-slate-50 rounded border border-slate-200">
              <div className="text-slate-500">Total</div>
              <div className="font-mono-tabular font-bold text-base">{confirmResult.totalRows}</div>
            </div>
            <div className="p-3 bg-emerald-50 rounded border border-emerald-200">
              <div className="text-emerald-700">Importées</div>
              <div className="font-mono-tabular font-bold text-base text-emerald-800">{confirmResult.importedRows}</div>
            </div>
            <div className="p-3 bg-slate-50 rounded border border-slate-200">
              <div className="text-slate-500">Doublons</div>
              <div className="font-mono-tabular font-bold text-base">{confirmResult.duplicateRows}</div>
            </div>
            <div className="p-3 bg-amber-50 rounded border border-amber-200">
              <div className="text-amber-700">Conflits traités</div>
              <div className="font-mono-tabular font-bold text-base text-amber-800">{confirmResult.conflictRows}</div>
            </div>
            <div className="p-3 bg-sky-50 rounded border border-sky-200">
              <div className="text-sky-700">Modèles Inconnus</div>
              <div className="font-mono-tabular font-bold text-base text-sky-800">{confirmResult.unknownModelRows}</div>
            </div>
            <div className="p-3 bg-red-50 rounded border border-red-200">
              <div className="text-red-700">Rejetées</div>
              <div className="font-mono-tabular font-bold text-base text-red-800">{confirmResult.rejectedRows}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() =>
                void downloadFile(
                  `/api/mes/imports/${confirmResult.id}/error-report`,
                  `rapport_${confirmResult.importRef}.xlsx`,
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Télécharger Rapport Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('upload');
                setPreview(null);
                setFile(null);
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md"
            >
              Nouvel Import MES
            </button>
          </div>
        </div>
      )}

      {/* IMPORT HISTORY TABLE */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Historique des Imports MES</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-2.5 px-4">Référence</th>
                <th className="py-2.5 px-4">Fichier</th>
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Opérateur</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                <th className="py-2.5 px-4 text-right">Importées</th>
                <th className="py-2.5 px-4 text-right">Doublons</th>
                <th className="py-2.5 px-4 text-right">Conflits</th>
                <th className="py-2.5 px-4 text-right">Rejetées</th>
                <th className="py-2.5 px-4 text-right">Rapport</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-slate-500">
                    Aucun import MES effectué pour le moment.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0B1E3D]">{h.importRef}</td>
                    <td className="py-2.5 px-4 text-slate-800">{h.filename}</td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-600">
                      {new Date(h.createdAt).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{h.importedByUsername}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{h.totalRows}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-emerald-700">{h.importedRows}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{h.duplicateRows}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-amber-700">{h.conflictRows}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular text-red-600">{h.rejectedRows}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          void downloadFile(
                            `/api/mes/imports/${h.id}/error-report`,
                            `rapport_${h.importRef}.xlsx`,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                      >
                        <Download className="w-3 h-3" />
                        <span>.xlsx</span>
                      </button>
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
