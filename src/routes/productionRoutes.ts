import { Router } from 'express';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  brands,
  dailyTargets,
  kits,
  mesImports,
  mesModelMappings,
  monthlyTargets,
  productionLines,
  productionRecords,
} from '../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { writeAuditLog } from '../services/auditService.ts';
import { applyInventoryDelta, getKitInventorySummary } from '../services/inventoryEngine.ts';
import { normalizeWorkDate } from '../services/mesParser.ts';

export const productionRoutes = Router();

// Paginated production records (Réa par jour / Par mois / Par année / Par modèle / Par marque / Par ligne)
productionRoutes.get('/records', requireAuth, requirePermission('production.view'), async (req, res) => {
  try {
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    const year = typeof req.query.year === 'string' ? req.query.year.trim() : '';
    const lineId = req.query.lineId ? Number(req.query.lineId) : undefined;
    const brandId = req.query.brandId ? Number(req.query.brandId) : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize ?? 30)));

    const conds = [];
    if (startDate) conds.push(gte(productionRecords.workDate, startDate));
    if (endDate) conds.push(lte(productionRecords.workDate, endDate));
    if (month) conds.push(sql`${productionRecords.workDate} LIKE ${month + '%'}`);
    else if (year) conds.push(sql`${productionRecords.workDate} LIKE ${year + '%'}`);
    if (lineId && Number.isFinite(lineId)) conds.push(eq(productionRecords.productionLineId, lineId));
    if (brandId && Number.isFinite(brandId)) conds.push(eq(productionRecords.brandId, brandId));

    const allRows = await db
      .select({
        id: productionRecords.id,
        workDate: productionRecords.workDate,
        rawMesCode: productionRecords.rawMesCode,
        brandId: productionRecords.brandId,
        brandName: productionRecords.brandName,
        productionLineId: productionRecords.productionLineId,
        lineCode: productionLines.code,
        rawLineSub: productionRecords.rawLineSub,
        kitId: productionRecords.kitId,
        kitName: kits.kitName,
        planQty: productionRecords.planQty,
        realQty: productionRecords.realQty,
        repairQty: productionRecords.repairQty,
        source: productionRecords.source,
        importId: productionRecords.importId,
        importRef: mesImports.importRef,
        createdAt: productionRecords.createdAt,
      })
      .from(productionRecords)
      .leftJoin(productionLines, eq(productionRecords.productionLineId, productionLines.id))
      .leftJoin(kits, eq(productionRecords.kitId, kits.id))
      .leftJoin(mesImports, eq(productionRecords.importId, mesImports.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(productionRecords.workDate), desc(productionRecords.id));

    const filtered = search
      ? allRows.filter(
          (r) =>
            r.rawMesCode.toLowerCase().includes(search) ||
            (r.lineCode ?? '').toLowerCase().includes(search) ||
            (r.brandName ?? '').toLowerCase().includes(search) ||
            (r.kitName ?? '').toLowerCase().includes(search),
        )
      : allRows;

    const total = filtered.length;
    const totalPlan = filtered.reduce((s, r) => s + r.planQty, 0);
    const totalReal = filtered.reduce((s, r) => s + r.realQty, 0);
    const totalRepair = filtered.reduce((s, r) => s + r.repairQty, 0);

    // Monthly rollup calculated strictly from daily production records
    const monthlyRollupMap = new Map<string, { month: string; planQty: number; realQty: number; repairQty: number }>();
    for (const r of filtered) {
      const m = r.workDate.slice(0, 7);
      const curr = monthlyRollupMap.get(m) ?? { month: m, planQty: 0, realQty: 0, repairQty: 0 };
      curr.planQty += r.planQty;
      curr.realQty += r.realQty;
      curr.repairQty += r.repairQty;
      monthlyRollupMap.set(m, curr);
    }

    const items = filtered
      .slice((page - 1) * pageSize, page * pageSize)
      .map((r) => ({
        ...r,
        ecart: r.realQty - r.planQty,
        tauxRealisation: r.planQty > 0 ? Number(((r.realQty / r.planQty) * 100).toFixed(1)) : null,
      }));

    res.json({
      items,
      total,
      page,
      pageSize,
      totals: {
        planQty: totalPlan,
        realQty: totalReal,
        repairQty: totalRepair,
        ecart: totalReal - totalPlan,
        tauxRealisation: totalPlan > 0 ? Number(((totalReal / totalPlan) * 100).toFixed(1)) : 0,
      },
      monthlyRollup: Array.from(monthlyRollupMap.values())
        .sort((a, b) => b.month.localeCompare(a.month))
        .map((m) => ({
          ...m,
          ecart: m.realQty - m.planQty,
          tauxRealisation: m.planQty > 0 ? Number(((m.realQty / m.planQty) * 100).toFixed(1)) : 0,
        })),
    });
  } catch (error) {
    console.error('Production records error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement de la production.' });
  }
});

