import crypto from 'crypto';
import * as XLSX from 'xlsx';

export interface ParsedMesAttributes {
  rawMesCode: string;
  brandPrefix: string;
  capacity: string;
  modelType: string;
  variant: 'INDOOR' | 'OUTDOOR' | 'UNKNOWN';
}

export type MesRecordType = 'PRODUCTION' | 'TOTAL_DAY' | 'TOTAL';

export interface MesColumnMapping {
  no?: string;
  line?: string;
  lineSub: string;
  siteName?: string;
  workDate: string;
  classesName?: string;
  model: string;
  modelTypeValue?: string;
  brand?: string;
  taktQty?: string;
  realTake?: string;
  realQty: string;
  planQty?: string;
  repairQty?: string;
  createUser?: string;
  createDate?: string;
}

export const EXPECTED_MES_FIELDS: Array<{
  key: keyof MesColumnMapping;
  label: string;
  required: boolean;
}> = [
  { key: 'no', label: 'NO.', required: false },
  { key: 'line', label: 'Line', required: false },
  { key: 'lineSub', label: 'Sub Line', required: true },
  { key: 'siteName', label: 'Site Name', required: false },
  { key: 'workDate', label: 'Work Date', required: true },
  { key: 'classesName', label: 'Classes Name', required: false },
  { key: 'model', label: 'Model', required: true },
  { key: 'modelTypeValue', label: 'Model Type Value', required: false },
  { key: 'brand', label: 'Brand', required: false },
  { key: 'taktQty', label: 'Takt Qty(S)', required: false },
  { key: 'realTake', label: 'Real Take(S)', required: false },
  { key: 'realQty', label: 'Real Production QTY', required: true },
  { key: 'planQty', label: 'Plan Qty', required: false },
  { key: 'repairQty', label: 'Repair QTY', required: false },
  { key: 'createUser', label: 'Create User', required: false },
  { key: 'createDate', label: 'Create Date', required: false },
];

/**
 * Best-effort extraction of attributes from a MES model code without ever
 * mutating or assuming a universal format for the raw MES code.
 */
export function parseMesCodeAttributes(rawCodeInput: string): ParsedMesAttributes {
  const rawMesCode = rawCodeInput.trim();
  const upper = rawMesCode.toUpperCase();

  let variant: 'INDOOR' | 'OUTDOOR' | 'UNKNOWN' = 'UNKNOWN';
  if (/(?:-|_|\s)O$|OUTDOOR$/.test(upper)) {
    variant = 'OUTDOOR';
  } else if (/(?:-|_|\s)I$|INDOOR$/.test(upper)) {
    variant = 'INDOOR';
  }

  let brandPrefix = '';
  let capacity = '';
  let modelType = '';

  const condorMatch = upper.match(/^([A-Z]{2,4})(\d{2})[-_ ](.+?)(?:[-_ ]([IO]))?$/);
  if (condorMatch) {
    brandPrefix = condorMatch[1] ?? '';
    capacity = condorMatch[2] ?? '';
    modelType = condorMatch[3] ?? '';
  } else {
    const altMatch = upper.match(/^([A-Z]{2,4})[-_ ](\d{2})([A-Z0-9]+?)(?:[-_ ]([IO]))?$/);
    if (altMatch) {
      brandPrefix = altMatch[1] ?? '';
      capacity = altMatch[2] ?? '';
      modelType = altMatch[3] ?? '';
    }
  }

  return {
    rawMesCode,
    brandPrefix,
    capacity,
    modelType,
    variant,
  };
}

/**
 * Normalizes dates from Excel serials, ISO YYYY-MM-DD, DD/MM/YYYY, or YYYY/MM/DD.
 */
