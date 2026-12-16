import { asc, desc, eq, sql } from 'drizzle-orm';
import { db, type DbClient } from '../db/index.ts';
import { brands, inventoryTransactions, kits, mesModelMappings } from '../db/schema.ts';

export interface InventoryDeltaInput {
  kitId: number;
  transactionDate: string;
  transactionType: 'ARRIVAGE' | 'PRODUCTION' | 'CORRECTION_ARRIVAGE' | 'CORRECTION_PRODUCTION';
  referenceType: string;
  referenceCode: string;
  referenceId?: number | null;
  qtyIn?: number;
  qtyOut?: number;
  notes?: string;
  userId?: number | null;
  username: string;
}

/**
 * Computes current Kit balance inside a transaction, locks the kit row to prevent
 * concurrent balance anomalies, inserts the immutable ledger row, and returns the new balance.
 */
export async function applyInventoryDelta(
  tx: DbClient,
  input: InventoryDeltaInput,
): Promise<number> {
  // Lock kit row for serialized balance update
  await tx.execute(sql`SELECT id FROM kits WHERE id = ${input.kitId} FOR UPDATE`);

  const [totals] = await tx
    .select({
      totalIn: sql<number>`coalesce(sum(${inventoryTransactions.qtyIn}), 0)::int`,
      totalOut: sql<number>`coalesce(sum(${inventoryTransactions.qtyOut}), 0)::int`,
    })
    .from(inventoryTransactions)
    .where(eq(inventoryTransactions.kitId, input.kitId));

  const currentBalance = (totals?.totalIn ?? 0) - (totals?.totalOut ?? 0);
  const qtyIn = input.qtyIn ?? 0;
  const qtyOut = input.qtyOut ?? 0;
  const newBalance = currentBalance + qtyIn - qtyOut;

  await tx.insert(inventoryTransactions).values({
    transactionDate: input.transactionDate,
    kitId: input.kitId,
    transactionType: input.transactionType,
    referenceType: input.referenceType,
    referenceCode: input.referenceCode,
    referenceId: input.referenceId ?? null,
    qtyIn,
    qtyOut,
    runningBalance: newBalance,
    notes: input.notes ?? '',
    userId: input.userId ?? null,
    username: input.username,
  });

  return newBalance;
}

export interface KitSummaryRow {
  kitId: number;
  kitName: string;
  brandId: number | null;
  brandName: string;
  capacity: string;
  modelType: string;
  variant: string;
  minStockThreshold: number;
  status: string;
  totalArrivage: number;
  totalProduction: number;
  restKit: number;
  stockState: 'NORMAL' | 'BAS' | 'NEGATIF';
  mappedMesCodes: string[];
}

export async function getKitInventorySummary(filters?: {
  brandId?: number;
  variant?: string;
  search?: string;
  stockState?: string;
}): Promise<KitSummaryRow[]> {
  const allKits = await db
    .select({
      id: kits.id,
      kitName: kits.kitName,
      brandId: kits.brandId,
      brandName: brands.name,
      capacity: kits.capacity,
      modelType: kits.modelType,
      variant: kits.variant,
      minStockThreshold: kits.minStockThreshold,
      status: kits.status,
    })
    .from(kits)
    .leftJoin(brands, eq(kits.brandId, brands.id))
    .orderBy(asc(kits.kitName));

  const ledgerAgg = await db
    .select({
      kitId: inventoryTransactions.kitId,
      totalIn: sql<number>`coalesce(sum(${inventoryTransactions.qtyIn}), 0)::int`,
      totalOut: sql<number>`coalesce(sum(${inventoryTransactions.qtyOut}), 0)::int`,
    })
    .from(inventoryTransactions)
    .groupBy(inventoryTransactions.kitId);

  const aggMap = new Map(ledgerAgg.map((r) => [r.kitId, r]));

  const mappings = await db
    .select({
      kitId: mesModelMappings.kitId,
      rawMesCode: mesModelMappings.rawMesCode,
    })
    .from(mesModelMappings)
    .where(eq(mesModelMappings.isMapped, true));

  const mappingByKit = new Map<number, string[]>();
  for (const m of mappings) {
    if (!m.kitId) continue;
    const arr = mappingByKit.get(m.kitId) ?? [];
    arr.push(m.rawMesCode);
    mappingByKit.set(m.kitId, arr);
  }

  let rows: KitSummaryRow[] = allKits.map((k) => {
    const agg = aggMap.get(k.id);
    const totalArrivage = agg?.totalIn ?? 0;
    const totalProduction = agg?.totalOut ?? 0;
    const restKit = totalArrivage - totalProduction;
    let stockState: 'NORMAL' | 'BAS' | 'NEGATIF' = 'NORMAL';
    if (restKit < 0) stockState = 'NEGATIF';
    else if (restKit <= k.minStockThreshold) stockState = 'BAS';

    return {
      kitId: k.id,
      kitName: k.kitName,
      brandId: k.brandId ?? null,
      brandName: k.brandName ?? '',
      capacity: k.capacity ?? '',
      modelType: k.modelType ?? '',
      variant: k.variant,
      minStockThreshold: k.minStockThreshold,
      status: k.status,
      totalArrivage,
      totalProduction,
      restKit,
      stockState,
      mappedMesCodes: mappingByKit.get(k.id) ?? [],
    };
  });

  if (filters?.brandId) {
    rows = rows.filter((r) => r.brandId === filters.brandId);
  }
  if (filters?.variant && filters.variant !== 'ALL') {
    rows = rows.filter((r) => r.variant === filters.variant);
  }
  if (filters?.stockState && filters.stockState !== 'ALL') {
    rows = rows.filter((r) => r.stockState === filters.stockState);
  }
  if (filters?.search) {
    const q = filters.search.toLowerCase().trim();
    rows = rows.filter(
      (r) =>
        r.kitName.toLowerCase().includes(q) ||
        r.modelType.toLowerCase().includes(q) ||
        r.brandName.toLowerCase().includes(q) ||
        r.mappedMesCodes.some((c) => c.toLowerCase().includes(q)),
    );
  }

  return rows;
}

export async function getKitLedger(params: {
  kitId?: number;
  limit?: number;
  offset?: number;
}) {
  const limit = Math.min(params.limit ?? 100, 500);
  const offset = params.offset ?? 0;

  const baseQuery = db
    .select({
      id: inventoryTransactions.id,
      transactionDate: inventoryTransactions.transactionDate,
      kitId: inventoryTransactions.kitId,
      kitName: kits.kitName,
      variant: kits.variant,
      transactionType: inventoryTransactions.transactionType,
      referenceType: inventoryTransactions.referenceType,
      referenceCode: inventoryTransactions.referenceCode,
      qtyIn: inventoryTransactions.qtyIn,
      qtyOut: inventoryTransactions.qtyOut,
      runningBalance: inventoryTransactions.runningBalance,
      notes: inventoryTransactions.notes,
      username: inventoryTransactions.username,
      createdAt: inventoryTransactions.createdAt,
    })
    .from(inventoryTransactions)
    .innerJoin(kits, eq(inventoryTransactions.kitId, kits.id));

  const rows = params.kitId
    ? await baseQuery
        .where(eq(inventoryTransactions.kitId, params.kitId))
        .orderBy(desc(inventoryTransactions.id))
        .limit(limit)
        .offset(offset)
    : await baseQuery
        .orderBy(desc(inventoryTransactions.id))
        .limit(limit)
        .offset(offset);

  return rows;
}
