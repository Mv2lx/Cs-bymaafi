import { Router } from 'express';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import multer from 'multer';
import { db } from '../db/index.ts';
import { brands, kits, shipmentDetails, shipments } from '../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { writeAuditLog } from '../services/auditService.ts';
import { applyInventoryDelta } from '../services/inventoryEngine.ts';
import { normalizeWorkDate, parseNonNegativeInt, parseSpreadsheetBuffer } from '../services/mesParser.ts';

export const shipmentRoutes = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

// List shipments with search, date filters, and pagination
shipmentRoutes.get('/', requireAuth, requirePermission('arrivals.view'), async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize ?? 25)));

    const conds = [];
    if (startDate) conds.push(gte(shipments.arrivalDate, startDate));
    if (endDate) conds.push(lte(shipments.arrivalDate, endDate));

    const allShipments = await db
      .select()
      .from(shipments)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(shipments.arrivalDate), desc(shipments.id));

    const shipmentIds = allShipments.map((s) => s.id);
    const details = shipmentIds.length
      ? await db
          .select()
          .from(shipmentDetails)
          .where(inArray(shipmentDetails.shipmentId, shipmentIds))
      : [];

    const detailsByShipment = new Map<number, typeof details>();
    for (const d of details) {
      const arr = detailsByShipment.get(d.shipmentId) ?? [];
      arr.push(d);
      detailsByShipment.set(d.shipmentId, arr);
    }

    let enriched = allShipments.map((s) => {
      const lines = detailsByShipment.get(s.id) ?? [];
      const totalQty = lines.reduce((sum, l) => sum + l.quantityReceived, 0);
      return { ...s, details: lines, totalQty };
    });

    if (search) {
      enriched = enriched.filter(
        (s) =>
          s.shipmentRef.toLowerCase().includes(search) ||
          s.blNumber.toLowerCase().includes(search) ||
          (s.bcNumber ?? '').toLowerCase().includes(search) ||
          (s.supplier ?? '').toLowerCase().includes(search) ||
          s.arrivalDate.includes(search) ||
          s.details.some(
            (d) =>
              d.kitNameSnapshot.toLowerCase().includes(search) ||
              (d.modelName ?? '').toLowerCase().includes(search),
          ),
      );
    }

    const total = enriched.length;
    const paginated = enriched.slice((page - 1) * pageSize, page * pageSize);

    // Cumulative received quantities per Kit
    const cumulative = await db
      .select({
        kitId: shipmentDetails.kitId,
        kitName: kits.kitName,
        variant: kits.variant,
        brandName: brands.name,
        totalReceived: sql<number>`coalesce(sum(${shipmentDetails.quantityReceived}), 0)::int`,
        shipmentCount: sql<number>`count(distinct ${shipmentDetails.shipmentId})::int`,
      })
      .from(shipmentDetails)
      .innerJoin(kits, eq(shipmentDetails.kitId, kits.id))
      .leftJoin(brands, eq(kits.brandId, brands.id))
      .groupBy(shipmentDetails.kitId, kits.kitName, kits.variant, brands.name)
      .orderBy(kits.kitName);

    res.json({
      items: paginated,
      total,
      page,
      pageSize,
      cumulativeByKit: cumulative,
    });
  } catch (error) {
    console.error('List shipments error:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des arrivages.' });
  }
});

