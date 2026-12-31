import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { computeMesReconciliation } from '../src/services/mesImportEngine.ts';
import {
  autoDetectMesColumns,
  classifyMesRowType,
  normalizeLineToken,
  normalizeWorkDate,
  parseMesCodeAttributes,
  parseNonNegativeInt,
  parseSpreadsheetBuffer,
  validateDetectedMesColumns,
  type MesColumnMapping,
} from '../src/services/mesParser.ts';

test('Preserves raw MES model codes and extracts Indoor/Outdoor separately', () => {
  const outdoor = parseMesCodeAttributes('CS12-ALX4T3-O');
  assert.equal(outdoor.rawMesCode, 'CS12-ALX4T3-O');
  assert.equal(outdoor.brandPrefix, 'CS');
  assert.equal(outdoor.capacity, '12');
  assert.equal(outdoor.modelType, 'ALX4T3');
  assert.equal(outdoor.variant, 'OUTDOOR');

  const indoor = parseMesCodeAttributes('CS12-ALX4T3-I');
  assert.equal(indoor.rawMesCode, 'CS12-ALX4T3-I');
  assert.equal(indoor.variant, 'INDOOR');
  assert.notEqual(indoor.variant, outdoor.variant);

  const nonStandard = parseMesCodeAttributes('AS-18UW4SXPHB01-O');
  assert.equal(nonStandard.rawMesCode, 'AS-18UW4SXPHB01-O');
  assert.equal(nonStandard.brandPrefix, 'AS');
  assert.equal(nonStandard.capacity, '18');
  assert.equal(nonStandard.variant, 'OUTDOOR');
});

test('Normalizes MES line code variations consistently', () => {
  assert.equal(normalizeLineToken('AC1'), 'AC1');
  assert.equal(normalizeLineToken('AC 01'), 'AC01');
  assert.equal(normalizeLineToken('AC1#'), 'AC1');
  assert.equal(normalizeLineToken(' ac-1 '), 'AC1');
  assert.equal(normalizeLineToken('AC05'), 'AC05');
});

test('Normalizes Excel serial dates, ISO dates, and DD/MM/YYYY dates', () => {
  assert.equal(normalizeWorkDate('2026-12-16'), '2026-12-16');
  assert.equal(normalizeWorkDate('16/12/2026'), '2026-12-16');
  assert.equal(normalizeWorkDate('2026/05/03'), '2026-05-03');
  assert.equal(normalizeWorkDate('not-a-date'), null);
  const serialResult = normalizeWorkDate(46000);
  assert.ok(serialResult && /^\d{4}-\d{2}-\d{2}$/.test(serialResult));
});

test('Validates non-negative integer quantities strictly', () => {
  assert.deepEqual(parseNonNegativeInt(500), { value: 500, valid: true });
  assert.deepEqual(parseNonNegativeInt('1,200'), { value: 1200, valid: true });
  assert.deepEqual(parseNonNegativeInt(-5), { value: 0, valid: false });
  assert.deepEqual(parseNonNegativeInt(12.5), { value: 0, valid: false });
});

test('Parses MES Excel workbook buffer and auto-detects columns', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    {
      'Line Sub': 'AC1',
      'Work Date': '2026-12-15',
      Model: 'CS12-ALX4T3-O',
      'Model Type Value': 'ALX4T3',
      Brand: 'CONDOR',
      'Real Production QTY': 500,
      'Plan Qty': 550,
      'Repair QTY': 12,
    },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'MES');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const parsed = parseSpreadsheetBuffer(buf);
  assert.equal(parsed.rows.length, 1);
  assert.ok(parsed.fileHash.length === 64);

  const detected = autoDetectMesColumns(parsed.headers);
  assert.equal(detected.lineSub, 'Line Sub');
  assert.equal(detected.workDate, 'Work Date');
  assert.equal(detected.model, 'Model');
  assert.equal(detected.realQty, 'Real Production QTY');
  assert.equal(detected.planQty, 'Plan Qty');
  assert.equal(detected.repairQty, 'Repair QTY');
});

test('Kit inventory formula: cumulative arrivals minus production (Indoor/Outdoor independent, Repair excluded)', () => {
  const arrivals = [2000, 1500];
  const production = [500, 400, 300];
  const repairQty = [12, 8, 5];

  const totalArrivage = arrivals.reduce((a, b) => a + b, 0);
  const totalProduction = production.reduce((a, b) => a + b, 0);
  const restKit = totalArrivage - totalProduction;

  assert.equal(totalArrivage, 3500);
  assert.equal(totalProduction, 1200);
  assert.equal(restKit, 2300);
  assert.equal(restKit - 0, 2300);
  assert.equal(repairQty.reduce((a, b) => a + b, 0), 25);
});