// Authorized manual production entry
productionRoutes.post('/records', requireAuth, requirePermission('production.write'), async (req: AuthRequest, res) => {
  try {
    const workDate = normalizeWorkDate(req.body.workDate);
    const rawMesCode = String(req.body.rawMesCode ?? '').trim();
    const productionLineId = Number(req.body.productionLineId);
    const planQty = Number(req.body.planQty ?? 0);
    const realQty = Number(req.body.realQty ?? 0);
    const repairQty = Number(req.body.repairQty ?? 0);

    if (!workDate || !rawMesCode || !Number.isFinite(productionLineId)) {
      res.status(400).json({ error: 'Date, code modèle MES et ligne de production obligatoires.' });
      return;
    }
    if (!Number.isInteger(planQty) || planQty < 0 || !Number.isInteger(realQty) || realQty < 0 || !Number.isInteger(repairQty) || repairQty < 0) {
      res.status(400).json({ error: 'Les quantités doivent être des entiers positifs ou nuls.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [line] = await tx.select().from(productionLines).where(eq(productionLines.id, productionLineId));
      if (!line) throw new Error('Ligne de production introuvable.');

      const [existing] = await tx
        .select()
        .from(productionRecords)
        .where(
          and(
            eq(productionRecords.workDate, workDate),
            eq(productionRecords.rawMesCode, rawMesCode),
            eq(productionRecords.productionLineId, productionLineId),
          ),
        );
      if (existing) {
        throw new Error('Un enregistrement existe déjà pour cette date, ce code MES et cette ligne. Utilisez la modification.');
      }

      const [mapping] = await tx
        .select()
        .from(mesModelMappings)
        .where(eq(mesModelMappings.rawMesCode, rawMesCode));

      let brandName = 'CONDOR';
      if (mapping?.brandId) {
        const [b] = await tx.select().from(brands).where(eq(brands.id, mapping.brandId));
        if (b) brandName = b.name;
      }

      const [rec] = await tx
        .insert(productionRecords)
        .values({
          workDate,
          rawMesCode,
          modelId: mapping?.modelId ?? null,
          brandId: mapping?.brandId ?? null,
          brandName,
          productionLineId,
          rawLineSub: line.code,
          kitId: mapping?.kitId ?? null,
          planQty,
          realQty,
          repairQty,
          source: 'MANUAL',
          createdById: req.authUser!.id,
          updatedById: req.authUser!.id,
        })
        .returning();

      if (mapping?.kitId && realQty > 0) {
        await applyInventoryDelta(tx as unknown as typeof db, {
          kitId: mapping.kitId,
          transactionDate: workDate,
          transactionType: 'PRODUCTION',
          referenceType: 'PRODUCTION_RECORD',
          referenceCode: `MANUEL-${line.code}`,
          referenceId: rec.id,
          qtyIn: 0,
          qtyOut: realQty,
          notes: `Saisie manuelle ${rawMesCode}`,
          userId: req.authUser!.id,
          username: req.authUser!.username,
        });
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'CREATE',
        entityType: 'production_records',
        entityId: rec.id,
        newValue: rec,
        details: `Saisie manuelle production ${rawMesCode} (${realQty} unités sur ${line.code})`,
      });

      return rec;
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Manual production entry error:', error);
    const msg = error instanceof Error ? error.message : 'Erreur lors de l’enregistrement.';
    res.status(400).json({ error: msg });
  }
});

// Edit production record WITHOUT double-consuming Kit inventory (differential delta only)
productionRoutes.patch('/records/:id', requireAuth, requirePermission('production.write'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(productionRecords).where(eq(productionRecords.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Enregistrement de production introuvable.' });
      return;
    }

    const newPlan = req.body.planQty !== undefined ? Number(req.body.planQty) : existing.planQty;
    const newReal = req.body.realQty !== undefined ? Number(req.body.realQty) : existing.realQty;
    const newRepair = req.body.repairQty !== undefined ? Number(req.body.repairQty) : existing.repairQty;

    if (!Number.isInteger(newPlan) || newPlan < 0 || !Number.isInteger(newReal) || newReal < 0 || !Number.isInteger(newRepair) || newRepair < 0) {
      res.status(400).json({ error: 'Quantités invalides.' });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [rec] = await tx
        .update(productionRecords)
        .set({
          planQty: newPlan,
          realQty: newReal,
          repairQty: newRepair,
          updatedById: req.authUser!.id,
          updatedAt: new Date(),
        })
        .where(eq(productionRecords.id, id))
        .returning();

      const deltaReal = newReal - existing.realQty;
      if (existing.kitId && deltaReal !== 0) {
        await applyInventoryDelta(tx as unknown as typeof db, {
          kitId: existing.kitId,
          transactionDate: existing.workDate,
          transactionType: 'CORRECTION_PRODUCTION',
          referenceType: 'MANUAL_CORRECTION',
          referenceCode: `CORR-PROD-${id}`,
          referenceId: id,
          qtyIn: deltaReal < 0 ? Math.abs(deltaReal) : 0,
          qtyOut: deltaReal > 0 ? deltaReal : 0,
          notes: `Correction production ${existing.rawMesCode} (${existing.realQty} -> ${newReal})`,
          userId: req.authUser!.id,
          username: req.authUser!.username,
        });
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'UPDATE',
        entityType: 'production_records',
        entityId: id,
        previousValue: { planQty: existing.planQty, realQty: existing.realQty, repairQty: existing.repairQty },
        newValue: { planQty: newPlan, realQty: newReal, repairQty: newRepair },
        details: `Correction production ${existing.rawMesCode} le ${existing.workDate}`,
      });

      return rec;
    });

    res.json(updated);
  } catch (error) {
    console.error('Update production record error:', error);
    res.status(500).json({ error: 'Erreur lors de la mise à jour de l’enregistrement.' });
  }
});