// Create multi-kit shipment (always inserts as a new transaction, never replaces history)
shipmentRoutes.post('/', requireAuth, requirePermission('arrivals.write'), async (req: AuthRequest, res) => {
  try {
    const arrivalDate = normalizeWorkDate(req.body.arrivalDate);
    const blNumber = String(req.body.blNumber ?? '').trim();
    const bcNumber = String(req.body.bcNumber ?? '').trim();
    const supplier = String(req.body.supplier ?? '').trim();
    const observations = String(req.body.observations ?? '').trim();
    const items = Array.isArray(req.body.items) ? req.body.items : [];

    if (!arrivalDate || !blNumber) {
      res.status(400).json({ error: 'Date d’arrivage valide et Numéro BL obligatoires.' });
      return;
    }
    if (!items.length) {
      res.status(400).json({ error: 'Ajoutez au moins un Kit à cet arrivage.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const shipmentRef = `ARR-${arrivalDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
      const [ship] = await tx
        .insert(shipments)
        .values({
          shipmentRef,
          arrivalDate,
          blNumber,
          bcNumber,
          supplier,
          observations,
          status: 'VALIDE',
          createdById: req.authUser!.id,
          createdByUsername: req.authUser!.username,
        })
        .returning();

      const insertedDetails = [];
      for (const rawItem of items) {
        const kitId = Number(rawItem.kitId);
        const qty = Number(rawItem.quantityReceived);
        if (!Number.isFinite(kitId) || !Number.isInteger(qty) || qty <= 0) {
          throw new Error('Chaque ligne d’arrivage doit contenir un Kit valide et une quantité > 0.');
        }

        const [kitRow] = await tx
          .select({
            id: kits.id,
            kitName: kits.kitName,
            modelType: kits.modelType,
            brandName: brands.name,
          })
          .from(kits)
          .leftJoin(brands, eq(kits.brandId, brands.id))
          .where(eq(kits.id, kitId));

        if (!kitRow) {
          throw new Error(`Kit introuvable (#${kitId}).`);
        }

        const [detail] = await tx
          .insert(shipmentDetails)
          .values({
            shipmentId: ship.id,
            kitId: kitRow.id,
            kitNameSnapshot: kitRow.kitName,
            modelName: String(rawItem.modelName ?? kitRow.modelType ?? ''),
            brandName: String(rawItem.brandName ?? kitRow.brandName ?? 'CONDOR'),
            quantityReceived: qty,
          })
          .returning();

        insertedDetails.push(detail);

        await applyInventoryDelta(tx as unknown as typeof db, {
          kitId: kitRow.id,
          transactionDate: arrivalDate,
          transactionType: 'ARRIVAGE',
          referenceType: 'SHIPMENT',
          referenceCode: `${shipmentRef} (BL ${blNumber})`,
          referenceId: ship.id,
          qtyIn: qty,
          qtyOut: 0,
          notes: observations || `Arrivage BL ${blNumber}`,
          userId: req.authUser!.id,
          username: req.authUser!.username,
        });
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'CREATE',
        entityType: 'shipments',
        entityId: ship.id,
        newValue: { shipment: ship, details: insertedDetails },
        details: `Nouvel arrivage ${shipmentRef} — BL ${blNumber} (${insertedDetails.length} Kit(s))`,
      });

      return { ...ship, details: insertedDetails };
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create shipment error:', error);
    const msg = error instanceof Error ? error.message : 'Erreur lors de la création de l’arrivage.';
    res.status(400).json({ error: msg });
  }
});

// Authorized correction of shipment header / line quantities with audited delta
shipmentRoutes.patch('/:id', requireAuth, requirePermission('arrivals.write'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(shipments).where(eq(shipments.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Arrivage introuvable.' });
      return;
    }

    const existingDetails = await db
      .select()
      .from(shipmentDetails)
      .where(eq(shipmentDetails.shipmentId, id));

    const updated = await db.transaction(async (tx) => {
      const arrivalDate = req.body.arrivalDate
        ? normalizeWorkDate(req.body.arrivalDate) ?? existing.arrivalDate
        : existing.arrivalDate;
      const blNumber = req.body.blNumber !== undefined ? String(req.body.blNumber).trim() : existing.blNumber;
      const bcNumber = req.body.bcNumber !== undefined ? String(req.body.bcNumber).trim() : existing.bcNumber;
      const supplier = req.body.supplier !== undefined ? String(req.body.supplier).trim() : existing.supplier;
      const observations = req.body.observations !== undefined ? String(req.body.observations).trim() : existing.observations;

      const [header] = await tx
        .update(shipments)
        .set({ arrivalDate, blNumber, bcNumber, supplier, observations, updatedAt: new Date() })
        .where(eq(shipments.id, id))
        .returning();

      const itemCorrections = Array.isArray(req.body.items) ? req.body.items : [];
      for (const corr of itemCorrections) {
        const detailId = Number(corr.id);
        const newQty = Number(corr.quantityReceived);
        const oldDetail = existingDetails.find((d) => d.id === detailId);
        if (!oldDetail || !Number.isInteger(newQty) || newQty < 0) continue;

        const delta = newQty - oldDetail.quantityReceived;
        if (delta !== 0) {
          await tx
            .update(shipmentDetails)
            .set({ quantityReceived: newQty, updatedAt: new Date() })
            .where(eq(shipmentDetails.id, oldDetail.id));

          await applyInventoryDelta(tx as unknown as typeof db, {
            kitId: oldDetail.kitId,
            transactionDate: arrivalDate,
            transactionType: 'CORRECTION_ARRIVAGE',
            referenceType: 'SHIPMENT',
            referenceCode: `${existing.shipmentRef} (CORR)`,
            referenceId: existing.id,
            qtyIn: delta > 0 ? delta : 0,
            qtyOut: delta < 0 ? Math.abs(delta) : 0,
            notes: `Correction arrivage BL ${blNumber} (${oldDetail.quantityReceived} -> ${newQty})`,
            userId: req.authUser!.id,
            username: req.authUser!.username,
          });
        }
      }

      const newDetails = await tx
        .select()
        .from(shipmentDetails)
        .where(eq(shipmentDetails.shipmentId, id));

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'UPDATE',
        entityType: 'shipments',
        entityId: id,
        previousValue: { shipment: existing, details: existingDetails },
        newValue: { shipment: header, details: newDetails },
        details: `Correction arrivage ${existing.shipmentRef}`,
      });

      return { ...header, details: newDetails };
    });

    res.json(updated);
  } catch (error) {
    console.error('Update shipment error:', error);
    res.status(500).json({ error: 'Erreur lors de la correction de l’arrivage.' });
  }
});

