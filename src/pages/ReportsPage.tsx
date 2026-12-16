import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { authFetch } from '../lib/firebase.ts';
import type { ProductionLine } from '../types/erp.ts';

const REPORT_TYPES = [
  { id: 'daily-production', label: '1. Rapport de Production Journalière' },
  { id: 'monthly-production', label: '2. Rapport de Production Mensuelle' },
  { id: 'by-model', label: '3. Production par Modèle' },
  { id: 'by-line', label: '4. Production par Ligne' },
  { id: 'plan-vs-actual', label: '5. Plan vs Réalisation' },
  { id: 'rest-kit', label: '6. État de Stock Rest Kit CLIM' },
  { id: 'arrivals-history', label: '7. Historique des Arrivages' },
  { id: 'mes-imports', label: '8. Rapport des Imports MES' },
  { id: 'repair-monitoring', label: '9. Suivi Qualité & Repair QTY' },
  { id: 'audit-trail', label: '10. Rapport d’Audit Opérationnel' },
];

export const ReportsPage: React.FC = () => {
  const [selectedReport, setSelectedReport] = useState('daily-production');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [lineId, setLineId] = useState('');
  const [lines, setLines] = useState<ProductionLine[]>([]);
  const [title, setTitle] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: selectedReport });
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (lineId) qs.set('lineId', lineId);

      const res = await authFetch(`/api/reports/data?${qs.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setTitle(json.title ?? '');
        setRows(json.rows ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedReport, startDate, endDate, lineId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  useEffect(() => {
    authFetch('/api/master-data')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.productionLines) setLines(j.productionLines);
      })
      .catch(() => undefined);
  }, []);

  const handleExport = async (format: 'xlsx' | 'csv') => {
    const qs = new URLSearchParams({ type: selectedReport, format });
    if (startDate) qs.set('startDate', startDate);
    if (endDate) qs.set('endDate', endDate);
    if (lineId) qs.set('lineId', lineId);

    const res = await authFetch(`/api/reports/export?${qs.toString()}`);
    if (!res.ok) return;
    const blob = await res.blob();
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = `condor_${selectedReport}.${format}`;
    a.click();
    URL.revokeObjectURL(u);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFillColor(11, 30, 61);
    doc.rect(0, 0, doc.internal.pageSize.getWidth(), 22, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.text('CONDOR ELECTRONICS — CONDOR PRODUCTION MANAGER', 14, 10);
    doc.setFontSize(9);
    doc.text(`${title} · Édité le ${new Date().toLocaleDateString('fr-FR')}`, 14, 17);

    const cols = rows.length ? Object.keys(rows[0]) : ['Information'];
    const body = rows.length
      ? rows.map((r) => cols.map((c) => String(r[c] ?? '')))
      : [['Aucune donnée pour les filtres sélectionnés']];

    autoTable(doc, {
      startY: 28,
      head: [cols],
      body,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [0, 86, 179] },
    });

    doc.save(`condor_${selectedReport}.pdf`);
  };

  const columns = rows.length ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Centre de Rapports & Exports Condor</h2>
            <p className="text-xs text-slate-500">10 rapports opérationnels exportables en Excel (.xlsx), CSV et PDF.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void handleExport('xlsx')} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>
            <button type="button" onClick={() => void handleExport('csv')} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 bg-white hover:bg-slate-50">
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button type="button" onClick={handleExportPdf} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#0056B3] text-white hover:bg-[#004494]">
              <FileText className="w-3.5 h-3.5" />
              <span>PDF Condor</span>
            </button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#0B1E3D] text-white hover:bg-[#162f59]">
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimer</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Rapport</label>
            <select value={selectedReport} onChange={(e) => setSelectedReport(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
              {REPORT_TYPES.map((rt) => (
                <option key={rt.id} value={rt.id}>{rt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Du</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Au</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Ligne</label>
            <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white">
              <option value="">Toutes lignes</option>
              {lines.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <span className="text-xs text-slate-500 font-mono-tabular">{rows.length} ligne(s)</span>
        </div>
        <div className="overflow-x-auto max-h-[540px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
              <tr>
                {columns.map((c, idx) => (
                  <th key={`${c}-${idx}`} className="py-2.5 px-4 whitespace-nowrap">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">Génération du rapport…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">Aucune donnée pour ces filtres.</td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    {columns.map((c, cIdx) => (
                      <td key={`${c}-${cIdx}`} className="py-2 px-4 font-mono-tabular whitespace-nowrap">
                        {String(r[c] ?? '')}
                      </td>
                    ))}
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