// Model drill-down (Total, Daily, Monthly, By Line, Plan vs Actual, Associated Kit & Balance)
productionRoutes.get('/model-drilldown', requireAuth, requirePermission('production.view'), async (req, res) => {
  try {
    const rawMesCode = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    if (!rawMesCode) {
      res.status(400).json({ error: 'Code modèle requis.' });
      return;
    }

    const rows = await db
      .select({
        workDate: productionRecords.workDate,
        lineCode: productionLines.code,
        planQty: productionRecords.planQty,
        realQty: productionRecords.realQty,
        repairQty: productionRecords.repairQty,
        kitId: productionRecords.kitId,
      })
      .from(productionRecords)
      .leftJoin(productionLines, eq(productionRecords.productionLineId, productionLines.id))
      .where(eq(productionRecords.rawMesCode, rawMesCode))
      .orderBy(desc(productionRecords.workDate));

    const totalProduction = rows.reduce((s, r) => s + r.realQty, 0);
    const totalPlan = rows.reduce((s, r) => s + r.planQty, 0);
    const totalRepair = rows.reduce((s, r) => s + r.repairQty, 0);

    const monthlyMap = new Map<string, { month: string; realQty: number; planQty: number; repairQty: number }>();
    const byLineMap = new Map<string, { lineCode: string; realQty: number; planQty: number; repairQty: number }>();

    for (const r of rows) {
      const m = r.workDate.slice(0, 7);
      const mObj = monthlyMap.get(m) ?? { month: m, realQty: 0, planQty: 0, repairQty: 0 };
      mObj.realQty += r.realQty;
      mObj.planQty += r.planQty;
      mObj.repairQty += r.repairQty;
      monthlyMap.set(m, mObj);

      const l = r.lineCode ?? 'INCONNU';
      const lObj = byLineMap.get(l) ?? { lineCode: l, realQty: 0, planQty: 0, repairQty: 0 };
      lObj.realQty += r.realQty;
      lObj.planQty += r.planQty;
      lObj.repairQty += r.repairQty;
      byLineMap.set(l, lObj);
    }

    const [mapping] = await db
      .select()
      .from(mesModelMappings)
      .where(eq(mesModelMappings.rawMesCode, rawMesCode));

    let kitSummary = null;
    if (mapping?.kitId) {
      const allKits = await getKitInventorySummary();
      kitSummary = allKits.find((k) => k.kitId === mapping.kitId) ?? null;
    }

    res.json({
      rawMesCode,
      totalProduction,
      totalPlan,
      totalRepair,
      ecart: totalProduction - totalPlan,
      tauxRealisation: totalPlan > 0 ? Number(((totalProduction / totalPlan) * 100).toFixed(1)) : 0,
      dailyHistory: rows,
      monthlyHistory: Array.from(monthlyMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
      byLine: Array.from(byLineMap.values()),
      associatedKit: kitSummary,
    });
  } catch (error) {
    console.error('Model drilldown error:', error);
    res.status(500).json({ error: 'Erreur lors de la récupération du détail modèle.' });
  }
});

// PROD PAR LIGNE
productionRoutes.get('/by-line', requireAuth, requirePermission('production.view'), async (req, res) => {
  try {
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';

    const conds = [];
    if (startDate) conds.push(gte(productionRecords.workDate, startDate));
    if (endDate) conds.push(lte(productionRecords.workDate, endDate));
    if (month) conds.push(sql`${productionRecords.workDate} LIKE ${month + '%'}`);

    const [lines, prods] = await Promise.all([
      db.select().from(productionLines).orderBy(productionLines.code),
      db
        .select()
        .from(productionRecords)
        .where(conds.length ? and(...conds) : undefined),
    ]);

    const result = lines.map((line) => {
      const lineProds = prods.filter((p) => p.productionLineId === line.id);
      const totalReal = lineProds.reduce((s, p) => s + p.realQty, 0);
      const totalPlan = lineProds.reduce((s, p) => s + p.planQty, 0);
      const totalRepair = lineProds.reduce((s, p) => s + p.repairQty, 0);

      const dailyMap = new Map<string, { date: string; realQty: number; planQty: number }>();
      const monthlyMap = new Map<string, { month: string; realQty: number; planQty: number }>();
      const modelDistMap = new Map<string, { rawMesCode: string; realQty: number; planQty: number }>();

      for (const p of lineProds) {
        const d = dailyMap.get(p.workDate) ?? { date: p.workDate, realQty: 0, planQty: 0 };
        d.realQty += p.realQty;
        d.planQty += p.planQty;
        dailyMap.set(p.workDate, d);

        const mKey = p.workDate.slice(0, 7);
        const m = monthlyMap.get(mKey) ?? { month: mKey, realQty: 0, planQty: 0 };
        m.realQty += p.realQty;
        m.planQty += p.planQty;
        monthlyMap.set(mKey, m);

        const md = modelDistMap.get(p.rawMesCode) ?? { rawMesCode: p.rawMesCode, realQty: 0, planQty: 0 };
        md.realQty += p.realQty;
        md.planQty += p.planQty;
        modelDistMap.set(p.rawMesCode, md);
      }

      return {
        lineId: line.id,
        code: line.code,
        name: line.name,
        isActive: line.isActive,
        totalReal,
        totalPlan,
        totalRepair,
        gap: totalReal - totalPlan,
        achievementRate: totalPlan > 0 ? Number(((totalReal / totalPlan) * 100).toFixed(1)) : 0,
        daily: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
        monthly: Array.from(monthlyMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
        modelDistribution: Array.from(modelDistMap.values()).sort((a, b) => b.realQty - a.realQty),
      };
    });

    res.json({ lines: result });
  } catch (error) {
    console.error('Prod by line error:', error);
    res.status(500).json({ error: 'Erreur lors de l’analyse par ligne.' });
  }
});

// PRODUCTION PLANNING — DAILY TARGETS & MONTHLY TARGETS (INTEGRATED WITH ACTUAL PRODUCTION)
function classifyTargetStatus(actualQty: number, targetQty: number): 'ABOVE' | 'EQUAL' | 'BELOW' | 'NO_TARGET' {
  if (targetQty <= 0) return 'NO_TARGET';
  if (actualQty > targetQty) return 'ABOVE';
  if (actualQty === targetQty) return 'EQUAL';
  return 'BELOW';
}

productionRoutes.get('/planning', requireAuth, requirePermission('planning.view'), async (req, res) => {
  try {
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    const lineId = req.query.lineId ? Number(req.query.lineId) : undefined;
    const brandId = req.query.brandId ? Number(req.query.brandId) : undefined;

    const [dTargetsAll, mTargetsAll, allProds, lines, allBrands] = await Promise.all([
      db.select().from(dailyTargets).orderBy(desc(dailyTargets.targetDate), desc(dailyTargets.id)),
      db.select().from(monthlyTargets).orderBy(desc(monthlyTargets.targetMonth), desc(monthlyTargets.id)),
      db.select().from(productionRecords),
      db.select().from(productionLines),
      db.select().from(brands),
    ]);

    const lineById = new Map(lines.map((l) => [l.id, l.code]));
    const brandById = new Map(allBrands.map((b) => [b.id, b.name]));

    const dTargets = dTargetsAll.filter((t) => {
      if (startDate && t.targetDate < startDate) return false;
      if (endDate && t.targetDate > endDate) return false;
      if (month && !t.targetDate.startsWith(month)) return false;
      if (lineId && Number.isFinite(lineId) && t.productionLineId !== lineId) return false;
      if (brandId && Number.isFinite(brandId) && t.brandId !== brandId) return false;
      return true;
    });

    const mTargets = mTargetsAll.filter((t) => {
      if (month && t.targetMonth !== month) return false;
      if (lineId && Number.isFinite(lineId) && t.productionLineId !== lineId) return false;
      if (brandId && Number.isFinite(brandId) && t.brandId !== brandId) return false;
      return true;
    });

    const matchedDailyProdIds = new Set<number>();
    const dailyComparison = dTargets.map((t) => {
      const matchingProds = allProds.filter((p) => {
        if (p.workDate !== t.targetDate) return false;
        if (t.productionLineId && p.productionLineId !== t.productionLineId) return false;
        if (t.rawMesCode && p.rawMesCode !== t.rawMesCode) return false;
        if (t.brandId && p.brandId !== t.brandId) return false;
        return true;
      });
      for (const p of matchingProds) {
        matchedDailyProdIds.add(p.id);
      }
      const actualQty = matchingProds.reduce((s, p) => s + p.realQty, 0);
      const gap = actualQty - t.targetQty;
      const rate = t.targetQty > 0 ? Number(((actualQty / t.targetQty) * 100).toFixed(1)) : 0;

      return {
        ...t,
        lineCode: t.productionLineId ? lineById.get(t.productionLineId) ?? '' : 'Toutes',
        brandName: t.brandId ? brandById.get(t.brandId) ?? '' : 'Toutes',
        actualQty,
        gap,
        rate,
        status: classifyTargetStatus(actualQty, t.targetQty),
      };
    });

    // Build chronological Daily Planning vs Actual Chart across dates having a plan or production
    const chartMap = new Map<string, { date: string; plannedQty: number; actualQty: number }>();
    for (const t of dTargets) {
      const cur = chartMap.get(t.targetDate) ?? { date: t.targetDate, plannedQty: 0, actualQty: 0 };
      cur.plannedQty += t.targetQty;
      chartMap.set(t.targetDate, cur);
    }
    const filteredProdsForChart = allProds.filter((p) => {
      if (startDate && p.workDate < startDate) return false;
      if (endDate && p.workDate > endDate) return false;
      if (month && !p.workDate.startsWith(month)) return false;
      if (lineId && Number.isFinite(lineId) && p.productionLineId !== lineId) return false;
      if (brandId && Number.isFinite(brandId) && p.brandId !== brandId) return false;
      return true;
    });
    for (const p of filteredProdsForChart) {
      const cur = chartMap.get(p.workDate) ?? { date: p.workDate, plannedQty: 0, actualQty: 0 };
      cur.actualQty += p.realQty;
      chartMap.set(p.workDate, cur);
    }
    const dailyChart = Array.from(chartMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        ...d,
        gap: d.actualQty - d.plannedQty,
        rate: d.plannedQty > 0 ? Number(((d.actualQty / d.plannedQty) * 100).toFixed(1)) : 0,
        status: classifyTargetStatus(d.actualQty, d.plannedQty),
      }));

    const dailyPlannedTotal = dTargets.reduce((s, t) => s + t.targetQty, 0);
    const dailyActualTotal =
      dTargets.length > 0
        ? allProds
            .filter((p) => matchedDailyProdIds.has(p.id))
            .reduce((s, p) => s + p.realQty, 0)
        : filteredProdsForChart.reduce((s, p) => s + p.realQty, 0);
    const dailyGap = dailyActualTotal - dailyPlannedTotal;
    const dailyRate =
      dailyPlannedTotal > 0 ? Number(((dailyActualTotal / dailyPlannedTotal) * 100).toFixed(1)) : 0;

    const matchedMonthlyProdIds = new Set<number>();
    const monthlyComparison = mTargets.map((t) => {
      const matchingProds = allProds.filter((p) => {
        if (!p.workDate.startsWith(t.targetMonth)) return false;
        if (t.productionLineId && p.productionLineId !== t.productionLineId) return false;
        if (t.rawMesCode && p.rawMesCode !== t.rawMesCode) return false;
        if (t.brandId && p.brandId !== t.brandId) return false;
        return true;
      });
      for (const p of matchingProds) {
        matchedMonthlyProdIds.add(p.id);
      }
      const actualQty = matchingProds.reduce((s, p) => s + p.realQty, 0);
      const gap = actualQty - t.targetQty;
      const rate = t.targetQty > 0 ? Number(((actualQty / t.targetQty) * 100).toFixed(1)) : 0;

      return {
        ...t,
        lineCode: t.productionLineId ? lineById.get(t.productionLineId) ?? '' : 'Toutes',
        brandName: t.brandId ? brandById.get(t.brandId) ?? '' : 'Toutes',
        actualQty,
        gap,
        rate,
        status: classifyTargetStatus(actualQty, t.targetQty),
      };
    });

    const monthlyPlannedTotal = mTargets.reduce((s, t) => s + t.targetQty, 0);
    const monthlyActualTotal =
      mTargets.length > 0
        ? allProds
            .filter((p) => matchedMonthlyProdIds.has(p.id))
            .reduce((s, p) => s + p.realQty, 0)
        : 0;
    const monthlyGap = monthlyActualTotal - monthlyPlannedTotal;
    const monthlyRate =
      monthlyPlannedTotal > 0
        ? Number(((monthlyActualTotal / monthlyPlannedTotal) * 100).toFixed(1))
        : 0;

    res.json({
      dailyTargets: dailyComparison,
      monthlyTargets: monthlyComparison,
      dailyChart,
      dailySummary: {
        plannedQty: dailyPlannedTotal,
        actualQty: dailyActualTotal,
        gap: dailyGap,
        rate: dailyRate,
        status: classifyTargetStatus(dailyActualTotal, dailyPlannedTotal),
        aboveCount: dailyComparison.filter((d) => d.status === 'ABOVE').length,
        equalCount: dailyComparison.filter((d) => d.status === 'EQUAL').length,
        belowCount: dailyComparison.filter((d) => d.status === 'BELOW').length,
      },
      monthlySummary: {
        plannedQty: monthlyPlannedTotal,
        actualQty: monthlyActualTotal,
        gap: monthlyGap,
        rate: monthlyRate,
        status: classifyTargetStatus(monthlyActualTotal, monthlyPlannedTotal),
        aboveCount: monthlyComparison.filter((m) => m.status === 'ABOVE').length,
        equalCount: monthlyComparison.filter((m) => m.status === 'EQUAL').length,
        belowCount: monthlyComparison.filter((m) => m.status === 'BELOW').length,
      },
    });
  } catch (error) {
    console.error('Planning fetch error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement du plan de production.' });
  }
});