// Import shipments from Excel (.xlsx / .xls / .csv)
shipmentRoutes.post(
  '/import',
  requireAuth,
  requirePermission('arrivals.write'),
  upload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Aucun fichier fourni.' });
        return;
      }

      const { rows } = parseSpreadsheetBuffer(req.file.buffer);
      if (!rows.length) {
        res.status(400).json({ error: 'Le fichier d’arrivage est vide.' });
        return;
      }

      const allKits = await db
        .select({
          id: kits.id,
          kitName: kits.kitName,
          modelType: kits.modelType,
          brandName: brands.name,
        })
        .from(kits)
        .leftJoin(brands, eq(kits.brandId, brands.id));
      const kitByName = new Map(allKits.map((k) => [k.kitName.toUpperCase(), k]));

      // Group rows by arrivalDate + BL + BC + Supplier
      const groups = new Map<
        string,
        {
          arrivalDate: string;
          blNumber: string;
          bcNumber: string;
          supplier: string;
          observations: string;
          items: Array<{ kit: typeof allKits[number]; qty: number }>;
        }
      >();
      const errors: string[] = [];

      rows.forEach((raw, idx) => {
        const rowNum = idx + 2;
        const dateVal = raw['Date Arrivage'] ?? raw['Date'] ?? raw['arrival_date'];
        const blVal = String(raw['Numéro BL'] ?? raw['BL'] ?? raw['bl_number'] ?? '').trim();
        const bcVal = String(raw['Numéro BC'] ?? raw['BC'] ?? raw['bc_number'] ?? '').trim();
        const supplierVal = String(raw['Fournisseur'] ?? raw['Supplier'] ?? '').trim();
        const kitVal = String(raw['Nom Kit'] ?? raw['Kit'] ?? raw['kit_name'] ?? '').trim();
        const qtyVal = raw['Quantité Reçue'] ?? raw['Quantité'] ?? raw['Quantity'] ?? raw['Qty'];
        const obsVal = String(raw['Observations'] ?? raw['Notes'] ?? '').trim();

        const arrivalDate = normalizeWorkDate(dateVal);
        const qtyParsed = parseNonNegativeInt(qtyVal, 0);
        const kit = kitByName.get(kitVal.toUpperCase());

        if (!arrivalDate) {
          errors.push(`Ligne ${rowNum} : Date Arrivage invalide`);
          return;
        }
        if (!blVal) {
          errors.push(`Ligne ${rowNum} : Numéro BL manquant`);
          return;
        }
        if (!kit) {
          errors.push(`Ligne ${rowNum} : Kit inconnu (${kitVal})`);
          return;
        }
        if (!qtyParsed.valid || qtyParsed.value <= 0) {
          errors.push(`Ligne ${rowNum} : Quantité invalide`);
          return;
        }

        const key = `${arrivalDate}::${blVal}::${bcVal}`;
        const grp = groups.get(key) ?? {
          arrivalDate,
          blNumber: blVal,
          bcNumber: bcVal,
          supplier: supplierVal,
          observations: obsVal,
          items: [],
        };
        grp.items.push({ kit, qty: qtyParsed.value });
        groups.set(key, grp);
      });

      if (errors.length && groups.size === 0) {
        res.status(400).json({ error: errors.join(' | ') });
        return;
      }

      const createdCount = await db.transaction(async (tx) => {
        let count = 0;
        for (const grp of groups.values()) {
          const shipmentRef = `ARR-${grp.arrivalDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
          const [ship] = await tx
            .insert(shipments)
            .values({
              shipmentRef,
              arrivalDate: grp.arrivalDate,
              blNumber: grp.blNumber,
              bcNumber: grp.bcNumber,
              supplier: grp.supplier,
              observations: grp.observations || `Import Excel (${req.file!.originalname})`,
              status: 'VALIDE',
              createdById: req.authUser!.id,
              createdByUsername: req.authUser!.username,
            })
            .returning();

          for (const item of grp.items) {
            await tx.insert(shipmentDetails).values({
              shipmentId: ship.id,
              kitId: item.kit.id,
              kitNameSnapshot: item.kit.kitName,
              modelName: item.kit.modelType ?? '',
              brandName: item.kit.brandName ?? 'CONDOR',
              quantityReceived: item.qty,
            });

            await applyInventoryDelta(tx as unknown as typeof db, {
              kitId: item.kit.id,
              transactionDate: grp.arrivalDate,
              transactionType: 'ARRIVAGE',
              referenceType: 'SHIPMENT',
              referenceCode: `${shipmentRef} (BL ${grp.blNumber})`,
              referenceId: ship.id,
              qtyIn: item.qty,
              qtyOut: 0,
              notes: `Import Excel arrivage ${req.file!.originalname}`,
              userId: req.authUser!.id,
              username: req.authUser!.username,
            });
          }

          await writeAuditLog(tx as unknown as typeof db, {
            userId: req.authUser!.id,
            username: req.authUser!.username,
            operationType: 'IMPORT_SHIPMENT',
            entityType: 'shipments',
            entityId: ship.id,
            newValue: { shipmentRef, blNumber: grp.blNumber, itemCount: grp.items.length },
            details: `Import arrivage Excel ${shipmentRef} (${grp.items.length} lignes)`,
          });
          count++;
        }
        return count;
      });

      res.status(201).json({
        createdShipments: createdCount,
        warnings: errors,
      });
    } catch (error) {
      console.error('Shipment Excel import error:', error);
      res.status(500).json({ error: 'Erreur lors de l’importation Excel des arrivages.' });
    }
  },
);
