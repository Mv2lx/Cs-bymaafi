import { Router } from 'express';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { db } from '../db/index.ts';
import {
  auditLogs,
  kits,
  mesImportRows,
  mesImports,
  productionLines,
  productionRecords,
  shipmentDetails,
  shipments,
} from '../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import {
  buildSampleMesWorkbookBuffer,
  buildSampleShipmentWorkbookBuffer,
  loadDemoDataset,
} from '../services/demoDataService.ts';
import { getKitInventorySummary, getKitLedger } from '../services/inventoryEngine.ts';
import {
  confirmMesImport,
  generateImportErrorReportBuffer,
  getMesImportHistory,
  previewMesFile,
} from '../services/mesImportEngine.ts';
import { autoDetectMesColumns, parseSpreadsheetBuffer, validateDetectedMesColumns } from '../services/mesParser.ts';

export const mesAndReportsRoutes = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

// 1. MES IMPORT WORKFLOW
mesAndReportsRoutes.post(
  '/mes/inspect',
  requireAuth,
  requirePermission('mes.import'),
  upload.single('file'),
  async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Veuillez sélectionner un fichier Excel (.xlsx, .xls) ou CSV.' });
        return;
      }
      const { sheetName, sheetNames, headerRowNumber, mergedCellCount, headers, rows } =
        parseSpreadsheetBuffer(req.file.buffer);
      if (!headers.length) {
        res.status(400).json({ error: 'Aucune colonne détectée dans le fichier.' });
        return;
      }
      const detectedMapping = autoDetectMesColumns(headers);
      const { missingRequired, missingOptional } = validateDetectedMesColumns(headers, detectedMapping);
      res.json({
        filename: req.file.originalname,
        sheetName,
        sheetNames,
        headerRowNumber,
        mergedCellCount,
        totalRows: rows.length,
        headers,
        detectedMapping,
        missingRequiredColumns: missingRequired,
        missingOptionalColumns: missingOptional,
        sampleRows: rows.slice(0, 5),
      });
    } catch (error) {
      console.error('MES inspect error:', error);
      res.status(400).json({ error: 'Fichier MES illisible ou format non pris en charge.' });
    }
  },
);

mesAndReportsRoutes.post(
  '/mes/preview',
  requireAuth,
  requirePermission('mes.import'),
  upload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Fichier MES manquant.' });
        return;
      }
      const mappingRaw = req.body.columnMapping;
      const columnMapping = typeof mappingRaw === 'string' ? JSON.parse(mappingRaw) : mappingRaw;
      if (
        !(columnMapping?.lineSub || columnMapping?.line) ||
        !columnMapping?.workDate ||
        !columnMapping?.model ||
        !columnMapping?.realQty
      ) {
        res.status(400).json({
          error:
            'Mapping des colonnes obligatoires incomplet (Sub Line / Line, Work Date, Model, Real Production QTY).',
        });
        return;
      }
      if (!columnMapping.lineSub && columnMapping.line) {
        columnMapping.lineSub = columnMapping.line;
      }

      const preview = await previewMesFile({
        buffer: req.file.buffer,
        filename: req.file.originalname,
        columnMapping,
        user: req.authUser!,
      });

      res.json(preview);
    } catch (error) {
      console.error('MES preview error:', error);
      const msg = error instanceof Error ? error.message : 'Erreur lors de la prévisualisation MES.';
      res.status(400).json({ error: msg });
    }
  },
);

mesAndReportsRoutes.post('/mes/confirm', requireAuth, requirePermission('mes.import'), async (req: AuthRequest, res) => {
  try {
    const importId = Number(req.body.importId);
    const allowUnmappedModels = Boolean(req.body.allowUnmappedModels);
    const conflictResolutions = req.body.conflictResolutions ?? {};
    if (!Number.isFinite(importId)) {
      res.status(400).json({ error: 'Identifiant d’import invalide.' });
      return;
    }

    const result = await confirmMesImport({
      importId,
      allowUnmappedModels,
      conflictResolutions,
      user: req.authUser!,
    });

    res.json(result);
  } catch (error) {
    console.error('MES confirm error:', error);
    const msg = error instanceof Error ? error.message : 'Erreur lors de la confirmation de l’import MES.';
    res.status(400).json({ error: msg });
  }
});

mesAndReportsRoutes.get('/mes/history', requireAuth, requirePermission('mes.import'), async (_req, res) => {
  try {
    const history = await getMesImportHistory();
    res.json({ imports: history });
  } catch (error) {
    console.error('MES history error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement de l’historique des imports.' });
  }
});