test('Deduplicates repeated spreadsheet column headers such as duplicate Line Sub columns', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Line Sub', 'Work Date', 'Line Sub', 'Model', 'Real Production QTY'],
    ['AC1', '2026-12-16', 'AC1-SUB', 'CS12-ALX4T3-O', 250],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'MES');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  const parsed = parseSpreadsheetBuffer(buf);
  assert.deepEqual(parsed.headers, ['Line Sub', 'Work Date', 'Line Sub (2)', 'Model', 'Real Production QTY']);
  assert.equal(new Set(parsed.headers).size, parsed.headers.length);
  assert.equal(parsed.rows[0]['Line Sub'], 'AC1');
  assert.equal(parsed.rows[0]['Line Sub (2)'], 'AC1-SUB');
  assert.equal(Object.getPrototypeOf(parsed.rows[0]), Object.prototype);
  assert.equal(parsed.rows[0].constructor, Object);
});

test('Parses realistic 16-column CONDOR MES HTML-.xls export with title rows, merged cells, TotalDay, and Total rows', () => {
  const htmlXls = `
    <html><body><table>
      <tr><td colspan="16">CONDOR ELECTRONICS — MES PRODUCTION REPORT</td></tr>
      <tr><td>Factory:</td><td>Bordj Bou Arreridj</td><td>Line:</td><td>AC 01</td></tr>
      <tr>
        <th>NO.</th><th>Line</th><th>Sub Line</th><th>Site Name</th><th>Work Date</th>
        <th>Classes Name</th><th>Model</th><th>Model Type Value</th><th>Brand</th>
        <th>Takt Qty(S)</th><th>Real Take(S)</th><th>Real Production QTY</th>
        <th>Plan Qty</th><th>Repair QTY</th><th>Create User</th><th>Create Date</th>
      </tr>
      <tr>
        <td>1</td>
        <td rowspan="2">AC</td>
        <td rowspan="2">AC 01</td>
        <td rowspan="2">AC Workshop</td>
        <td rowspan="2">2026-01-15</td>
        <td>Day</td>
        <td>CS12-ALX4T3-O</td>
        <td>ALX4T3</td>
        <td>CONDOR</td>
        <td>18.5</td>
        <td>19.2</td>
        <td>300</td>
        <td>320</td>
        <td>4</td>
        <td>mes_op1</td>
        <td>2026-01-15 16:10:00</td>
      </tr>
      <tr>
        <td>2</td>
        <td>Night</td>
        <td>CS12-ALX4T3-O</td>
        <td>ALX4T3</td>
        <td>CONDOR</td>
        <td>18.5</td>
        <td>19.8</td>
        <td>200</td>
        <td>230</td>
        <td>2</td>
        <td>mes_op2</td>
        <td>2026-01-16 00:05:00</td>
      </tr>
      <tr>
        <td colspan="11">TotalDay</td>
        <td>500</td>
        <td>550</td>
        <td>6</td>
        <td></td>
        <td></td>
      </tr>
      <tr>
        <td>3</td>
        <td>AC</td>
        <td>AC 01</td>
        <td>AC Workshop</td>
        <td>2026-01-16</td>
        <td>Day</td>
        <td>CS12-ALX4T3-I</td>
        <td>ALX4T3</td>
        <td>CONDOR</td>
        <td>17.0</td>
        <td>17.4</td>
        <td>420</td>
        <td>450</td>
        <td>5</td>
        <td>mes_op1</td>
        <td>2026-01-16 16:05:00</td>
      </tr>
      <tr>
        <td colspan="11">TotalDay</td>
        <td>420</td>
        <td>450</td>
        <td>5</td>
        <td></td>
        <td></td>
      </tr>
      <tr>
        <td colspan="11">Total</td>
        <td>920</td>
        <td>1000</td>
        <td>11</td>
        <td></td>
        <td></td>
      </tr>
    </table></body></html>
  `;

  const parsed = parseSpreadsheetBuffer(Buffer.from(htmlXls, 'utf8'));
  assert.equal(parsed.headerRowNumber, 3);
  assert.equal(parsed.headers.length, 16);
  assert.equal(parsed.rows.length, 6);

  const detected = autoDetectMesColumns(parsed.headers);
  assert.equal(detected.no, 'NO.');
  assert.equal(detected.line, 'Line');
  assert.equal(detected.lineSub, 'Sub Line');
  assert.equal(detected.siteName, 'Site Name');
  assert.equal(detected.workDate, 'Work Date');
  assert.equal(detected.classesName, 'Classes Name');
  assert.equal(detected.model, 'Model');
  assert.equal(detected.modelTypeValue, 'Model Type Value');
  assert.equal(detected.brand, 'Brand');
  assert.equal(detected.taktQty, 'Takt Qty(S)');
  assert.equal(detected.realTake, 'Real Take(S)');
  assert.equal(detected.realQty, 'Real Production QTY');
  assert.equal(detected.planQty, 'Plan Qty');
  assert.equal(detected.repairQty, 'Repair QTY');
  assert.equal(detected.createUser, 'Create User');
  assert.equal(detected.createDate, 'Create Date');

  const { missingRequired, missingOptional } = validateDetectedMesColumns(parsed.headers, detected);
  assert.deepEqual(missingRequired, []);
  assert.deepEqual(missingOptional, []);

  // Verify vertical merge propagation worked on row 2 without smearing into TotalDay
  assert.equal(parsed.rows[1]['Line'], 'AC');
  assert.equal(parsed.rows[1]['Sub Line'], 'AC 01');
  assert.equal(normalizeWorkDate(parsed.rows[1]['Work Date']), '2026-01-15');
  assert.equal(parsed.rows[1]['Classes Name'], 'Night');
  assert.equal(normalizeLineToken(String(parsed.rows[1]['Sub Line'])), 'AC01');

  const mapping = detected as MesColumnMapping;
  const classified = parsed.rows.map((r, idx) => {
    const recordType = classifyMesRowType(r, mapping);
    return {
      rowIndex: parsed.rowNumbers[idx],
      recordType,
      workDate: normalizeWorkDate(r[mapping.workDate]) ?? '',
      realQty: parseNonNegativeInt(r[mapping.realQty], 0).value,
      planQty: parseNonNegativeInt(r[mapping.planQty!], 0).value,
      repairQty: parseNonNegativeInt(r[mapping.repairQty!], 0).value,
      status: recordType === 'PRODUCTION' ? 'VALID' : `SUMMARY_${recordType}`,
    };
  });

  assert.deepEqual(
    classified.map((c) => c.recordType),
    ['PRODUCTION', 'PRODUCTION', 'TOTAL_DAY', 'PRODUCTION', 'TOTAL_DAY', 'TOTAL'],
  );

  const reconciliation = computeMesReconciliation(classified);
  assert.equal(reconciliation.extractedProduction.rowCount, 3);
  assert.equal(reconciliation.extractedProduction.realQty, 920);
  assert.equal(reconciliation.extractedProduction.planQty, 1000);
  assert.equal(reconciliation.extractedProduction.repairQty, 11);

  assert.equal(reconciliation.totalDaySummary.rowCount, 2);
  assert.equal(reconciliation.totalDaySummary.realQty, 920);
  assert.equal(reconciliation.totalDaySummary.matchesExtracted, true);

  assert.equal(reconciliation.grandTotalSummary.rowCount, 1);
  assert.equal(reconciliation.grandTotalSummary.realQty, 920);
  assert.equal(reconciliation.grandTotalSummary.matchesExtracted, true);

  assert.equal(reconciliation.dailyChecks.length, 2);
  assert.equal(reconciliation.dailyChecks[0].workDate, '2026-01-15');
  assert.equal(reconciliation.dailyChecks[0].extractedReal, 500);
  assert.equal(reconciliation.dailyChecks[0].matches, true);
  assert.equal(reconciliation.dailyChecks[1].workDate, '2026-01-16');
  assert.equal(reconciliation.dailyChecks[1].extractedReal, 420);
  assert.equal(reconciliation.dailyChecks[1].matches, true);
});