productionRoutes.post('/planning/daily', requireAuth, requirePermission('planning.write'), async (req: AuthRequest, res) => {
  try {
    const targetDate = normalizeWorkDate(req.body.targetDate);
    const rawMesCode = String(req.body.rawMesCode ?? '').trim();
    const productionLineId = req.body.productionLineId ? Number(req.body.productionLineId) : null;
    const brandId = req.body.brandId ? Number(req.body.brandId) : null;
    const targetQty = Number(req.body.targetQty);
    const notes = String(req.body.notes ?? '').trim();

    if (!targetDate || !Number.isInteger(targetQty) || targetQty <= 0) {
      res.status(400).json({ error: 'Date cible et objectif > 0 obligatoires.' });
      return;
    }

    const [created] = await db
      .insert(dailyTargets)
      .values({
        targetDate,
        rawMesCode,
        productionLineId,
        brandId,
        targetQty,
        notes,
        createdById: req.authUser!.id,
      })
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.matricule,
      operationType: 'CREATE',
      entityType: 'daily_targets',
      entityId: created.id,
      newValue: created,
      details: `Objectif journalier ${targetDate} : ${targetQty} unités`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create daily target error:', error);
    res.status(500).json({ error: 'Erreur lors de la création de l’objectif journalier.' });
  }
});

