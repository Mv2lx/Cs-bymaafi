import * as XLSX from 'xlsx';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  brands,
  dailyTargets,
  kits,
  mesModelMappings,
  models,
  monthlyTargets,
  productionLines,
  productionRecords,
  shipmentDetails,
  shipments,
} from '../db/schema.ts';
import type { AuthenticatedUser } from '../middleware/auth.ts';
import { writeAuditLog } from './auditService.ts';
import { applyInventoryDelta } from './inventoryEngine.ts';

export function buildSampleMesWorkbookBuffer(): Buffer {
  const today = new Date();
  const fmt = (offsetDays: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - offsetDays);
    return d.toISOString().slice(0, 10);
  };

  const rows = [
    {
      'Line Sub': 'AC1',
      'Work Date': fmt(2),
      Model: 'CS12-ALX4T3-O',
      'Model Type Value': 'ALX4T3',
      Brand: 'CONDOR',
      'Real Production QTY': 500,
      'Plan Qty': 550,
      'Repair QTY': 12,
    },
    {
      'Line Sub': 'AC01',
      'Work Date': fmt(2),
      Model: 'CS12-ALX4T3-I',
      'Model Type Value': 'ALX4T3',
      Brand: 'CONDOR',
      'Real Production QTY': 480,
      'Plan Qty': 550,
      'Repair QTY': 8,
    },
    {
      'Line Sub': 'AC2',
      'Work Date': fmt(1),
      Model: 'CS12-ALX4T3-O',
      'Model Type Value': 'ALX4T3',
      Brand: 'CONDOR',
      'Real Production QTY': 400,
      'Plan Qty': 420,
      'Repair QTY': 5,
    },
    {
      'Line Sub': 'AC05',
      'Work Date': fmt(1),
      Model: 'AS-18UW4SXPHB01-O',
      'Model Type Value': 'UW4SXPHB01',
      Brand: 'CONDOR',
      'Real Production QTY': 310,
      'Plan Qty': 320,
      'Repair QTY': 4,
    },
    {
      'Line Sub': 'AC05',
      'Work Date': fmt(0),
      Model: 'AS-18UW4SXPHB01-I',
      'Model Type Value': 'UW4SXPHB01',
      Brand: 'CONDOR',
      'Real Production QTY': 295,
      'Plan Qty': 300,
      'Repair QTY': 3,
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'MES_Export');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildSampleShipmentWorkbookBuffer(): Buffer {
  const today = new Date().toISOString().slice(0, 10);
  const rows = [
    {
      'Date Arrivage': today,
      'Numéro BL': 'BL-2026-8841',
      'Numéro BC': 'BC-2026-4410',
      Fournisseur: 'GREE / CONDOR CKD',
      'Nom Kit': 'CS12-ALX4T3-O',
      'Quantité Reçue': 2000,
      Observations: 'Arrivage unité extérieure 12KBTU',
    },
    {
      'Date Arrivage': today,
      'Numéro BL': 'BL-2026-8841',
      'Numéro BC': 'BC-2026-4410',
      Fournisseur: 'GREE / CONDOR CKD',
      'Nom Kit': 'CS12-ALX4T3-I',
      'Quantité Reçue': 2000,
      Observations: 'Arrivage unité intérieure 12KBTU',
    },
    {
      'Date Arrivage': today,
      'Numéro BL': 'BL-2026-8842',
      'Numéro BC': 'BC-2026-4415',
      Fournisseur: 'HISENSE / CONDOR CKD',
      'Nom Kit': 'AS-18UW4SXPHB01-O',
      'Quantité Reçue': 1200,
      Observations: 'Arrivage unité extérieure 18KBTU',
    },
    {
      'Date Arrivage': today,
      'Numéro BL': 'BL-2026-8842',
      'Numéro BC': 'BC-2026-4415',
      Fournisseur: 'HISENSE / CONDOR CKD',
      'Nom Kit': 'AS-18UW4SXPHB01-I',
      'Quantité Reçue': 1200,
      Observations: 'Arrivage unité intérieure 18KBTU',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Arrivages');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/**
 * Explicitly triggered ONLY by an administrator when testing in Demo mode.
 */
export async function loadDemoDataset(user: AuthenticatedUser) {
  const existingShipments = await db.select().from(shipments).limit(1);
  if (existingShipments.length > 0) {
    throw new Error(
      'La base contient déjà des arrivages opérationnels. Le jeu de démonstration ne peut être chargé que sur une base vide.',
    );
  }

  const [condorBrand] = await db.select().from(brands).where(eq(brands.code, 'CS'));
  const lines = await db.select().from(productionLines);
  const ac1 = lines.find((l) => l.code === 'AC1');
  const ac2 = lines.find((l) => l.code === 'AC2');
  const ac05 = lines.find((l) => l.code === 'AC05');

  if (!condorBrand || !ac1 || !ac2 || !ac05) {
    throw new Error('Référentiel initial incomplet.');
  }

  const kitDefs = [
    { kitName: 'CS12-ALX4T3-O', capacity: '12', modelType: 'ALX4T3', variant: 'OUTDOOR', minStock: 300 },
    { kitName: 'CS12-ALX4T3-I', capacity: '12', modelType: 'ALX4T3', variant: 'INDOOR', minStock: 300 },
    { kitName: 'AS-18UW4SXPHB01-O', capacity: '18', modelType: 'UW4SXPHB01', variant: 'OUTDOOR', minStock: 200 },
    { kitName: 'AS-18UW4SXPHB01-I', capacity: '18', modelType: 'UW4SXPHB01', variant: 'INDOOR', minStock: 200 },
  ];

  await db.transaction(async (tx) => {
    const createdKits: Record<string, typeof kits.$inferSelect> = {};

    for (const kd of kitDefs) {
      await tx
        .insert(models)
        .values({
          code: kd.kitName,
          name: `${kd.modelType} ${kd.capacity}K ${kd.variant}`,
          brandId: condorBrand.id,
          capacityKbtu: kd.capacity,
          modelType: kd.modelType,
          variant: kd.variant,
        })
        .onConflictDoNothing({ target: models.code });

      const [modelRow] = await tx.select().from(models).where(eq(models.code, kd.kitName));

      await tx
        .insert(kits)
        .values({
          kitName: kd.kitName,
          modelId: modelRow?.id ?? null,
          brandId: condorBrand.id,
          capacity: kd.capacity,
          modelType: kd.modelType,
          variant: kd.variant,
          minStockThreshold: kd.minStock,
          status: 'ACTIF',
        })
        .onConflictDoNothing({ target: kits.kitName });

      const [kitRow] = await tx.select().from(kits).where(eq(kits.kitName, kd.kitName));
      if (kitRow) {
        createdKits[kd.kitName] = kitRow;
        await tx
          .insert(mesModelMappings)
          .values({
            rawMesCode: kd.kitName,
            modelId: modelRow?.id ?? null,
            kitId: kitRow.id,
            brandId: condorBrand.id,
            capacity: kd.capacity,
            modelType: kd.modelType,
            variant: kd.variant,
            isMapped: true,
            notes: 'Mapping standard démo',
            updatedById: user.id,
          })
          .onConflictDoNothing({ target: mesModelMappings.rawMesCode });
      }
    }

    const dayOffset = (d: number) => {
      const dt = new Date();
      dt.setDate(dt.getDate() - d);
      return dt.toISOString().slice(0, 10);
    };

    // Shipment 1 & 2 (exact example from specification: 2000 + 1500 = 3500)
    const [ship1] = await tx
      .insert(shipments)
      .values({
        shipmentRef: 'ARR-DEMO-001',
        arrivalDate: dayOffset(5),
        blNumber: 'BL-2026-0101',
        bcNumber: 'BC-2026-0045',
        supplier: 'CONDOR CKD SUPPLY',
        observations: 'Lot démonstration 1 — CS12 & AS18',
        createdById: user.id,
        createdByUsername: user.username,
      })
      .returning();

    const s1Items = [
      { kit: createdKits['CS12-ALX4T3-O'], qty: 2000 },
      { kit: createdKits['CS12-ALX4T3-I'], qty: 2000 },
      { kit: createdKits['AS-18UW4SXPHB01-O'], qty: 1000 },
      { kit: createdKits['AS-18UW4SXPHB01-I'], qty: 1000 },
    ];

    for (const item of s1Items) {
      await tx.insert(shipmentDetails).values({
        shipmentId: ship1.id,
        kitId: item.kit.id,
        kitNameSnapshot: item.kit.kitName,
        modelName: item.kit.modelType ?? '',
        brandName: 'CONDOR',
        quantityReceived: item.qty,
      });
      await applyInventoryDelta(tx as unknown as typeof db, {
        kitId: item.kit.id,
        transactionDate: ship1.arrivalDate,
        transactionType: 'ARRIVAGE',
        referenceType: 'SHIPMENT',
        referenceCode: `${ship1.shipmentRef} (${ship1.blNumber})`,
        referenceId: ship1.id,
        qtyIn: item.qty,
        qtyOut: 0,
        notes: 'Arrivage démo 1',
        userId: user.id,
        username: user.username,
      });
    }

    const [ship2] = await tx
      .insert(shipments)
      .values({
        shipmentRef: 'ARR-DEMO-002',
        arrivalDate: dayOffset(3),
        blNumber: 'BL-2026-0118',
        bcNumber: 'BC-2026-0052',
        supplier: 'CONDOR CKD SUPPLY',
        observations: 'Lot démonstration 2 — Réassort CS12-O',
        createdById: user.id,
        createdByUsername: user.username,
      })
      .returning();

    await tx.insert(shipmentDetails).values({
      shipmentId: ship2.id,
      kitId: createdKits['CS12-ALX4T3-O'].id,
      kitNameSnapshot: 'CS12-ALX4T3-O',
      modelName: 'ALX4T3',
      brandName: 'CONDOR',
      quantityReceived: 1500,
    });
    await applyInventoryDelta(tx as unknown as typeof db, {
      kitId: createdKits['CS12-ALX4T3-O'].id,
      transactionDate: ship2.arrivalDate,
      transactionType: 'ARRIVAGE',
      referenceType: 'SHIPMENT',
      referenceCode: `${ship2.shipmentRef} (${ship2.blNumber})`,
      referenceId: ship2.id,
      qtyIn: 1500,
      qtyOut: 0,
      notes: 'Arrivage démo 2',
      userId: user.id,
      username: user.username,
    });

    // Production records: CS12-ALX4T3-O 500 + 400 + 300 = 1200 => Rest = 2300
    const prodEntries = [
      { date: dayOffset(2), kit: 'CS12-ALX4T3-O', line: ac1, plan: 520, real: 500, repair: 11 },
      { date: dayOffset(1), kit: 'CS12-ALX4T3-O', line: ac1, plan: 450, real: 400, repair: 6 },
      { date: dayOffset(0), kit: 'CS12-ALX4T3-O', line: ac2, plan: 320, real: 300, repair: 4 },
      { date: dayOffset(2), kit: 'CS12-ALX4T3-I', line: ac1, plan: 520, real: 500, repair: 9 },
      { date: dayOffset(1), kit: 'CS12-ALX4T3-I', line: ac2, plan: 450, real: 430, repair: 5 },
      { date: dayOffset(1), kit: 'AS-18UW4SXPHB01-O', line: ac05, plan: 400, real: 420, repair: 7 },
      { date: dayOffset(0), kit: 'AS-18UW4SXPHB01-I', line: ac05, plan: 400, real: 380, repair: 6 },
    ];

    for (const p of prodEntries) {
      const k = createdKits[p.kit];
      const [rec] = await tx
        .insert(productionRecords)
        .values({
          workDate: p.date,
          rawMesCode: p.kit,
          modelId: k.modelId,
          brandId: condorBrand.id,
          brandName: 'CONDOR',
          productionLineId: p.line.id,
          rawLineSub: p.line.code,
          kitId: k.id,
          planQty: p.plan,
          realQty: p.real,
          repairQty: p.repair,
          source: 'MANUAL',
          createdById: user.id,
          updatedById: user.id,
        })
        .returning();

      await applyInventoryDelta(tx as unknown as typeof db, {
        kitId: k.id,
        transactionDate: p.date,
        transactionType: 'PRODUCTION',
        referenceType: 'PRODUCTION_RECORD',
        referenceCode: `DEMO-${p.line.code}`,
        referenceId: rec.id,
        qtyIn: 0,
        qtyOut: p.real,
        notes: `Production démo ${p.kit}`,
        userId: user.id,
        username: user.username,
      });
    }

    const thisMonth = new Date().toISOString().slice(0, 7);
    await tx.insert(monthlyTargets).values([
      {
        targetMonth: thisMonth,
        rawMesCode: 'CS12-ALX4T3-O',
        productionLineId: ac1.id,
        brandId: condorBrand.id,
        targetQty: 6000,
        notes: 'Objectif mensuel démo AC1',
        createdById: user.id,
      },
      {
        targetMonth: thisMonth,
        rawMesCode: 'AS-18UW4SXPHB01-O',
        productionLineId: ac05.id,
        brandId: condorBrand.id,
        targetQty: 3500,
        notes: 'Objectif mensuel démo AC05',
        createdById: user.id,
      },
    ]);

    await tx.insert(dailyTargets).values([
      {
        targetDate: dayOffset(0),
        rawMesCode: 'CS12-ALX4T3-O',
        productionLineId: ac2.id,
        brandId: condorBrand.id,
        targetQty: 320,
        notes: 'Objectif journalier démo',
        createdById: user.id,
      },
    ]);

    await writeAuditLog(tx as unknown as typeof db, {
      userId: user.id,
      username: user.username,
      operationType: 'LOAD_DEMO_DATA',
      entityType: 'system',
      entityId: 'demo',
      details: 'Chargement explicite du jeu de données de démonstration Condor',
    });
  });

  return { ok: true };
}