export function normalizeWorkDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 20000 && value < 80000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
    return null;
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }

  const str = String(value).trim();
  if (!str) return null;

  // Numeric Excel serial passed as string (e.g. "46037")
  if (/^\d{5}(?:\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (num > 20000 && num < 80000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(num) * 86400000;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD (optionally with timestamp)
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidYmd(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:\s.*)?$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (isValidYmd(y, m, d)) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return null;
  }

  return null;
}

/**
 * Preserves Create Date timestamps cleanly (including Excel serial date-time values).
 */
export function normalizeCreateDateText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 80000) {
    const days = Math.floor(value);
    const frac = value - days;
    const totalSeconds = Math.round(frac * 86400);
    const utcMs = Date.UTC(1899, 11, 30) + days * 86400000 + totalSeconds * 1000;
    const iso = new Date(utcMs).toISOString();
    return totalSeconds > 0 ? iso.replace('T', ' ').slice(0, 19) : iso.slice(0, 10);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().replace('T', ' ').slice(0, 19);
  }
  return String(value).trim();
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseNonNegativeInt(value: unknown, fallback = 0): { value: number; valid: boolean } {
  if (value === null || value === undefined || value === '') {
    return { value: fallback, valid: true };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
      return { value: 0, valid: false };
    }
    return { value, valid: true };
  }
  const rawStr = String(value).replace(/[\s\u00A0]/g, '').trim();
  if (!rawStr) return { value: fallback, valid: true };

  // Handle thousand separators such as "1,200" or "1,200.00" while keeping decimals invalid if fractional != 0
  let cleaned = rawStr;
  if (/^\d{1,3}(,\d{3})+(?:\.\d+)?$/.test(rawStr)) {
    cleaned = rawStr.replace(/,/g, '');
  } else if (/^\d+,\d{3}$/.test(rawStr)) {
    cleaned = rawStr.replace(/,/g, '');
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || !Number.isInteger(num)) {
    return { value: 0, valid: false };
  }
  return { value: num, valid: true };
}

export function parseOptionalNumberText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  return String(value).trim();
}

