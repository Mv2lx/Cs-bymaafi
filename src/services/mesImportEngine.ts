import { and, desc, eq } from 'drizzle-orm';
import * as XLSX from 'xlsx';
import { db } from '../db/index.ts';
import {
  brands,
  lineAliases,
  mesImportRows,
  mesImports,
  mesModelMappings,
  productionLines,
  productionRecords,
} from '../db/schema.ts';
import type { AuthenticatedUser } from '../middleware/auth.ts';
import { writeAuditLog } from './auditService.ts';
import { applyInventoryDelta } from './inventoryEngine.ts';
import {
  classifyMesRowType,
  type MesColumnMapping,
  type MesRecordType,
  normalizeCreateDateText,
  normalizeLineToken,
  normalizeWorkDate,
  parseMesCodeAttributes,
  parseNonNegativeInt,
  parseOptionalNumberText,
  parseSpreadsheetBuffer,
  validateDetectedMesColumns,
} from './mesParser.ts';

export interface MesExtractedRowMeta {
  recordType: MesRecordType;
  no: string;
  line: string;
  subLine: string;
  siteName: string;
  classesName: string;
  taktQty: string;
  realTake: string;
  createUser: string;
  createDate: string;
  rawWorkDateText: string;
  reconcileDate: string;
  groupedWithRowIndex?: number;
}