mesAndReportsRoutes.get('/mes/imports/:id/rows', requireAuth, requirePermission('mes.import'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db
      .select()
      .from(mesImportRows)
      .where(eq(mesImportRows.importId, id))
      .orderBy(mesImportRows.rowIndex);
    res.json({ rows });
  } catch (error) {
    console.error('MES import rows error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des lignes d’import.' });
  }
});

mesAndReportsRoutes.get('/mes/imports/:id/error-report', requireAuth, requirePermission('mes.import'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { filename, buffer } = await generateImportErrorReportBuffer(id);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (error) {
    console.error('Error report download failed:', error);
    res.status(404).json({ error: 'Rapport introuvable.' });
  }
});

// 2. REST KIT CLIM INVENTORY & LEDGER
mesAndReportsRoutes.get('/kits/summary', requireAuth, requirePermission('kits.view'), async (req, res) => {
  try {
    const brandId = req.query.brandId ? Number(req.query.brandId) : undefined;
    const variant = typeof req.query.variant === 'string' ? req.query.variant : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const stockState = typeof req.query.stockState === 'string' ? req.query.stockState : undefined;

    const rows = await getKitInventorySummary({ brandId, variant, search, stockState });
    res.json({ kits: rows });
  } catch (error) {
    console.error('Kit summary error:', error);
    res.status(500).json({ error: 'Erreur lors du calcul de l’état Rest Kit CLIM.' });
  }
});

mesAndReportsRoutes.get('/kits/ledger', requireAuth, requirePermission('kits.view'), async (req, res) => {
  try {
    const kitId = req.query.kitId ? Number(req.query.kitId) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 150;
    const offset = req.query.offset ? Number(req.query.offset) : 0;

    const entries = await getKitLedger({ kitId, limit, offset });
    res.json({ entries });
  } catch (error) {
    console.error('Kit ledger error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement du grand livre Kit.' });
  }
});