productionRoutes.post('/planning/monthly', requireAuth, requirePermission('planning.write'), async (req: AuthRequest, res) => {
  try {
    const targetMonth = String(req.body.targetMonth ?? '').trim();
    const rawMesCode = String(req.body.rawMesCode ?? '').trim();
    const productionLineId = req.body.productionLineId ? Number(req.body.productionLineId) : null;
    const brandId = req.body.brandId ? Number(req.body.brandId) : null;
    const targetQty = Number(req.body.targetQty);
    const notes = String(req.body.notes ?? '').trim();

    if (!/^\d{4}-\d{2}$/.test(targetMonth) || !Number.isInteger(targetQty) || targetQty <= 0) {
      res.status(400).json({ error: 'Mois (AAAA-MM) et objectif > 0 obligatoires.' });
      return;
    }

    const [created] = await db
      .insert(monthlyTargets)
      .values({
        targetMonth,
        rawMesCode,
        productionLineId,
        brandId,
        targetQty,
        notes,
        createdById: req.authUser!.id,
      })
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.matricule,
      operationType: 'CREATE',
      entityType: 'monthly_targets',
      entityId: created.id,
      newValue: created,
      details: `Objectif mensuel ${targetMonth} : ${targetQty} unités`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create monthly target error:', error);
    res.status(500).json({ error: 'Erreur lors de la création de l’objectif mensuel.' });
  }
});