export interface MesReconciliationDailyCheck {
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

export interface MesReconciliationSummary {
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
  dailyChecks: MesReconciliationDailyCheck[];
}

export interface PreviewMesImportResult {
  importId: number;
  importRef: string;
  filename: string;
  sheetName: string;
  headerRowNumber: number;
  mergedCellCount: number;
  sameFileImportedBefore: boolean;
  headers: string[];
  columnMapping: MesColumnMapping;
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
  reconciliation: MesReconciliationSummary;
  rows: Array<{
    id: number;
    rowIndex: number;
    recordType: MesRecordType;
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
    existingRecord: {
      id: number;
      realQty: number;
      planQty: number;
      repairQty: number;
    } | null;
    isModelMapped: boolean;
    mappedKitName: string | null;
  }>;
}

function readRowMeta(rawPayload: unknown): Partial<MesExtractedRowMeta> {
  if (!rawPayload || typeof rawPayload !== 'object') return {};
  const rec = rawPayload as Record<string, unknown>;
  const meta = rec.__mesMeta;
  if (!meta || typeof meta !== 'object') return {};
  return meta as Partial<MesExtractedRowMeta>;
}

export function computeMesReconciliation(
  rows: Array<{
    rowIndex: number;
    recordType: MesRecordType;
    workDate: string;
    realQty: number;
    planQty: number;
    repairQty: number;
    status: string;
    label?: string;
  }>,
): MesReconciliationSummary {
  const extractedProduction = { rowCount: 0, realQty: 0, planQty: 0, repairQty: 0 };
  const totalDaySummary = {
    rowCount: 0,
    realQty: 0,
    planQty: 0,
    repairQty: 0,
    matchesExtracted: null as boolean | null,
  };
  const grandTotalSummary = {
    rowCount: 0,
    realQty: 0,
    planQty: 0,
    repairQty: 0,
    matchesExtracted: null as boolean | null,
  };

  const byDate = new Map<string, { realQty: number; planQty: number; repairQty: number }>();
  let block = { realQty: 0, planQty: 0, repairQty: 0, count: 0, dates: new Set<string>() };
  const dailyChecks: MesReconciliationDailyCheck[] = [];

  for (const r of rows) {
    if (r.recordType === 'PRODUCTION') {
      if (r.status !== 'INVALID') {
        extractedProduction.rowCount++;
        extractedProduction.realQty += r.realQty;
        extractedProduction.planQty += r.planQty;
        extractedProduction.repairQty += r.repairQty;

        block.realQty += r.realQty;
        block.planQty += r.planQty;
        block.repairQty += r.repairQty;
        block.count++;
        if (/^\d{4}-\d{2}-\d{2}$/.test(r.workDate)) {
          block.dates.add(r.workDate);
          const cur = byDate.get(r.workDate) ?? { realQty: 0, planQty: 0, repairQty: 0 };
          cur.realQty += r.realQty;
          cur.planQty += r.planQty;
          cur.repairQty += r.repairQty;
          byDate.set(r.workDate, cur);
        }
      }
      continue;
    }

    if (r.recordType === 'TOTAL_DAY') {
      totalDaySummary.rowCount++;
      totalDaySummary.realQty += r.realQty;
      totalDaySummary.planQty += r.planQty;
      totalDaySummary.repairQty += r.repairQty;

      const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(r.workDate);
      const useDateLookup = isIsoDate && block.count === 0 && byDate.has(r.workDate);
      const expected = useDateLookup
        ? byDate.get(r.workDate)!
        : { realQty: block.realQty, planQty: block.planQty, repairQty: block.repairQty };

      const inferredDate = isIsoDate
        ? r.workDate
        : Array.from(block.dates).join(', ') || r.workDate || '';

      dailyChecks.push({
        rowIndex: r.rowIndex,
        label: r.label || 'TotalDay',
        workDate: inferredDate,
        extractedReal: expected.realQty,
        extractedPlan: expected.planQty,
        extractedRepair: expected.repairQty,
        summaryReal: r.realQty,
        summaryPlan: r.planQty,
        summaryRepair: r.repairQty,
        matches:
          expected.realQty === r.realQty &&
          expected.planQty === r.planQty &&
          expected.repairQty === r.repairQty,
      });

      block = { realQty: 0, planQty: 0, repairQty: 0, count: 0, dates: new Set<string>() };
      continue;
    }

    if (r.recordType === 'TOTAL') {
      grandTotalSummary.rowCount++;
      grandTotalSummary.realQty += r.realQty;
      grandTotalSummary.planQty += r.planQty;
      grandTotalSummary.repairQty += r.repairQty;
    }
  }

  if (totalDaySummary.rowCount > 0) {
    totalDaySummary.matchesExtracted =
      totalDaySummary.realQty === extractedProduction.realQty &&
      totalDaySummary.planQty === extractedProduction.planQty &&
      totalDaySummary.repairQty === extractedProduction.repairQty;
  }

  if (grandTotalSummary.rowCount > 0) {
    grandTotalSummary.matchesExtracted =
      grandTotalSummary.realQty === extractedProduction.realQty &&
      grandTotalSummary.planQty === extractedProduction.planQty &&
      grandTotalSummary.repairQty === extractedProduction.repairQty;
  }

  return {
    extractedProduction,
    totalDaySummary,
    grandTotalSummary,
    dailyChecks,
  };
}

export async function previewMesFile(params: {
  buffer: Buffer;
  filename: string;
  columnMapping: MesColumnMapping;
  user: AuthenticatedUser;
}): Promise<PreviewMesImportResult> {
  const {
    sheetName,
    headerRowNumber,
    headers,
    rows,
    rowNumbers,
    mergedCellCount,
    fileHash,
  } = parseSpreadsheetBuffer(params.buffer);

  if (!rows.length) {
    throw new Error('Le fichier MES est vide ou ne contient aucune ligne de données exploitable.');
  }

  // Validate required mapped columns exist in headers
  const missingMapped: string[] = [];
  if (!params.columnMapping.lineSub || !headers.includes(params.columnMapping.lineSub)) {
    missingMapped.push('Sub Line / Line Sub');
  }
  if (!params.columnMapping.workDate || !headers.includes(params.columnMapping.workDate)) {
    missingMapped.push('Work Date');
  }
  if (!params.columnMapping.model || !headers.includes(params.columnMapping.model)) {
    missingMapped.push('Model');
  }
  if (!params.columnMapping.realQty || !headers.includes(params.columnMapping.realQty)) {
    missingMapped.push('Real Production QTY');
  }
  if (missingMapped.length > 0) {
    throw new Error(
      `Colonnes obligatoires introuvables ou non mappées dans l’en-tête (ligne ${headerRowNumber}) : ${missingMapped.join(', ')}.`,
    );
  }

  const { missingOptional } = validateDetectedMesColumns(headers, params.columnMapping);

  // Check if identical file hash was already completed previously
  const previousFile = await db
    .select()
    .from(mesImports)
    .where(and(eq(mesImports.fileHash, fileHash), eq(mesImports.status, 'COMPLETED')))
    .limit(1);

  // Load lookup tables
  const allLines = await db.select().from(productionLines);
  const allAliases = await db.select().from(lineAliases);
  const lineById = new Map(allLines.map((l) => [l.id, l]));
  const lineIdByToken = new Map<string, number>();
  for (const l of allLines) {
    lineIdByToken.set(normalizeLineToken(l.code), l.id);
  }
  for (const a of allAliases) {
    lineIdByToken.set(normalizeLineToken(a.rawCode), a.productionLineId);
  }

  const allMappings = await db.select().from(mesModelMappings);
  const mappingByCode = new Map(allMappings.map((m) => [m.rawMesCode, m]));

  const allBrands = await db.select().from(brands);
  const brandByName = new Map(allBrands.map((b) => [b.name.toUpperCase(), b]));
  const brandByCode = new Map(allBrands.map((b) => [b.code.toUpperCase(), b]));

  const existingProductions = await db.select().from(productionRecords);
  const prodByKey = new Map<string, (typeof existingProductions)[number]>();
  for (const p of existingProductions) {
    prodByKey.set(`${p.workDate}::${p.rawMesCode}::${p.productionLineId}`, p);
  }

  const importRef = `IMP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

  const [importHeader] = await db
    .insert(mesImports)
    .values({
      importRef,
      filename: params.filename,
      fileHash,
      totalRows: rows.length,
      status: 'PREVIEW',
      columnMapping: params.columnMapping,
      matchingKey: ['workDate', 'rawMesCode', 'productionLineId'],
      importedById: params.user.id,
      importedByUsername: params.user.username,
    })
    .returning();

  interface PreparedRow {
    rowIndex: number;
    raw: Record<string, unknown>;
    recordType: MesRecordType;
    meta: MesExtractedRowMeta;
    rawLineSub: string;
    normalizedLineId: number | null;
    workDate: string;
    rawMesModel: string;
    modelTypeValue: string;
    rawBrand: string;
    realQty: number;
    planQty: number;
    repairQty: number;
    status: string;
    errors: string[];
    existingRecordId: number | null;
    businessKey: string | null;
  }

  const preparedRows: PreparedRow[] = [];
  let lastValidWorkDate = '';

  // Pass 1: Extract every row, classify PRODUCTION vs TOTAL_DAY vs TOTAL, validate fields, auto-register unmapped models
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const rowIndex = rowNumbers[i] ?? i + headerRowNumber + 1;
    const recordType = classifyMesRowType(raw, params.columnMapping);

    const rawNo = params.columnMapping.no ? String(raw[params.columnMapping.no] ?? '').trim() : '';
    const rawLine = params.columnMapping.line ? String(raw[params.columnMapping.line] ?? '').trim() : '';
    const rawSubLineCol = params.columnMapping.lineSub
      ? String(raw[params.columnMapping.lineSub] ?? '').trim()
      : '';
    const rawLineSub = rawSubLineCol || rawLine;
    const rawSiteName = params.columnMapping.siteName
      ? String(raw[params.columnMapping.siteName] ?? '').trim()
      : '';
    const rawWorkDate = raw[params.columnMapping.workDate];
    const rawClassesName = params.columnMapping.classesName
      ? String(raw[params.columnMapping.classesName] ?? '').trim()
      : '';
    const rawMesModel = String(raw[params.columnMapping.model] ?? '').trim();
    const modelTypeValue = params.columnMapping.modelTypeValue
      ? String(raw[params.columnMapping.modelTypeValue] ?? '').trim()
      : '';
    const rawBrand = params.columnMapping.brand
      ? String(raw[params.columnMapping.brand] ?? '').trim()
      : '';
    const taktQty = params.columnMapping.taktQty
      ? parseOptionalNumberText(raw[params.columnMapping.taktQty])
      : '';
    const realTake = params.columnMapping.realTake
      ? parseOptionalNumberText(raw[params.columnMapping.realTake])
      : '';
    const createUser = params.columnMapping.createUser
      ? String(raw[params.columnMapping.createUser] ?? '').trim()
      : '';
    const createDate = params.columnMapping.createDate
      ? normalizeCreateDateText(raw[params.columnMapping.createDate])
      : '';

    const realParsed = parseNonNegativeInt(raw[params.columnMapping.realQty], 0);
    const planParsed = params.columnMapping.planQty
      ? parseNonNegativeInt(raw[params.columnMapping.planQty], 0)
      : { value: 0, valid: true };
    const repairParsed = params.columnMapping.repairQty
      ? parseNonNegativeInt(raw[params.columnMapping.repairQty], 0)
      : { value: 0, valid: true };

    const normalizedDate = normalizeWorkDate(rawWorkDate);
    if (recordType === 'PRODUCTION' && normalizedDate) {
      lastValidWorkDate = normalizedDate;
    }

    const meta: MesExtractedRowMeta = {
      recordType,
      no: rawNo,
      line: rawLine,
      subLine: rawSubLineCol,
      siteName: rawSiteName,
      classesName: rawClassesName,
      taktQty,
      realTake,
      createUser,
      createDate,
      rawWorkDateText: String(rawWorkDate ?? '').trim(),
      reconcileDate: normalizedDate ?? (recordType === 'TOTAL_DAY' ? lastValidWorkDate : ''),
    };

    if (recordType === 'TOTAL_DAY' || recordType === 'TOTAL') {
      preparedRows.push({
        rowIndex,
        raw,
        recordType,
        meta,
        rawLineSub,
        normalizedLineId: rawLineSub ? (lineIdByToken.get(normalizeLineToken(rawLineSub)) ?? null) : null,
        workDate: normalizedDate ?? String(rawWorkDate ?? '').trim(),
        rawMesModel,
        modelTypeValue,
        rawBrand,
        realQty: realParsed.value,
        planQty: planParsed.value,
        repairQty: repairParsed.value,
        status: recordType === 'TOTAL_DAY' ? 'SUMMARY_TOTAL_DAY' : 'SUMMARY_TOTAL',
        errors: [
          recordType === 'TOTAL_DAY'
            ? 'Ligne récapitulative TotalDay conservée pour réconciliation (non comptée dans les quantités produites)'
            : 'Ligne récapitulative Total général conservée pour réconciliation (non comptée dans les quantités produites)',
        ],
        existingRecordId: null,
        businessKey: null,
      });
      continue;
    }

    const normalizedLineId = rawLineSub ? (lineIdByToken.get(normalizeLineToken(rawLineSub)) ?? null) : null;
    const errors: string[] = [];
    if (!normalizedDate) errors.push('Date invalide');
    if (!rawMesModel) errors.push('Code modèle MES manquant');
    if (!rawLineSub) errors.push('Ligne manquante');
    else if (!normalizedLineId) errors.push(`Ligne inconnue (${rawLineSub})`);
    if (!realParsed.valid) errors.push('Real QTY invalide');
    if (!planParsed.valid) errors.push('Plan QTY invalide');
    if (!repairParsed.valid) errors.push('Repair QTY invalide');

    if (errors.length === 0 && rawMesModel) {
      let mapping = mappingByCode.get(rawMesModel);
      if (!mapping) {
        const attrs = parseMesCodeAttributes(rawMesModel);
        const matchedBrand =
          brandByName.get(rawBrand.toUpperCase()) ??
          brandByCode.get(attrs.brandPrefix.toUpperCase());

        const [createdMapping] = await db
          .insert(mesModelMappings)
          .values({
            rawMesCode: rawMesModel,
            brandId: matchedBrand?.id ?? null,
            capacity: attrs.capacity,
            modelType: modelTypeValue || attrs.modelType,
            variant: attrs.variant,
            isMapped: false,
            notes: 'Détecté automatiquement lors de la prévisualisation MES',
            updatedById: params.user.id,
          })
          .onConflictDoNothing({ target: mesModelMappings.rawMesCode })
          .returning();

        if (createdMapping) {
          mapping = createdMapping;
          mappingByCode.set(rawMesModel, createdMapping);
        } else {
          const [refetched] = await db
            .select()
            .from(mesModelMappings)
            .where(eq(mesModelMappings.rawMesCode, rawMesModel));
          if (refetched) {
            mapping = refetched;
            mappingByCode.set(rawMesModel, refetched);
          }
        }
      }
    }

    const businessKey =
      errors.length === 0 && normalizedDate && normalizedLineId
        ? `${normalizedDate}::${rawMesModel}::${normalizedLineId}`
        : null;

    preparedRows.push({
      rowIndex,
      raw,
      recordType: 'PRODUCTION',
      meta,
      rawLineSub,
      normalizedLineId,
      workDate: normalizedDate ?? String(rawWorkDate ?? '').trim(),
      rawMesModel,
      modelTypeValue,
      rawBrand,
      realQty: realParsed.value,
      planQty: planParsed.value,
      repairQty: repairParsed.value,
      status: errors.length > 0 ? 'INVALID' : 'VALID',
      errors,
      existingRecordId: null,
      businessKey,
    });
  }

  // Pass 2: Group valid PRODUCTION rows by (workDate, rawMesCode, productionLineId)
  // so multiple shifts / Classes Name in the same file are ALL preserved in preview and aggregated cleanly.
  const groupsByKey = new Map<string, PreparedRow[]>();
  for (const row of preparedRows) {
    if (row.recordType === 'PRODUCTION' && row.businessKey) {
      const list = groupsByKey.get(row.businessKey) ?? [];
      list.push(row);
      groupsByKey.set(row.businessKey, list);
    }
  }

  let validCount = 0;
  let duplicateCount = 0;
  let conflictCount = 0;
  let invalidCount = 0;
  let unknownModelCount = 0;
  let productionRowsCount = 0;
  let summaryRowsCount = 0;

  for (const row of preparedRows) {
    if (row.recordType !== 'PRODUCTION') {
      summaryRowsCount++;
      continue;
    }
    productionRowsCount++;
    if (row.status === 'INVALID') {
      invalidCount++;
    }
  }

  for (const [key, group] of groupsByKey.entries()) {
    const first = group[0];
    const mapping = mappingByCode.get(first.rawMesModel);
    const isMapped = Boolean(mapping?.isMapped && mapping?.kitId);
    const existing = prodByKey.get(key);

    const groupReal = group.reduce((acc, r) => acc + r.realQty, 0);
    const groupPlan = group.reduce((acc, r) => acc + r.planQty, 0);
    const groupRepair = group.reduce((acc, r) => acc + r.repairQty, 0);

    if (existing) {
      if (
        existing.realQty === groupReal &&
        existing.planQty === groupPlan &&
        existing.repairQty === groupRepair
      ) {
        for (const r of group) {
          r.status = 'DUPLICATE';
          r.existingRecordId = existing.id;
          r.errors.push('Enregistrement identique déjà présent en base');
          duplicateCount++;
          if (!isMapped) unknownModelCount++;
        }
      } else {
        // Mark lead row as CONFLICT comparing aggregated file total vs DB; keep partner shift rows linked cleanly
        first.status = 'CONFLICT';
        first.existingRecordId = existing.id;
        conflictCount++;
        if (!isMapped) unknownModelCount++;
        first.errors.push(
          group.length > 1
            ? `Conflit cumulé (${group.length} lignes sur ${first.workDate}, ${first.rawMesModel}) : Existant=${existing.realQty} vs Fichier=${groupReal}`
            : `Conflit sur clé (${first.workDate}, ${first.rawMesModel}) : Existant=${existing.realQty} vs Fichier=${groupReal}`,
        );

        for (let idx = 1; idx < group.length; idx++) {
          const secondary = group[idx];
          secondary.existingRecordId = existing.id;
          secondary.meta.groupedWithRowIndex = first.rowIndex;
          if (!isMapped) {
            secondary.status = 'UNKNOWN_MODEL';
            unknownModelCount++;
          } else {
            secondary.status = 'VALID';
            validCount++;
          }
          secondary.errors.push(
            `Regroupée avec la ligne #${first.rowIndex} pour résolution du conflit journalier`,
          );
        }
      }
    } else {
      for (let idx = 0; idx < group.length; idx++) {
        const r = group[idx];
        if (idx > 0) {
          r.meta.groupedWithRowIndex = first.rowIndex;
          r.errors.push(
            `Cumulée avec la ligne #${first.rowIndex} (même clé ${first.workDate} / ${first.rawMesModel})`,
          );
        }
        if (!isMapped) {
          r.status = 'UNKNOWN_MODEL';
          unknownModelCount++;
          r.errors.push('Code MES non mappé à un Kit CLIM (mapping requis pour le stock)');
        } else {
          r.status = 'VALID';
          validCount++;
        }
      }
    }
  }

  const rowValuesToInsert: Array<typeof mesImportRows.$inferInsert> = preparedRows.map((p) => {
    const payload: Record<string, unknown> = { ...p.raw, __mesMeta: p.meta };
    return {
      importId: importHeader.id,
      rowIndex: p.rowIndex,
      rawLineSub: p.rawLineSub,
      normalizedLineId: p.normalizedLineId,
      workDate: p.workDate,
      rawMesModel: p.rawMesModel,
      modelTypeValue: p.modelTypeValue,
      rawBrand: p.rawBrand,
      realQty: p.realQty,
      planQty: p.planQty,
      repairQty: p.repairQty,
      status: p.status,
      errorMessage: p.errors.join(' ; '),
      existingRecordId: p.existingRecordId,
      rawPayload: payload,
    };
  });

  const insertedRows = await db.insert(mesImportRows).values(rowValuesToInsert).returning();

  await db
    .update(mesImports)
    .set({
      duplicateRows: duplicateCount,
      conflictRows: conflictCount,
      invalidRows: invalidCount,
      unknownModelRows: unknownModelCount,
    })
    .where(eq(mesImports.id, importHeader.id));

  const previewRows: PreviewMesImportResult['rows'] = insertedRows.map((r) => {
    const meta = readRowMeta(r.rawPayload);
    const existing = r.existingRecordId
      ? existingProductions.find((p) => p.id === r.existingRecordId) ?? null
      : null;
    const mapping = r.rawMesModel ? mappingByCode.get(r.rawMesModel) : undefined;
    const normLine = r.normalizedLineId ? lineById.get(r.normalizedLineId) : undefined;

    return {
      id: r.id,
      rowIndex: r.rowIndex,
      recordType: meta.recordType ?? 'PRODUCTION',
      no: meta.no ?? '',
      rawLine: meta.line ?? '',
      rawLineSub: meta.subLine ?? r.rawLineSub ?? '',
      normalizedLineCode: normLine?.code ?? null,
      siteName: meta.siteName ?? '',
      workDate: r.workDate ?? '',
      classesName: meta.classesName ?? '',
      rawMesModel: r.rawMesModel ?? '',
      modelTypeValue: r.modelTypeValue ?? '',
      rawBrand: r.rawBrand ?? '',
      taktQty: meta.taktQty ?? '',
      realTake: meta.realTake ?? '',
      realQty: r.realQty,
      planQty: r.planQty,
      repairQty: r.repairQty,
      createUser: meta.createUser ?? '',
      createDate: meta.createDate ?? '',
      status: r.status,
      errorMessage: r.errorMessage ?? '',
      existingRecord: existing
        ? {
            id: existing.id,
            realQty: existing.realQty,
            planQty: existing.planQty,
            repairQty: existing.repairQty,
          }
        : null,
      isModelMapped: Boolean(mapping?.isMapped && mapping?.kitId),
      mappedKitName: null,
    };
  });

  const reconciliation = computeMesReconciliation(
    previewRows.map((r) => ({
      rowIndex: r.rowIndex,
      recordType: r.recordType,
      workDate: r.workDate,
      realQty: r.realQty,
      planQty: r.planQty,
      repairQty: r.repairQty,
      status: r.status,
      label: r.recordType === 'TOTAL_DAY' ? 'TotalDay' : r.recordType === 'TOTAL' ? 'Total' : undefined,
    })),
  );

  return {
    importId: importHeader.id,
    importRef,
    filename: params.filename,
    sheetName,
    headerRowNumber,
    mergedCellCount,
    sameFileImportedBefore: previousFile.length > 0,
    headers,
    columnMapping: params.columnMapping,
    missingExpectedColumns: missingOptional,
    summary: {
      totalRows: rows.length,
      productionRows: productionRowsCount,
      summaryRows: summaryRowsCount,
      validRows: validCount,
      duplicateRows: duplicateCount,
      conflictRows: conflictCount,
      invalidRows: invalidCount,
      unknownModelRows: unknownModelCount,
    },
    reconciliation,
    rows: previewRows,
  };
}