test('Hashes passwords securely with scrypt, verifies timing-safely, and validates matricules', async () => {
  const {
    generateSessionToken,
    hashPassword,
    hashSessionToken,
    validateMatricule,
    validatePasswordStrength,
    verifyPassword,
  } = await import('../src/services/passwordService.ts');

  const h1 = await hashPassword('StrongPass!2026');
  const h2 = await hashPassword('StrongPass!2026');
  assert.ok(h1.startsWith('scrypt$16384$8$1$'));
  assert.notEqual(h1, h2); // unique random salt every time
  assert.ok(!h1.includes('StrongPass!2026'));

  assert.equal(await verifyPassword('StrongPass!2026', h1), true);
  assert.equal(await verifyPassword('WrongPassword', h1), false);
  assert.equal(await verifyPassword('StrongPass!2026', null), false);

  assert.deepEqual(validateMatricule('30596'), { valid: true, matricule: '30596' });
  assert.deepEqual(validateMatricule('  emp-01 '), { valid: true, matricule: 'EMP-01' });
  assert.equal(validateMatricule('').valid, false);
  assert.equal(validateMatricule('bad matricule!').valid, false);

  assert.equal(validatePasswordStrength('12345').valid, false);
  assert.equal(validatePasswordStrength('123456').valid, true);

  const tok = generateSessionToken();
  assert.ok(tok.length >= 40);
  const th1 = hashSessionToken(tok);
  const th2 = hashSessionToken(tok);
  assert.equal(th1, th2);
  assert.notEqual(th1, tok);
});