productionRoutes.patch('/planning/:level/:id', requireAuth, requirePermission('planning.write'), async (req: AuthRequest, res) => {
  try {
    const level = req.params.level;
    const id = Number(req.params.id);
    const targetQty = Number(req.body.targetQty);
    const notes = req.body.notes !== undefined ? String(req.body.notes) : undefined;

    if (!Number.isInteger(targetQty) || targetQty <= 0) {
      res.status(400).json({ error: 'Quantité objectif invalide.' });
      return;
    }

    if (level === 'daily') {
      const [existing] = await db.select().from(dailyTargets).where(eq(dailyTargets.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Objectif introuvable.' });
        return;
      }
      const nextDate = req.body.targetDate ? normalizeWorkDate(req.body.targetDate) ?? existing.targetDate : existing.targetDate;
      const [updated] = await db
        .update(dailyTargets)
        .set({ targetDate: nextDate, targetQty, notes: notes ?? existing.notes, updatedAt: new Date() })
        .where(eq(dailyTargets.id, id))
        .returning();

      await writeAuditLog(db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'UPDATE',
        entityType: 'daily_targets',
        entityId: id,
        previousValue: existing,
        newValue: updated,
        details: `Modification objectif journalier #${id}`,
      });
      res.json(updated);
      return;
    }

    if (level === 'monthly') {
      const [existing] = await db.select().from(monthlyTargets).where(eq(monthlyTargets.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Objectif introuvable.' });
        return;
      }
      const [updated] = await db
        .update(monthlyTargets)
        .set({ targetQty, notes: notes ?? existing.notes, updatedAt: new Date() })
        .where(eq(monthlyTargets.id, id))
        .returning();

      await writeAuditLog(db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'UPDATE',
        entityType: 'monthly_targets',
        entityId: id,
        previousValue: existing,
        newValue: updated,
        details: `Modification objectif mensuel #${id}`,
      });
      res.json(updated);
      return;
    }

    res.status(400).json({ error: 'Niveau de planification invalide.' });
  } catch (error) {
    console.error('Update target error:', error);
    res.status(500).json({ error: 'Erreur lors de la modification de l’objectif.' });
  }
});