// 3. REPORTS & EXPORT CENTER (10 reports in XLSX, CSV, or structured JSON for PDF)
async function buildReportDataset(reportType: string, filters: { startDate?: string; endDate?: string; lineId?: number }) {
  const prodConds = [];
  if (filters.startDate) prodConds.push(gte(productionRecords.workDate, filters.startDate));
  if (filters.endDate) prodConds.push(lte(productionRecords.workDate, filters.endDate));
  if (filters.lineId && Number.isFinite(filters.lineId)) prodConds.push(eq(productionRecords.productionLineId, filters.lineId));

  switch (reportType) {
    case 'daily-production': {
      const rows = await db
        .select({
          Date: productionRecords.workDate,
          Ligne: productionLines.code,
          'Code MES': productionRecords.rawMesCode,
          Marque: productionRecords.brandName,
          'Plan Qty': productionRecords.planQty,
          'Real QTY': productionRecords.realQty,
          'Repair QTY': productionRecords.repairQty,
        })
        .from(productionRecords)
        .leftJoin(productionLines, eq(productionRecords.productionLineId, productionLines.id))
        .where(prodConds.length ? and(...prodConds) : undefined)
        .orderBy(desc(productionRecords.workDate));
      return {
        title: 'Rapport de Production Journalière',
        rows: rows.map((r) => ({
          ...r,
          Écart: r['Real QTY'] - r['Plan Qty'],
          'Taux (%)': r['Plan Qty'] > 0 ? Number(((r['Real QTY'] / r['Plan Qty']) * 100).toFixed(1)) : 0,
        })),
      };
    }

    case 'monthly-production': {
      const rows = await db
        .select({
          workDate: productionRecords.workDate,
          planQty: productionRecords.planQty,
          realQty: productionRecords.realQty,
          repairQty: productionRecords.repairQty,
        })
        .from(productionRecords)
        .where(prodConds.length ? and(...prodConds) : undefined);

      const map = new Map<string, { Mois: string; 'Plan Qty': number; 'Real QTY': number; 'Repair QTY': number }>();
      for (const r of rows) {
        const m = r.workDate.slice(0, 7);
        const cur = map.get(m) ?? { Mois: m, 'Plan Qty': 0, 'Real QTY': 0, 'Repair QTY': 0 };
        cur['Plan Qty'] += r.planQty;
        cur['Real QTY'] += r.realQty;
        cur['Repair QTY'] += r.repairQty;
        map.set(m, cur);
      }
      return {
        title: 'Rapport de Production Mensuelle',
        rows: Array.from(map.values())
          .sort((a, b) => b.Mois.localeCompare(a.Mois))
          .map((m) => ({
            ...m,
            Écart: m['Real QTY'] - m['Plan Qty'],
            'Taux (%)': m['Plan Qty'] > 0 ? Number(((m['Real QTY'] / m['Plan Qty']) * 100).toFixed(1)) : 0,
          })),
      };
    }

    case 'by-model': {
      const rows = await db
        .select({
          'Code MES': productionRecords.rawMesCode,
          Marque: productionRecords.brandName,
          'Plan Qty': sql<number>`sum(${productionRecords.planQty})::int`,
          'Real QTY': sql<number>`sum(${productionRecords.realQty})::int`,
          'Repair QTY': sql<number>`sum(${productionRecords.repairQty})::int`,
        })
        .from(productionRecords)
        .where(prodConds.length ? and(...prodConds) : undefined)
        .groupBy(productionRecords.rawMesCode, productionRecords.brandName)
        .orderBy(desc(sql`sum(${productionRecords.realQty})`));
      return {
        title: 'Rapport de Production par Modèle',
        rows: rows.map((r) => ({
          ...r,
          Écart: r['Real QTY'] - r['Plan Qty'],
          'Taux (%)': r['Plan Qty'] > 0 ? Number(((r['Real QTY'] / r['Plan Qty']) * 100).toFixed(1)) : 0,
        })),
      };
    }

    case 'by-line': {
      const rows = await db
        .select({
          Ligne: productionLines.code,
          Libellé: productionLines.name,
          'Plan Qty': sql<number>`coalesce(sum(${productionRecords.planQty}), 0)::int`,
          'Real QTY': sql<number>`coalesce(sum(${productionRecords.realQty}), 0)::int`,
          'Repair QTY': sql<number>`coalesce(sum(${productionRecords.repairQty}), 0)::int`,
        })
        .from(productionLines)
        .leftJoin(
          productionRecords,
          prodConds.length
            ? and(eq(productionLines.id, productionRecords.productionLineId), ...prodConds)
            : eq(productionLines.id, productionRecords.productionLineId),
        )
        .groupBy(productionLines.id, productionLines.code, productionLines.name)
        .orderBy(productionLines.code);
      return {
        title: 'Rapport de Production par Ligne',
        rows: rows.map((r) => ({
          ...r,
          Écart: r['Real QTY'] - r['Plan Qty'],
          'Taux (%)': r['Plan Qty'] > 0 ? Number(((r['Real QTY'] / r['Plan Qty']) * 100).toFixed(1)) : 0,
        })),
      };
    }

    case 'plan-vs-actual': {
      const rows = await db
        .select({
          Date: productionRecords.workDate,
          Ligne: productionLines.code,
          'Code MES': productionRecords.rawMesCode,
          'Plan Qty': productionRecords.planQty,
          'Real QTY': productionRecords.realQty,
        })
        .from(productionRecords)
        .leftJoin(productionLines, eq(productionRecords.productionLineId, productionLines.id))
        .where(prodConds.length ? and(...prodConds) : undefined)
        .orderBy(desc(productionRecords.workDate));
      return {
        title: 'Rapport Plan vs Réalisation',
        rows: rows.map((r) => ({
          ...r,
          Écart: r['Real QTY'] - r['Plan Qty'],
          'Taux (%)': r['Plan Qty'] > 0 ? Number(((r['Real QTY'] / r['Plan Qty']) * 100).toFixed(1)) : 0,
        })),
      };
    }

    case 'rest-kit': {
      const summary = await getKitInventorySummary();
      return {
        title: 'État de Rest Kit CLIM',
        rows: summary.map((k) => ({
          'Nom Kit': k.kitName,
          Variante: k.variant,
          Marque: k.brandName,
          'Total Arrivage': k.totalArrivage,
          'Total Production': k.totalProduction,
          'Rest Kit': k.restKit,
          'Seuil Min': k.minStockThreshold,
          État: k.stockState,
        })),
      };
    }

    case 'arrivals-history': {
      const shipConds = [];
      if (filters.startDate) shipConds.push(gte(shipments.arrivalDate, filters.startDate));
      if (filters.endDate) shipConds.push(lte(shipments.arrivalDate, filters.endDate));
      const rows = await db
        .select({
          Référence: shipments.shipmentRef,
          'Date Arrivage': shipments.arrivalDate,
          'N° BL': shipments.blNumber,
          'N° BC': shipments.bcNumber,
          Fournisseur: shipments.supplier,
          'Nom Kit': shipmentDetails.kitNameSnapshot,
          'Quantité Reçue': shipmentDetails.quantityReceived,
          Opérateur: shipments.createdByUsername,
        })
        .from(shipmentDetails)
        .innerJoin(shipments, eq(shipmentDetails.shipmentId, shipments.id))
        .where(shipConds.length ? and(...shipConds) : undefined)
        .orderBy(desc(shipments.arrivalDate));
      return { title: 'Historique des Arrivages', rows };
    }

    case 'mes-imports': {
      const rows = await db
        .select({
          Référence: mesImports.importRef,
          Fichier: mesImports.filename,
          Statut: mesImports.status,
          'Total Lignes': mesImports.totalRows,
          Importées: mesImports.importedRows,
          Doublons: mesImports.duplicateRows,
          Conflits: mesImports.conflictRows,
          Invalides: mesImports.invalidRows,
          'Modèles Inconnus': mesImports.unknownModelRows,
          Rejetées: mesImports.rejectedRows,
          Utilisateur: mesImports.importedByUsername,
        })
        .from(mesImports)
        .orderBy(desc(mesImports.id));
      return { title: 'Rapport des Imports MES', rows };
    }

    case 'repair-monitoring': {
      const rows = await db
        .select({
          Date: productionRecords.workDate,
          Ligne: productionLines.code,
          'Code MES': productionRecords.rawMesCode,
          'Real QTY': productionRecords.realQty,
          'Repair QTY': productionRecords.repairQty,
        })
        .from(productionRecords)
        .leftJoin(productionLines, eq(productionRecords.productionLineId, productionLines.id))
        .where(prodConds.length ? and(...prodConds) : undefined)
        .orderBy(desc(productionRecords.workDate));
      return {
        title: 'Suivi Qualité & Repair QTY',
        rows: rows.map((r) => ({
          ...r,
          'Taux Repair (%)': r['Real QTY'] > 0 ? Number(((r['Repair QTY'] / r['Real QTY']) * 100).toFixed(2)) : 0,
        })),
      };
    }

    case 'audit-trail': {
      const rows = await db
        .select({
          Date: auditLogs.createdAt,
          Utilisateur: auditLogs.username,
          Opération: auditLogs.operationType,
          Entité: auditLogs.entityType,
          'ID Cible': auditLogs.entityId,
          Détails: auditLogs.details,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.id))
        .limit(500);
      return {
        title: 'Rapport d’Audit Opérationnel',
        rows: rows.map((r) => ({
          ...r,
          Date: r.Date ? new Date(r.Date).toISOString().replace('T', ' ').slice(0, 19) : '',
        })),
      };
    }

    default:
      throw new Error('Type de rapport inconnu.');
  }
}