export function normalizeLineToken(rawLine: string): string {
  return rawLine
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

const HEADER_CANDIDATES: Record<keyof MesColumnMapping, string[]> = {
  no: ['NO.', 'NO', 'N°', 'Num', 'Index', 'Row No'],
  line: ['Line'],
  lineSub: [
    'Sub Line',
    'SubLine',
    'Sub_Line',
    'Line Sub',
    'LineSub',
    'Line_Sub',
    'Production Line',
    'Ligne',
    'Line',
  ],
  siteName: ['Site Name', 'SiteName', 'Site_Name', 'Site', 'Atelier', 'Workshop'],
  workDate: ['Work Date', 'WorkDate', 'Work_Date', 'Date Production', 'Date', 'Jour'],
  classesName: ['Classes Name', 'ClassesName', 'Class Name', 'Classes', 'Shift', 'Equipe', 'Équipe'],
  model: ['Model', 'Model Code', 'MES Model', 'Code Modèle', 'Modele'],
  modelTypeValue: ['Model Type Value', 'ModelTypeValue', 'Model Type', 'Type Modèle'],
  brand: ['Brand', 'Marque'],
  taktQty: ['Takt Qty(S)', 'Takt Qty (S)', 'TaktQty(S)', 'Takt Qty', 'TaktTime', 'Takt'],
  realTake: ['Real Take(S)', 'Real Take (S)', 'RealTake(S)', 'Real Take', 'Real Takt(S)', 'Real Takt'],
  realQty: [
    'Real Production QTY',
    'RealProductionQTY',
    'Real Production Qty',
    'Real QTY',
    'Real Qty',
    'Production Réelle',
    'Réalisation',
    'Actual Qty',
  ],
  planQty: ['Plan Qty', 'PlanQty', 'Plan QTY', 'Objectif', 'Plan'],
  repairQty: ['Repair QTY', 'RepairQty', 'Repair Qty', 'Repair', 'Réparation', 'Retouche'],
  createUser: ['Create User', 'CreateUser', 'Create_User', 'Created By', 'Créé par', 'Opérateur MES'],
  createDate: ['Create Date', 'CreateDate', 'Create_Date', 'Created Date', 'Date Création'],
};

const normHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function matchHeaderCandidate(headers: string[], candidates: string[], allowPartial = true): string | undefined {
  for (const cand of candidates) {
    const exact = headers.find((h) => normHeader(h) === normHeader(cand));
    if (exact) return exact;
  }
  if (!allowPartial) return undefined;
  for (const cand of candidates) {
    const target = normHeader(cand);
    if (target.length < 3) continue;
    const partial = headers.find((h) => normHeader(h).includes(target));
    if (partial) return partial;
  }
  return undefined;
}

export function autoDetectMesColumns(headers: string[]): Partial<MesColumnMapping> {
  // For `line`, match exact 'Line' without accidentally grabbing 'Sub Line' or 'Line Sub'
  const lineExact = headers.find((h) => normHeader(h) === 'line');

  // For `lineSub`, strictly prefer Sub Line / Line Sub before falling back to Line
  const lineSub =
    matchHeaderCandidate(
      headers,
      ['Sub Line', 'SubLine', 'Sub_Line', 'Line Sub', 'LineSub', 'Line_Sub', 'Production Line', 'Ligne'],
      true,
    ) ?? lineExact;

  return {
    no: matchHeaderCandidate(headers, HEADER_CANDIDATES.no, false),
    line: lineExact,
    lineSub,
    siteName: matchHeaderCandidate(headers, HEADER_CANDIDATES.siteName, true),
    workDate: matchHeaderCandidate(headers, HEADER_CANDIDATES.workDate, true),
    classesName: matchHeaderCandidate(headers, HEADER_CANDIDATES.classesName, true),
    model: matchHeaderCandidate(
      headers.filter((h) => normHeader(h) !== 'modeltypevalue' && normHeader(h) !== 'modeltype'),
      HEADER_CANDIDATES.model,
      true,
    ),
    modelTypeValue: matchHeaderCandidate(headers, HEADER_CANDIDATES.modelTypeValue, true),
    brand: matchHeaderCandidate(headers, HEADER_CANDIDATES.brand, true),
    taktQty: matchHeaderCandidate(headers, HEADER_CANDIDATES.taktQty, true),
    realTake: matchHeaderCandidate(headers, HEADER_CANDIDATES.realTake, true),
    realQty: matchHeaderCandidate(headers, HEADER_CANDIDATES.realQty, true),
    planQty: matchHeaderCandidate(headers, HEADER_CANDIDATES.planQty, true),
    repairQty: matchHeaderCandidate(headers, HEADER_CANDIDATES.repairQty, true),
    createUser: matchHeaderCandidate(headers, HEADER_CANDIDATES.createUser, true),
    createDate: matchHeaderCandidate(headers, HEADER_CANDIDATES.createDate, true),
  };
}

export function validateDetectedMesColumns(
  headers: string[],
  detected: Partial<MesColumnMapping>,
): {
  missingRequired: string[];
  missingOptional: string[];
} {
  const missingRequired: string[] = [];
  const missingOptional: string[] = [];

  for (const field of EXPECTED_MES_FIELDS) {
    const val = detected[field.key];
    const isPresent = Boolean(val && headers.includes(val));
    if (!isPresent) {
      if (field.required) {
        missingRequired.push(field.label);
      } else {
        missingOptional.push(field.label);
      }
    }
  }

  return { missingRequired, missingOptional };
}

function isSummaryLabelText(raw: string): MesRecordType | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const compact = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');

  if (
    compact === 'totalday' ||
    compact === 'daytotal' ||
    compact === 'totaljour' ||
    compact === 'soustotal' ||
    /^total\s*[-_:]?\s*day(?:\b|[:\s-])/i.test(trimmed) ||
    /^sous\s*[-_]?\s*total(?:\b|[:\s-])/i.test(trimmed)
  ) {
    return 'TOTAL_DAY';
  }

  if (
    compact === 'total' ||
    compact === 'grandtotal' ||
    compact === 'totalgeneral' ||
    compact === 'somme' ||
    /^(?:grand\s*)?total(?:\s*g[ée]n[ée]ral)?\s*[:=-]?$/i.test(trimmed)
  ) {
    return 'TOTAL';
  }

  return null;
}

/**
 * Classifies an extracted spreadsheet row into an individual production record,
 * a TotalDay summary row, or a Total grand summary row.
 */
export function classifyMesRowType(
  raw: Record<string, unknown>,
  mapping: MesColumnMapping,
): MesRecordType {
  // Check primary identifier/label fields first
  const priorityKeys = [
    mapping.no,
    mapping.line,
    mapping.lineSub,
    mapping.siteName,
    mapping.workDate,
    mapping.classesName,
    mapping.model,
    mapping.modelTypeValue,
    mapping.brand,
  ].filter((k): k is string => Boolean(k));

  for (const key of priorityKeys) {
    const text = String(raw[key] ?? '').trim();
    if (!text) continue;
    const hit = isSummaryLabelText(text);
    if (hit) return hit;
  }

  // Fallback check across any non-numeric cell in the row (for shifted/colspanned summary labels)
  for (const value of Object.values(raw)) {
    if (typeof value === 'number') continue;
    const text = String(value ?? '').trim();
    if (!text) continue;
    const hit = isSummaryLabelText(text);
    if (hit) return hit;
  }

  return 'PRODUCTION';
}