productionRoutes.delete('/planning/:level/:id', requireAuth, requirePermission('planning.write'), async (req: AuthRequest, res) => {
  try {
    const level = req.params.level;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }

    if (level === 'daily') {
      const [existing] = await db.select().from(dailyTargets).where(eq(dailyTargets.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Objectif introuvable.' });
        return;
      }
      await db.delete(dailyTargets).where(eq(dailyTargets.id, id));
      await writeAuditLog(db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'DELETE',
        entityType: 'daily_targets',
        entityId: id,
        previousValue: existing,
        details: `Suppression objectif journalier ${existing.targetDate} (${existing.targetQty} unités)`,
      });
      res.json({ ok: true });
      return;
    }

    if (level === 'monthly') {
      const [existing] = await db.select().from(monthlyTargets).where(eq(monthlyTargets.id, id));
      if (!existing) {
        res.status(404).json({ error: 'Objectif introuvable.' });
        return;
      }
      await db.delete(monthlyTargets).where(eq(monthlyTargets.id, id));
      await writeAuditLog(db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'DELETE',
        entityType: 'monthly_targets',
        entityId: id,
        previousValue: existing,
        details: `Suppression objectif mensuel ${existing.targetMonth} (${existing.targetQty} unités)`,
      });
      res.json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Niveau de planification invalide.' });
  } catch (error) {
    console.error('Delete target error:', error);
    res.status(500).json({ error: 'Erreur lors de la suppression de l’objectif.' });
  }
});