export interface ConfirmMesImportInput {
  importId: number;
  allowUnmappedModels: boolean;
  conflictResolutions: Record<number, 'ADD' | 'REPLACE' | 'IGNORE'>;
  user: AuthenticatedUser;
}

export async function confirmMesImport(input: ConfirmMesImportInput) {
  const [importHeader] = await db
    .select()
    .from(mesImports)
    .where(eq(mesImports.id, input.importId));

  if (!importHeader) {
    throw new Error('Session d’import MES introuvable.');
  }
  if (importHeader.status === 'COMPLETED') {
    throw new Error('Cet import MES a déjà été confirmé et verrouillé.');
  }

  const rows = await db
    .select()
    .from(mesImportRows)
    .where(eq(mesImportRows.importId, input.importId))
    .orderBy(mesImportRows.rowIndex);

  // Verify every CONFLICT row has an explicit decision
  for (const row of rows) {
    if (row.status === 'CONFLICT') {
      const decision = input.conflictResolutions[row.id];
      if (!decision || !['ADD', 'REPLACE', 'IGNORE'].includes(decision)) {
        throw new Error(
          `Décision explicite requise pour le conflit ligne ${row.rowIndex} (${row.rawMesModel}).`,
        );
      }
    }
  }

  // Re-load current mappings in case user mapped unknown models during preview
  const allMappings = await db.select().from(mesModelMappings);
  const mappingByCode = new Map(allMappings.map((m) => [m.rawMesCode, m]));
  const allBrands = await db.select().from(brands);
  const brandByName = new Map(allBrands.map((b) => [b.name.toUpperCase(), b]));

  let importedRows = 0;
  let duplicateRows = 0;
  let conflictRows = 0;
  let invalidRows = 0;
  let unknownModelRows = 0;
  let rejectedRows = 0;

  await db.transaction(async (tx) => {
    const actionableGroups = new Map<string, typeof rows>();
    const groupOrder: string[] = [];

    for (const row of rows) {
      const meta = readRowMeta(row.rawPayload);

      // Preserve TotalDay & Total summary rows for reconciliation without importing as production
      if (
        meta.recordType === 'TOTAL_DAY' ||
        meta.recordType === 'TOTAL' ||
        row.status === 'SUMMARY_TOTAL_DAY' ||
        row.status === 'SUMMARY_TOTAL'
      ) {
        continue;
      }

      if (row.status === 'INVALID') {
        invalidRows++;
        rejectedRows++;
        await tx
          .update(mesImportRows)
          .set({ status: 'REJECTED' })
          .where(eq(mesImportRows.id, row.id));
        continue;
      }

      if (row.status === 'DUPLICATE') {
        duplicateRows++;
        await tx
          .update(mesImportRows)
          .set({ resolution: 'IGNORE' })
          .where(eq(mesImportRows.id, row.id));
        continue;
      }

      if (!row.normalizedLineId || !row.workDate || !row.rawMesModel) {
        rejectedRows++;
        await tx
          .update(mesImportRows)
          .set({ status: 'REJECTED' })
          .where(eq(mesImportRows.id, row.id));
        continue;
      }

      const key = `${row.workDate}::${row.rawMesModel}::${row.normalizedLineId}`;
      if (!actionableGroups.has(key)) {
        actionableGroups.set(key, []);
        groupOrder.push(key);
      }
      actionableGroups.get(key)!.push(row);
    }

    for (const key of groupOrder) {
      const group = actionableGroups.get(key)!;
      const lead = group[0];
      const conflictRow = group.find((r) => r.status === 'CONFLICT');
      const mapping = lead.rawMesModel ? mappingByCode.get(lead.rawMesModel) : undefined;
      const isMapped = Boolean(mapping?.isMapped && mapping?.kitId);

      // Handle conflict resolution first (IGNORE applies to entire grouped key)
      if (conflictRow) {
        conflictRows++;
        const decision = input.conflictResolutions[conflictRow.id];
        if (decision === 'IGNORE') {
          for (const r of group) {
            await tx
              .update(mesImportRows)
              .set({ resolution: 'IGNORE' })
              .where(eq(mesImportRows.id, r.id));
          }
          continue;
        }
      }

      // Check unmapped policy
      const hasUnknownStatus = group.some((r) => r.status === 'UNKNOWN_MODEL');
      if (hasUnknownStatus && !isMapped) {
        unknownModelRows += group.filter((r) => r.status === 'UNKNOWN_MODEL').length;
        if (!input.allowUnmappedModels) {
          rejectedRows += group.length;
          for (const r of group) {
            await tx
              .update(mesImportRows)
              .set({
                status: 'REJECTED',
                errorMessage: 'Modèle MES non mappé à un Kit (rejeté par choix utilisateur)',
              })
              .where(eq(mesImportRows.id, r.id));
          }
          continue;
        }
      }

      const groupRealQty = group.reduce((acc, r) => acc + r.realQty, 0);
      const groupPlanQty = group.reduce((acc, r) => acc + r.planQty, 0);
      const groupRepairQty = group.reduce((acc, r) => acc + r.repairQty, 0);

      // Check if an existing production record matches either existingRecordId or live DB lookup
      const existingId = conflictRow?.existingRecordId ?? lead.existingRecordId;
      let existingRecord: (typeof productionRecords.$inferSelect) | undefined;
      if (existingId) {
        const [foundById] = await tx
          .select()
          .from(productionRecords)
          .where(eq(productionRecords.id, existingId));
        existingRecord = foundById;
      }
      if (!existingRecord) {
        const [foundByKey] = await tx
          .select()
          .from(productionRecords)
          .where(
            and(
              eq(productionRecords.workDate, lead.workDate!),
              eq(productionRecords.rawMesCode, lead.rawMesModel!),
              eq(productionRecords.productionLineId, lead.normalizedLineId!),
            ),
          );
        existingRecord = foundByKey;
      }

      if (existingRecord) {
        if (conflictRow) {
          const decision = input.conflictResolutions[conflictRow.id];
          const oldReal = existingRecord.realQty;
          const newReal = decision === 'ADD' ? oldReal + groupRealQty : groupRealQty;
          const newPlan = decision === 'ADD' ? existingRecord.planQty + groupPlanQty : groupPlanQty;
          const newRepair =
            decision === 'ADD' ? existingRecord.repairQty + groupRepairQty : groupRepairQty;
          const deltaReal = newReal - oldReal;
          const targetKitId = mapping?.kitId ?? existingRecord.kitId ?? null;

          await tx
            .update(productionRecords)
            .set({
              realQty: newReal,
              planQty: newPlan,
              repairQty: newRepair,
              kitId: targetKitId,
              importId: importHeader.id,
              updatedById: input.user.id,
              updatedAt: new Date(),
            })
            .where(eq(productionRecords.id, existingRecord.id));

          if (targetKitId && deltaReal !== 0) {
            await applyInventoryDelta(tx as unknown as typeof db, {
              kitId: targetKitId,
              transactionDate: existingRecord.workDate,
              transactionType: 'CORRECTION_PRODUCTION',
              referenceType: 'MES_IMPORT',
              referenceCode: `${importHeader.importRef} (${decision})`,
              referenceId: existingRecord.id,
              qtyIn: deltaReal < 0 ? Math.abs(deltaReal) : 0,
              qtyOut: deltaReal > 0 ? deltaReal : 0,
              notes: `Résolution conflit ${decision} — ${lead.rawMesModel} (Ancien=${oldReal}, Nouveau=${newReal})`,
              userId: input.user.id,
              username: input.user.username,
            });
          }

          await writeAuditLog(tx as unknown as typeof db, {
            userId: input.user.id,
            username: input.user.username,
            operationType: 'RESOLVE_CONFLICT',
            entityType: 'production_records',
            entityId: existingRecord.id,
            previousValue: {
              realQty: oldReal,
              planQty: existingRecord.planQty,
              repairQty: existingRecord.repairQty,
            },
            newValue: { realQty: newReal, planQty: newPlan, repairQty: newRepair, decision },
            details: `Conflit MES résolu (${decision}) via ${importHeader.importRef}`,
          });

          importedRows += group.length;
          for (const r of group) {
            await tx
              .update(mesImportRows)
              .set({ status: 'IMPORTED', resolution: decision })
              .where(eq(mesImportRows.id, r.id));
          }
        } else {
          duplicateRows += group.length;
          for (const r of group) {
            await tx
              .update(mesImportRows)
              .set({ status: 'DUPLICATE', resolution: 'IGNORE' })
              .where(eq(mesImportRows.id, r.id));
          }
        }
        continue;
      }

      const matchedBrand = lead.rawBrand ? brandByName.get(lead.rawBrand.toUpperCase()) : undefined;
      const targetKitId = mapping?.kitId ?? null;

      const [insertedProd] = await tx
        .insert(productionRecords)
        .values({
          workDate: lead.workDate!,
          rawMesCode: lead.rawMesModel!,
          modelId: mapping?.modelId ?? null,
          brandId: mapping?.brandId ?? matchedBrand?.id ?? null,
          brandName: lead.rawBrand || matchedBrand?.name || 'CONDOR',
          productionLineId: lead.normalizedLineId!,
          rawLineSub: lead.rawLineSub || '',
          kitId: targetKitId,
          planQty: groupPlanQty,
          realQty: groupRealQty,
          repairQty: groupRepairQty,
          source: 'MES_IMPORT',
          importId: importHeader.id,
          createdById: input.user.id,
          updatedById: input.user.id,
        })
        .returning();

      // Consume 1 Kit per Real Production unit (Repair QTY does NOT consume Kits)
      if (targetKitId && groupRealQty > 0) {
        await applyInventoryDelta(tx as unknown as typeof db, {
          kitId: targetKitId,
          transactionDate: lead.workDate!,
          transactionType: 'PRODUCTION',
          referenceType: 'MES_IMPORT',
          referenceCode: importHeader.importRef,
          referenceId: insertedProd.id,
          qtyIn: 0,
          qtyOut: groupRealQty,
          notes:
            group.length > 1
              ? `Production MES ${lead.rawMesModel} (${group.length} lignes) — Ligne ${lead.rawLineSub}`
              : `Production MES ${lead.rawMesModel} — Ligne ${lead.rawLineSub}`,
          userId: input.user.id,
          username: input.user.username,
        });
      }

      importedRows += group.length;
      for (const r of group) {
        await tx
          .update(mesImportRows)
          .set({ status: 'IMPORTED' })
          .where(eq(mesImportRows.id, r.id));
      }
    }

    await tx
      .update(mesImports)
      .set({
        status: 'COMPLETED',
        importedRows,
        duplicateRows,
        conflictRows,
        invalidRows,
        unknownModelRows,
        rejectedRows,
        completedAt: new Date(),
      })
      .where(eq(mesImports.id, importHeader.id));

    await writeAuditLog(tx as unknown as typeof db, {
      userId: input.user.id,
      username: input.user.username,
      operationType: 'MES_IMPORT',
      entityType: 'mes_imports',
      entityId: importHeader.id,
      newValue: {
        importRef: importHeader.importRef,
        filename: importHeader.filename,
        importedRows,
        duplicateRows,
        conflictRows,
        rejectedRows,
      },
      details: `Import MES confirmé : ${importHeader.filename} (${importedRows} importées, ${duplicateRows} doublons, ${conflictRows} conflits, ${rejectedRows} rejetées)`,
    });
  });

  const [updatedImport] = await db
    .select()
    .from(mesImports)
    .where(eq(mesImports.id, importHeader.id));

  return updatedImport;
}