function rowContainsSummaryLabel(cells: unknown[]): boolean {
  return cells.some((c) => {
    if (typeof c === 'number') return false;
    return isSummaryLabelText(String(c ?? '')) !== null;
  });
}

function scoreHeaderRow(cells: unknown[]): number {
  const nonEmpty = cells.map((c) => String(c ?? '').trim()).filter(Boolean);
  if (nonEmpty.length < 2) return 0;

  let score = 0;
  const matchedFields = new Set<string>();
  const allCandidateLists = Object.entries(HEADER_CANDIDATES);

  for (const cell of nonEmpty) {
    const nCell = normHeader(cell);
    if (!nCell) continue;
    for (const [fieldKey, cands] of allCandidateLists) {
      if (matchedFields.has(fieldKey)) continue;
      if (cands.some((c) => normHeader(c) === nCell)) {
        matchedFields.add(fieldKey);
        score += 10;
        break;
      }
      if (cands.some((c) => normHeader(c).length >= 4 && nCell.includes(normHeader(c)))) {
        matchedFields.add(fieldKey);
        score += 5;
        break;
      }
    }
  }

  // Boost when strong core MES headers appear together
  if (matchedFields.has('model') && matchedFields.has('workDate')) score += 15;
  if (matchedFields.has('realQty')) score += 10;
  if (matchedFields.has('lineSub') || matchedFields.has('line')) score += 10;

  return score;
}

function detectHeaderRowIndex(rawMatrix: unknown[][]): number {
  let bestIdx = -1;
  let bestScore = 0;
  const scanLimit = Math.min(rawMatrix.length, 60);

  for (let i = 0; i < scanLimit; i++) {
    const row = rawMatrix[i];
    if (!Array.isArray(row)) continue;
    const s = scoreHeaderRow(row);
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  }

  if (bestIdx !== -1 && bestScore >= 15) {
    return bestIdx;
  }

  // Fallback: first row with >= 2 non-empty cells (keeps compatibility with non-standard CSV/Excel sheets)
  for (let i = 0; i < Math.min(rawMatrix.length, 20); i++) {
    const row = rawMatrix[i];
    if (Array.isArray(row) && row.filter((c) => String(c ?? '').trim() !== '').length >= 2) {
      return i;
    }
  }

  return 0;
}