// Admin delete production record (restores Kit stock via compensating ledger delta)
productionRoutes.delete('/records/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.authUser?.roleCode !== 'ADMINISTRATEUR') {
      res.status(403).json({ error: 'Privilèges Admin requis pour supprimer une production.' });
      return;
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }

    await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(productionRecords).where(eq(productionRecords.id, id));
      if (!existing) {
        throw new Error('NOT_FOUND');
      }

      if (existing.kitId && existing.realQty > 0) {
        await applyInventoryDelta(tx as unknown as typeof db, {
          kitId: existing.kitId,
          transactionDate: existing.workDate,
          transactionType: 'CORRECTION_PRODUCTION',
          referenceType: 'MANUAL_CORRECTION',
          referenceCode: `DEL-PROD-${id}`,
          referenceId: id,
          qtyIn: existing.realQty,
          qtyOut: 0,
          notes: `Annulation production ${existing.rawMesCode} du ${existing.workDate}`,
          userId: req.authUser!.id,
          username: req.authUser!.matricule,
        });
      }

      await tx.delete(productionRecords).where(eq(productionRecords.id, id));

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.matricule,
        operationType: 'DELETE',
        entityType: 'production_records',
        entityId: id,
        previousValue: existing,
        details: `Suppression enregistrement production ${existing.rawMesCode} le ${existing.workDate}`,
      });
    });

    res.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Enregistrement de production introuvable.' });
      return;
    }
    console.error('Delete production record error:', error);
    res.status(500).json({ error: 'Erreur lors de la suppression de l’enregistrement.' });
  }
});