export async function generateImportErrorReportBuffer(importId: number): Promise<{
  filename: string;
  buffer: Buffer;
}> {
  const [header] = await db.select().from(mesImports).where(eq(mesImports.id, importId));
  if (!header) throw new Error('Import introuvable.');

  const rows = await db
    .select()
    .from(mesImportRows)
    .where(eq(mesImportRows.importId, importId))
    .orderBy(mesImportRows.rowIndex);

  const exportData = rows.map((r) => {
    const meta = readRowMeta(r.rawPayload);
    return {
      'Ligne Excel': r.rowIndex,
      Type: meta.recordType ?? 'PRODUCTION',
      'NO.': meta.no ?? '',
      Line: meta.line ?? '',
      'Sub Line': meta.subLine ?? r.rawLineSub,
      'Site Name': meta.siteName ?? '',
      'Work Date': r.workDate,
      'Classes Name': meta.classesName ?? '',
      Model: r.rawMesModel,
      'Model Type Value': r.modelTypeValue,
      Brand: r.rawBrand,
      'Takt Qty(S)': meta.taktQty ?? '',
      'Real Take(S)': meta.realTake ?? '',
      'Real Production QTY': r.realQty,
      'Plan Qty': r.planQty,
      'Repair QTY': r.repairQty,
      'Create User': meta.createUser ?? '',
      'Create Date': meta.createDate ?? '',
      Statut: r.status,
      Résolution: r.resolution ?? '',
      'Détails / Erreur': r.errorMessage ?? '',
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(exportData);
  XLSX.utils.book_append_sheet(wb, ws, 'Rapport Import MES');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  return {
    filename: `rapport_erreurs_${header.importRef}.xlsx`,
    buffer: buf,
  };
}

export async function getMesImportHistory() {
  return db.select().from(mesImports).orderBy(desc(mesImports.id)).limit(100);
}