mesAndReportsRoutes.get('/reports/data', requireAuth, requirePermission('reports.export'), async (req, res) => {
  try {
    const type = String(req.query.type ?? 'daily-production');
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : undefined;
    const lineId = req.query.lineId ? Number(req.query.lineId) : undefined;

    const dataset = await buildReportDataset(type, { startDate, endDate, lineId });
    res.json(dataset);
  } catch (error) {
    console.error('Report data error:', error);
    res.status(400).json({ error: 'Impossible de générer le rapport.' });
  }
});

mesAndReportsRoutes.get('/reports/export', requireAuth, requirePermission('reports.export'), async (req, res) => {
  try {
    const type = String(req.query.type ?? 'daily-production');
    const format = String(req.query.format ?? 'xlsx').toLowerCase();
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : undefined;
    const lineId = req.query.lineId ? Number(req.query.lineId) : undefined;

    const { title, rows } = await buildReportDataset(type, { startDate, endDate, lineId });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Message: 'Aucune donnée pour les filtres sélectionnés' }]);
    XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 30));

    if (format === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(ws);
      res.setHeader('Content-Disposition', `attachment; filename="condor_${type}.csv"`);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.send('\uFEFF' + csv);
      return;
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader('Content-Disposition', `attachment; filename="condor_${type}.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
  } catch (error) {
    console.error('Report export error:', error);
    res.status(400).json({ error: 'Erreur lors de l’export du rapport.' });
  }
});

// 4. SAMPLE TEMPLATES & EXPLICIT DEMO DATA LOADER
mesAndReportsRoutes.get('/samples/mes.xlsx', requireAuth, (_req, res) => {
  const buf = buildSampleMesWorkbookBuffer();
  res.setHeader('Content-Disposition', 'attachment; filename="exemple_export_mes_condor.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

mesAndReportsRoutes.get('/samples/shipments.xlsx', requireAuth, (_req, res) => {
  const buf = buildSampleShipmentWorkbookBuffer();
  res.setHeader('Content-Disposition', 'attachment; filename="exemple_arrivage_kits_condor.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

mesAndReportsRoutes.post('/admin/load-demo', requireAuth, requirePermission('settings.manage'), async (req: AuthRequest, res) => {
  try {
    const result = await loadDemoDataset(req.authUser!);
    res.json(result);
  } catch (error) {
    console.error('Load demo dataset error:', error);
    const msg = error instanceof Error ? error.message : 'Impossible de charger les données de démonstration.';
    res.status(400).json({ error: msg });
  }
});
