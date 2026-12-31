import { Router } from 'express';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  brands,
  dailyTargets,
  inventoryTransactions,
  kits,
  mesImports,
  mesModelMappings,
  monthlyTargets,
  productionLines,
  productionRecords,
} from '../db/schema.ts';
import { requireAuth, requirePermission } from '../middleware/auth.ts';
import { getKitInventorySummary } from '../services/inventoryEngine.ts';

export const dashboardRoutes = Router();

dashboardRoutes.get(
  '/',
  requireAuth,
  requirePermission('dashboard.view'),
  async (req, res) => {
    try {
      const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
      const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
      const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
      const year = typeof req.query.year === 'string' ? req.query.year.trim() : '';
      const brandId = req.query.brandId ? Number(req.query.brandId) : undefined;
      const lineId = req.query.lineId ? Number(req.query.lineId) : undefined;
      const kitId = req.query.kitId ? Number(req.query.kitId) : undefined;
      const modelCode = typeof req.query.modelCode === 'string' ? req.query.modelCode.trim() : '';

      const todayStr = new Date().toISOString().slice(0, 10);
      const currentMonthStr = todayStr.slice(0, 7);

      const prodConditions = [];
      if (startDate) prodConditions.push(gte(productionRecords.workDate, startDate));
      if (endDate) prodConditions.push(lte(productionRecords.workDate, endDate));
      if (month) prodConditions.push(sql`${productionRecords.workDate} LIKE ${month + '%'}`);
      else if (year) prodConditions.push(sql`${productionRecords.workDate} LIKE ${year + '%'}`);
      if (brandId && Number.isFinite(brandId)) prodConditions.push(eq(productionRecords.brandId, brandId));
      if (lineId && Number.isFinite(lineId)) prodConditions.push(eq(productionRecords.productionLineId, lineId));
      if (kitId && Number.isFinite(kitId)) prodConditions.push(eq(productionRecords.kitId, kitId));
      if (modelCode) prodConditions.push(eq(productionRecords.rawMesCode, modelCode));

      const filteredProduction = await db
        .select({
          id: productionRecords.id,
          workDate: productionRecords.workDate,
          rawMesCode: productionRecords.rawMesCode,
          brandId: productionRecords.brandId,
          brandName: productionRecords.brandName,
          productionLineId: productionRecords.productionLineId,
          lineCode: productionLines.code,
          kitId: productionRecords.kitId,
          planQty: productionRecords.planQty,
          realQty: productionRecords.realQty,
          repairQty: productionRecords.repairQty,
        })
        .from(productionRecords)
        .leftJoin(productionLines, eq(productionRecords.productionLineId, productionLines.id))
        .where(prodConditions.length ? and(...prodConditions) : undefined)
        .orderBy(productionRecords.workDate);

      let productionTotale = 0;
      let productionToday = 0;
      let productionMonth = 0;
      let planTotal = 0;
      let totalRepairQty = 0;

      const dailyMap = new Map<string, { date: string; realQty: number; planQty: number; repairQty: number }>();
      const monthlyMap = new Map<string, { month: string; realQty: number; planQty: number; repairQty: number }>();
      const lineMap = new Map<string, { lineCode: string; realQty: number; planQty: number; repairQty: number }>();
      const modelMap = new Map<string, { model: string; realQty: number; planQty: number; repairQty: number }>();
      const brandMap = new Map<string, { brand: string; realQty: number; planQty: number }>();

      for (const r of filteredProduction) {
        productionTotale += r.realQty;
        planTotal += r.planQty;
        totalRepairQty += r.repairQty;
        if (r.workDate === todayStr) productionToday += r.realQty;
        if (r.workDate.startsWith(currentMonthStr)) productionMonth += r.realQty;

        const d = dailyMap.get(r.workDate) ?? { date: r.workDate, realQty: 0, planQty: 0, repairQty: 0 };
        d.realQty += r.realQty;
        d.planQty += r.planQty;
        d.repairQty += r.repairQty;
        dailyMap.set(r.workDate, d);

        const mKey = r.workDate.slice(0, 7);
        const m = monthlyMap.get(mKey) ?? { month: mKey, realQty: 0, planQty: 0, repairQty: 0 };
        m.realQty += r.realQty;
        m.planQty += r.planQty;
        m.repairQty += r.repairQty;
        monthlyMap.set(mKey, m);

        const lKey = r.lineCode ?? `L-${r.productionLineId}`;
        const l = lineMap.get(lKey) ?? { lineCode: lKey, realQty: 0, planQty: 0, repairQty: 0 };
        l.realQty += r.realQty;
        l.planQty += r.planQty;
        l.repairQty += r.repairQty;
        lineMap.set(lKey, l);

        const mod = modelMap.get(r.rawMesCode) ?? { model: r.rawMesCode, realQty: 0, planQty: 0, repairQty: 0 };
        mod.realQty += r.realQty;
        mod.planQty += r.planQty;
        mod.repairQty += r.repairQty;
        modelMap.set(r.rawMesCode, mod);

        const bKey = r.brandName || 'CONDOR';
        const b = brandMap.get(bKey) ?? { brand: bKey, realQty: 0, planQty: 0 };
        b.realQty += r.realQty;
        b.planQty += r.planQty;
        brandMap.set(bKey, b);
      }

      // Kit inventory summary respecting brand/kit filter
      const kitSummaries = await getKitInventorySummary({
        brandId: brandId && Number.isFinite(brandId) ? brandId : undefined,
      });
      const filteredKits = kitId && Number.isFinite(kitId)
        ? kitSummaries.filter((k) => k.kitId === kitId)
        : kitSummaries;

      const totalArrivage = filteredKits.reduce((sum, k) => sum + k.totalArrivage, 0);
      const restKitTotal = filteredKits.reduce((sum, k) => sum + k.restKit, 0);

      const ecartPlanReal = productionTotale - planTotal;
      const tauxRealisation = planTotal > 0 ? Number(((productionTotale / planTotal) * 100).toFixed(1)) : 0;

      // Operational Alerts Center (real DB checks)
      const alerts: Array<{
        id: string;
        severity: 'CRITICAL' | 'WARNING' | 'INFO';
        category: string;
        title: string;
        description: string;
        module: string;
      }> = [];

      for (const k of kitSummaries) {
        if (k.restKit < 0) {
          alerts.push({
            id: `neg-kit-${k.kitId}`,
            severity: 'CRITICAL',
            category: 'Solde Kit Négatif',
            title: `Solde négatif sur ${k.kitName}`,
            description: `Reste Kit : ${k.restKit} unités (Arrivage ${k.totalArrivage} / Production ${k.totalProduction}). Vérifiez les arrivages ou le mapping.`,
            module: 'kits',
          });
        } else if (k.restKit <= k.minStockThreshold) {
          alerts.push({
            id: `low-kit-${k.kitId}`,
            severity: 'WARNING',
            category: 'Stock Kit Bas',
            title: `Stock bas sur ${k.kitName}`,
            description: `Reste : ${k.restKit} unités (seuil minimum : ${k.minStockThreshold}).`,
            module: 'kits',
          });
        }
      }

      const unmappedModels = await db
        .select()
        .from(mesModelMappings)
        .where(eq(mesModelMappings.isMapped, false));

      if (unmappedModels.length > 0) {
        alerts.push({
          id: 'unmapped-models',
          severity: 'WARNING',
          category: 'Modèles MES Inconnus / Non Mappés',
          title: `${unmappedModels.length} code(s) MES sans mapping Kit`,
          description: `Codes concernés : ${unmappedModels.slice(0, 4).map((m) => m.rawMesCode).join(', ')}${unmappedModels.length > 4 ? '…' : ''}.`,
          module: 'masterdata',
        });
      }

      const unmappedProdCountRes = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(productionRecords)
        .where(sql`${productionRecords.kitId} IS NULL`);
      const unmappedProdCount = unmappedProdCountRes[0]?.count ?? 0;
      if (unmappedProdCount > 0) {
        alerts.push({
          id: 'unmapped-prod-records',
          severity: 'WARNING',
          category: 'Incohérence Mapping Kit',
          title: `${unmappedProdCount} enregistrement(s) de production sans Kit associé`,
          description: `La consommation de Kit n’a pas encore été déduite pour ces lignes.`,
          module: 'masterdata',
        });
      }

      const recentImports = await db
        .select()
        .from(mesImports)
        .orderBy(desc(mesImports.id))
        .limit(5);

      for (const imp of recentImports) {
        if (imp.conflictRows > 0 || imp.invalidRows > 0) {
          alerts.push({
            id: `imp-${imp.id}`,
            severity: imp.invalidRows > 0 ? 'WARNING' : 'INFO',
            category: 'Import MES',
            title: `Import ${imp.importRef} : ${imp.conflictRows} conflit(s), ${imp.invalidRows} invalide(s)`,
            description: `Fichier ${imp.filename} (${imp.importedRows}/${imp.totalRows} lignes intégrées).`,
            module: 'mes-import',
          });
        }
      }

      const activeLines = await db.select().from(productionLines).where(eq(productionLines.isActive, true));
      const monthTargets = await db
        .select()
        .from(monthlyTargets)
        .where(eq(monthlyTargets.targetMonth, currentMonthStr));
      const linesWithTarget = new Set(monthTargets.map((t) => t.productionLineId));
      const linesWithoutTarget = activeLines.filter((l) => !linesWithTarget.has(l.id));
      if (linesWithoutTarget.length > 0 && filteredProduction.length > 0) {
        alerts.push({
          id: 'missing-monthly-targets',
          severity: 'INFO',
          category: 'Objectifs Manquants',
          title: `Objectif mensuel manquant (${currentMonthStr})`,
          description: `Lignes sans objectif ce mois : ${linesWithoutTarget.map((l) => l.code).join(', ')}.`,
          module: 'planning',
        });
      }

      const missingPlanCount = filteredProduction.filter((p) => p.realQty > 0 && p.planQty === 0).length;
      if (missingPlanCount > 0) {
        alerts.push({
          id: 'missing-plan-qty',
          severity: 'INFO',
          category: 'Objectif Journalier Manquant',
          title: `${missingPlanCount} ligne(s) de production sans Plan Qty`,
          description: `Le taux de réalisation nécessite un objectif Plan Qty > 0.`,
          module: 'production',
        });
      }

      // Filter metadata for dropdowns
      const [allBrands, allLines, allKits, distinctModels] = await Promise.all([
        db.select().from(brands),
        db.select().from(productionLines),
        db.select({ id: kits.id, kitName: kits.kitName, variant: kits.variant }).from(kits),
        db
          .selectDistinct({ rawMesCode: productionRecords.rawMesCode })
          .from(productionRecords),
      ]);

      // Also fetch latest 6 inventory transactions for quick audit visibility
      const recentTransactions = await db
        .select({
          id: inventoryTransactions.id,
          transactionDate: inventoryTransactions.transactionDate,
          kitName: kits.kitName,
          transactionType: inventoryTransactions.transactionType,
          qtyIn: inventoryTransactions.qtyIn,
          qtyOut: inventoryTransactions.qtyOut,
          runningBalance: inventoryTransactions.runningBalance,
          referenceCode: inventoryTransactions.referenceCode,
        })
        .from(inventoryTransactions)
        .innerJoin(kits, eq(inventoryTransactions.kitId, kits.id))
        .orderBy(desc(inventoryTransactions.id))
        .limit(8);

      // Planning vs Actual Production Dashboard (computed directly from daily_targets + filteredProduction)
      const targetConds = [];
      if (startDate) targetConds.push(gte(dailyTargets.targetDate, startDate));
      if (endDate) targetConds.push(lte(dailyTargets.targetDate, endDate));
      if (month) targetConds.push(sql`${dailyTargets.targetDate} LIKE ${month + '%'}`);
      else if (year) targetConds.push(sql`${dailyTargets.targetDate} LIKE ${year + '%'}`);
      if (brandId && Number.isFinite(brandId)) targetConds.push(eq(dailyTargets.brandId, brandId));
      if (lineId && Number.isFinite(lineId)) targetConds.push(eq(dailyTargets.productionLineId, lineId));
      if (modelCode) targetConds.push(eq(dailyTargets.rawMesCode, modelCode));

      const filteredTargets = await db
        .select()
        .from(dailyTargets)
        .where(targetConds.length ? and(...targetConds) : undefined)
        .orderBy(dailyTargets.targetDate);

      const classifyTargetStatus = (actual: number, planned: number): 'ABOVE' | 'EQUAL' | 'BELOW' | 'NO_TARGET' => {
        if (planned <= 0) return 'NO_TARGET';
        if (actual > planned) return 'ABOVE';
        if (actual === planned) return 'EQUAL';
        return 'BELOW';
      };

      const plannedByDate = new Map<string, number>();
      const matchedProdByDate = new Map<string, Map<number, number>>();
      let planningTargetsAbove = 0;
      let planningTargetsEqual = 0;
      let planningTargetsBelow = 0;

      for (const t of filteredTargets) {
        plannedByDate.set(t.targetDate, (plannedByDate.get(t.targetDate) ?? 0) + t.targetQty);
        const matchingProds = filteredProduction.filter((p) => {
          if (p.workDate !== t.targetDate) return false;
          if (t.rawMesCode && p.rawMesCode !== t.rawMesCode) return false;
          if (t.productionLineId && p.productionLineId !== t.productionLineId) return false;
          if (t.brandId && p.brandId !== t.brandId) return false;
          return true;
        });
        const targetActual = matchingProds.reduce((sum, p) => sum + p.realQty, 0);
        const tStatus = classifyTargetStatus(targetActual, t.targetQty);
        if (tStatus === 'ABOVE') planningTargetsAbove += 1;
        else if (tStatus === 'EQUAL') planningTargetsEqual += 1;
        else if (tStatus === 'BELOW') planningTargetsBelow += 1;

        const dateMatched = matchedProdByDate.get(t.targetDate) ?? new Map<number, number>();
        for (const p of matchingProds) {
          dateMatched.set(p.id, p.realQty);
        }
        matchedProdByDate.set(t.targetDate, dateMatched);
      }

      const allComparisonDates = Array.from(
        new Set([...plannedByDate.keys(), ...dailyMap.keys()]),
      ).sort((a, b) => a.localeCompare(b));

      const dailyComparison = allComparisonDates.map((date) => {
        const plannedQty = plannedByDate.get(date) ?? 0;
        const actualQty = dailyMap.get(date)?.realQty ?? 0;
        const gap = actualQty - plannedQty;
        const rate = plannedQty > 0 ? Number(((actualQty / plannedQty) * 100).toFixed(1)) : 0;
        return {
          date,
          plannedQty,
          actualQty,
          gap,
          rate,
          status: classifyTargetStatus(actualQty, plannedQty),
        };
      });

      const plannedTotalTargets = filteredTargets.reduce((sum, t) => sum + t.targetQty, 0);
      const actualMatchedIds = new Set<number>();
      let actualAgainstTargets = 0;
      for (const map of matchedProdByDate.values()) {
        for (const [prodId, qty] of map.entries()) {
          if (!actualMatchedIds.has(prodId)) {
            actualMatchedIds.add(prodId);
            actualAgainstTargets += qty;
          }
        }
      }

      const effectivePlanned = plannedTotalTargets > 0 ? plannedTotalTargets : planTotal;
      const effectiveActual = plannedTotalTargets > 0 ? actualAgainstTargets : productionTotale;
      const planningGap = effectiveActual - effectivePlanned;
      const planningAchievementRate =
        effectivePlanned > 0 ? Number(((effectiveActual / effectivePlanned) * 100).toFixed(1)) : 0;

      res.json({
        kpis: {
          productionTotale,
          productionToday,
          productionMonth,
          totalArrivage,
          restKitTotal,
          planTotal,
          ecartPlanReal,
          tauxRealisation,
          totalRepairQty,
        },
        planningDashboard: {
          source: plannedTotalTargets > 0 ? 'daily_targets' : 'mes_plan',
          targetCount: filteredTargets.length,
          plannedQty: effectivePlanned,
          actualQty: effectiveActual,
          gap: planningGap,
          achievementRate: planningAchievementRate,
          status: classifyTargetStatus(effectiveActual, effectivePlanned),
          targetsAbove: planningTargetsAbove,
          targetsEqual: planningTargetsEqual,
          targetsBelow: planningTargetsBelow,
          dailyComparison,
        },
        charts: {
          dailyEvolution: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
          monthlyEvolution: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
          byLine: Array.from(lineMap.values()).map((l) => ({
            ...l,
            ecart: l.realQty - l.planQty,
            rate: l.planQty > 0 ? Number(((l.realQty / l.planQty) * 100).toFixed(1)) : 0,
          })),
          byModel: Array.from(modelMap.values())
            .sort((a, b) => b.realQty - a.realQty)
            .slice(0, 12),
          byBrand: Array.from(brandMap.values()),
          kitInventoryStatus: filteredKits.slice(0, 12).map((k) => ({
            kitName: k.kitName,
            variant: k.variant,
            totalArrivage: k.totalArrivage,
            totalProduction: k.totalProduction,
            restKit: k.restKit,
            minStockThreshold: k.minStockThreshold,
            stockState: k.stockState,
          })),
        },
        alerts,
        recentTransactions,
        filterOptions: {
          brands: allBrands,
          lines: allLines,
          kits: allKits,
          models: distinctModels.map((m) => m.rawMesCode),
        },
      });
    } catch (error) {
      console.error('Dashboard query error:', error);
      res.status(500).json({ error: 'Impossible de charger les indicateurs du tableau de bord.' });
    }
  },
);