export function parseSpreadsheetBuffer(buffer: Buffer): {
  sheetName: string;
  sheetNames: string[];
  headerRowIndex: number;
  headerRowNumber: number;
  headers: string[];
  rows: Record<string, unknown>[];
  rowNumbers: number[];
  mergedCellCount: number;
  fileHash: string;
} {
  const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  if (!workbook.SheetNames.length) {
    return {
      sheetName: '',
      sheetNames: [],
      headerRowIndex: 0,
      headerRowNumber: 1,
      headers: [],
      rows: [],
      rowNumbers: [],
      mergedCellCount: 0,
      fileHash,
    };
  }

  // Pick the worksheet with the strongest MES header/data presence
  let chosenSheetName = workbook.SheetNames[0];
  let chosenMatrix: unknown[][] = [];
  let chosenHeaderIdx = 0;
  let bestSheetScore = -1;

  for (const name of workbook.SheetNames) {
    const candidateSheet = workbook.Sheets[name];
    if (!candidateSheet) continue;
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(candidateSheet, { header: 1, defval: '' });
    if (!matrix.length) continue;
    const hIdx = detectHeaderRowIndex(matrix);
    const hScore = Array.isArray(matrix[hIdx]) ? scoreHeaderRow(matrix[hIdx]) : 0;
    const combinedScore = hScore * 10 + Math.min(matrix.length, 50);
    if (combinedScore > bestSheetScore) {
      bestSheetScore = combinedScore;
      chosenSheetName = name;
      chosenMatrix = matrix;
      chosenHeaderIdx = hIdx;
    }
  }

  if (!chosenMatrix.length) {
    return {
      sheetName: chosenSheetName,
      sheetNames: workbook.SheetNames,
      headerRowIndex: 0,
      headerRowNumber: 1,
      headers: [],
      rows: [],
      rowNumbers: [],
      mergedCellCount: 0,
      fileHash,
    };
  }

  const sheet = workbook.Sheets[chosenSheetName];
  const merges = Array.isArray(sheet?.['!merges']) ? sheet['!merges'] : [];

  // Expand vertical cell merges on detail rows so merged Line / Sub Line / Work Date / Site Name / Classes Name
  // values are preserved on every product row covered by the merge, without spreading TotalDay/Total labels horizontally.
  for (const merge of merges) {
    const sr = merge.s.r;
    const sc = merge.s.c;
    const er = merge.e.r;
    const ec = merge.e.c;

    if (er <= sr) continue; // only vertical expansion needed for detail propagation
    const topVal = chosenMatrix[sr]?.[sc];
    if (topVal === undefined || topVal === null || String(topVal).trim() === '') continue;
    if (typeof topVal !== 'number' && isSummaryLabelText(String(topVal)) !== null) continue;

    for (let r = sr + 1; r <= Math.min(er, chosenMatrix.length - 1); r++) {
      const targetRow = chosenMatrix[r];
      if (!Array.isArray(targetRow)) continue;
      // Never propagate detail fields into a TotalDay / Total summary row
      if (r > chosenHeaderIdx && rowContainsSummaryLabel(targetRow)) continue;

      for (let c = sc; c <= sc; c++) {
        while (targetRow.length <= c) targetRow.push('');
        if (String(targetRow[c] ?? '').trim() === '') {
          targetRow[c] = topVal;
        }
      }
      // If header row itself was vertically merged (sr < chosenHeaderIdx <= er), stop horizontal fill
      void ec;
    }
  }

  // Re-evaluate header index in case vertical header merges populated header cells
  chosenHeaderIdx = detectHeaderRowIndex(chosenMatrix);

  const headerArr = Array.isArray(chosenMatrix[chosenHeaderIdx])
    ? (chosenMatrix[chosenHeaderIdx] as unknown[])
    : [];

  // Determine widest row width across header and data so shifted columns or extra columns are never truncated
  let maxCols = headerArr.length;
  for (let r = chosenHeaderIdx + 1; r < Math.min(chosenMatrix.length, chosenHeaderIdx + 200); r++) {
    if (Array.isArray(chosenMatrix[r]) && chosenMatrix[r].length > maxCols) {
      maxCols = chosenMatrix[r].length;
    }
  }

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const seenCounts = new Map<string, number>();
  const rawHeaders: string[] = [];
  for (let idx = 0; idx < maxCols; idx++) {
    const baseRaw = String(headerArr[idx] ?? '').trim();
    const base = !baseRaw || FORBIDDEN_KEYS.has(baseRaw) ? `Colonne_${idx + 1}` : baseRaw;
    const count = (seenCounts.get(base) ?? 0) + 1;
    seenCounts.set(base, count);
    rawHeaders.push(count === 1 ? base : `${base} (${count})`);
  }

  // Trim trailing empty placeholder columns if no data exists in them
  while (rawHeaders.length > headerArr.length) {
    const lastIdx = rawHeaders.length - 1;
    const hasDataInCol = chosenMatrix
      .slice(chosenHeaderIdx + 1)
      .some((row) => Array.isArray(row) && String(row[lastIdx] ?? '').trim() !== '');
    if (hasDataInCol) break;
    rawHeaders.pop();
  }

  const rows: Record<string, unknown>[] = [];
  const rowNumbers: number[] = [];
  const maxRows = Math.min(chosenMatrix.length, chosenHeaderIdx + 25001);
  for (let r = chosenHeaderIdx + 1; r < maxRows; r++) {
    const arr = chosenMatrix[r];
    if (!Array.isArray(arr)) continue;
    const hasAnyValue = arr.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, unknown> = {};
    rawHeaders.forEach((header, idx) => {
      Object.defineProperty(obj, header, {
        value: arr[idx] ?? '',
        enumerable: true,
        writable: true,
        configurable: true,
      });
    });
    rows.push(obj);
    rowNumbers.push(r + 1); // exact 1-indexed Excel row number
  }

  return {
    sheetName: chosenSheetName,
    sheetNames: workbook.SheetNames,
    headerRowIndex: chosenHeaderIdx,
    headerRowNumber: chosenHeaderIdx + 1,
    headers: rawHeaders,
    rows,
    rowNumbers,
    mergedCellCount: merges.length,
    fileHash,
  };
}
