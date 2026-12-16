import { Router } from 'express';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  brands,
  kits,
  lineAliases,
  mesModelMappings,
  models,
  productionLines,
  productionRecords,
} from '../db/schema.ts';
import { requireAuth, requirePermission, type AuthRequest } from '../middleware/auth.ts';
import { writeAuditLog } from '../services/auditService.ts';
import { applyInventoryDelta } from '../services/inventoryEngine.ts';
import { normalizeLineToken, parseMesCodeAttributes } from '../services/mesParser.ts';

export const masterDataRoutes = Router();

masterDataRoutes.get('/', requireAuth, requirePermission('masterdata.view'), async (_req, res) => {
  try {
    const [allBrands, allLines, allAliases, allModels, allKits, allMappings] = await Promise.all([
      db.select().from(brands).orderBy(asc(brands.name)),
      db.select().from(productionLines).orderBy(asc(productionLines.code)),
      db.select().from(lineAliases).orderBy(asc(lineAliases.rawCode)),
      db.select().from(models).orderBy(asc(models.code)),
      db.select().from(kits).orderBy(asc(kits.kitName)),
      db.select().from(mesModelMappings).orderBy(asc(mesModelMappings.rawMesCode)),
    ]);

    res.json({
      brands: allBrands,
      productionLines: allLines,
      lineAliases: allAliases,
      models: allModels,
      kits: allKits,
      mesMappings: allMappings,
    });
  } catch (error) {
    console.error('Master data fetch failed:', error);
    res.status(500).json({ error: 'Erreur lors du chargement des données de référence.' });
  }
});

// BRANDS
masterDataRoutes.post('/brands', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code ?? '').trim().toUpperCase();
    const name = String(req.body.name ?? '').trim();
    const description = String(req.body.description ?? '').trim();
    if (!code || !name) {
      res.status(400).json({ error: 'Code et nom de marque obligatoires.' });
      return;
    }

    const [created] = await db
      .insert(brands)
      .values({ code, name, description, isActive: true })
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.username,
      operationType: 'CREATE',
      entityType: 'brands',
      entityId: created.id,
      newValue: created,
      details: `Création de la marque ${name} (${code})`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create brand error:', error);
    res.status(400).json({ error: 'Impossible de créer la marque (code ou nom déjà existant).' });
  }
});

// PRODUCTION LINES + ALIASES
masterDataRoutes.post('/lines', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code ?? '').trim().toUpperCase();
    const name = String(req.body.name ?? '').trim();
    const description = String(req.body.description ?? '').trim();
    const aliasesInput = Array.isArray(req.body.aliases) ? req.body.aliases : [];

    if (!code || !name) {
      res.status(400).json({ error: 'Code et libellé de ligne obligatoires.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [line] = await tx
        .insert(productionLines)
        .values({ code, name, description, isActive: true })
        .returning();

      const uniqueAliases = new Set<string>([code, ...aliasesInput.map((a: unknown) => String(a ?? '').trim().toUpperCase()).filter(Boolean)]);
      for (const alias of uniqueAliases) {
        await tx
          .insert(lineAliases)
          .values({ rawCode: alias, productionLineId: line.id })
          .onConflictDoNothing({ target: lineAliases.rawCode });
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'CREATE',
        entityType: 'production_lines',
        entityId: line.id,
        newValue: { line, aliases: Array.from(uniqueAliases) },
        details: `Ajout de la ligne de production ${code}`,
      });

      return line;
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create line error:', error);
    res.status(400).json({ error: 'Impossible de créer la ligne de production (code déjà utilisé).' });
  }
});

masterDataRoutes.post('/line-aliases', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const rawCode = String(req.body.rawCode ?? '').trim().toUpperCase();
    const productionLineId = Number(req.body.productionLineId);
    if (!rawCode || !Number.isFinite(productionLineId)) {
      res.status(400).json({ error: 'Alias brut et ligne cible obligatoires.' });
      return;
    }

    const normalized = normalizeLineToken(rawCode);
    const [created] = await db
      .insert(lineAliases)
      .values({ rawCode, productionLineId })
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.username,
      operationType: 'CREATE',
      entityType: 'line_aliases',
      entityId: created.id,
      newValue: { rawCode, normalized, productionLineId },
      details: `Alias ligne ajouté : ${rawCode}`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create line alias error:', error);
    res.status(400).json({ error: 'Alias déjà attribué à une ligne.' });
  }
});

// MODELS
masterDataRoutes.post('/models', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const code = String(req.body.code ?? '').trim();
    const name = String(req.body.name ?? '').trim() || code;
    const brandId = req.body.brandId ? Number(req.body.brandId) : null;
    const capacityKbtu = String(req.body.capacityKbtu ?? '').trim();
    const modelType = String(req.body.modelType ?? '').trim();
    const variant = String(req.body.variant ?? 'UNIT').toUpperCase();

    if (!code) {
      res.status(400).json({ error: 'Code modèle obligatoire.' });
      return;
    }

    const [created] = await db
      .insert(models)
      .values({ code, name, brandId, capacityKbtu, modelType, variant, isActive: true })
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.username,
      operationType: 'CREATE',
      entityType: 'models',
      entityId: created.id,
      newValue: created,
      details: `Création du modèle ${code}`,
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create model error:', error);
    res.status(400).json({ error: 'Impossible de créer le modèle (code existant).' });
  }
});

// KITS (Indoor & Outdoor strictly separate)
masterDataRoutes.post('/kits', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const kitName = String(req.body.kitName ?? '').trim();
    const brandId = req.body.brandId ? Number(req.body.brandId) : null;
    const modelId = req.body.modelId ? Number(req.body.modelId) : null;
    const capacity = String(req.body.capacity ?? '').trim();
    const modelType = String(req.body.modelType ?? '').trim();
    const variant = String(req.body.variant ?? 'OUTDOOR').toUpperCase();
    const minStockThreshold = Number(req.body.minStockThreshold ?? 100);
    const autoMapMesCode = Boolean(req.body.autoMapMesCode);

    if (!kitName || !['INDOOR', 'OUTDOOR'].includes(variant)) {
      res.status(400).json({ error: 'Nom exact du Kit et variante (INDOOR ou OUTDOOR) obligatoires.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [kit] = await tx
        .insert(kits)
        .values({
          kitName,
          brandId,
          modelId,
          capacity,
          modelType,
          variant,
          minStockThreshold: Number.isFinite(minStockThreshold) ? minStockThreshold : 100,
          status: 'ACTIF',
        })
        .returning();

      if (autoMapMesCode) {
        const attrs = parseMesCodeAttributes(kitName);
        await tx
          .insert(mesModelMappings)
          .values({
            rawMesCode: kitName,
            kitId: kit.id,
            modelId,
            brandId,
            capacity: capacity || attrs.capacity,
            modelType: modelType || attrs.modelType,
            variant,
            isMapped: true,
            notes: 'Mapping créé lors de la création du Kit',
            updatedById: req.authUser!.id,
          })
          .onConflictDoUpdate({
            target: mesModelMappings.rawMesCode,
            set: {
              kitId: kit.id,
              brandId,
              variant,
              isMapped: true,
              updatedById: req.authUser!.id,
              updatedAt: new Date(),
            },
          });
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: 'CREATE',
        entityType: 'kits',
        entityId: kit.id,
        newValue: kit,
        details: `Création du Kit ${kitName} (${variant})`,
      });

      return kit;
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create kit error:', error);
    res.status(400).json({ error: 'Impossible de créer le Kit (nom déjà utilisé).' });
  }
});

masterDataRoutes.patch('/kits/:id', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(kits).where(eq(kits.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Kit introuvable.' });
      return;
    }

    const minStockThreshold = req.body.minStockThreshold !== undefined
      ? Number(req.body.minStockThreshold)
      : existing.minStockThreshold;
    const status = req.body.status ? String(req.body.status) : existing.status;

    const [updated] = await db
      .update(kits)
      .set({
        minStockThreshold,
        status,
        updatedAt: new Date(),
      })
      .where(eq(kits.id, id))
      .returning();

    await writeAuditLog(db, {
      userId: req.authUser!.id,
      username: req.authUser!.username,
      operationType: 'UPDATE',
      entityType: 'kits',
      entityId: id,
      previousValue: existing,
      newValue: updated,
      details: `Mise à jour Kit ${existing.kitName}`,
    });

    res.json(updated);
  } catch (error) {
    console.error('Update kit error:', error);
    res.status(500).json({ error: 'Erreur lors de la mise à jour du Kit.' });
  }
});

// MES MODEL MAPPING (Preserves rawMesCode verbatim, maps to Kit & optionally backfills unmapped production)
masterDataRoutes.post('/mes-mappings', requireAuth, requirePermission('masterdata.write'), async (req: AuthRequest, res) => {
  try {
    const rawMesCode = String(req.body.rawMesCode ?? '').trim();
    const kitId = req.body.kitId ? Number(req.body.kitId) : null;
    const brandId = req.body.brandId ? Number(req.body.brandId) : null;
    const capacity = String(req.body.capacity ?? '').trim();
    const modelType = String(req.body.modelType ?? '').trim();
    const variant = String(req.body.variant ?? 'UNKNOWN').toUpperCase();
    const notes = String(req.body.notes ?? '').trim();
    const backfillUnmapped = Boolean(req.body.backfillUnmapped);

    if (!rawMesCode) {
      res.status(400).json({ error: 'Code MES brut obligatoire.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(mesModelMappings)
        .where(eq(mesModelMappings.rawMesCode, rawMesCode));

      const isMapped = Boolean(kitId);
      let saved;

      if (existing) {
        const [updated] = await tx
          .update(mesModelMappings)
          .set({
            kitId,
            brandId: brandId ?? existing.brandId,
            capacity: capacity || existing.capacity,
            modelType: modelType || existing.modelType,
            variant: variant !== 'UNKNOWN' ? variant : existing.variant,
            isMapped,
            notes,
            updatedById: req.authUser!.id,
            updatedAt: new Date(),
          })
          .where(eq(mesModelMappings.id, existing.id))
          .returning();
        saved = updated;
      } else {
        const attrs = parseMesCodeAttributes(rawMesCode);
        const [inserted] = await tx
          .insert(mesModelMappings)
          .values({
            rawMesCode,
            kitId,
            brandId,
            capacity: capacity || attrs.capacity,
            modelType: modelType || attrs.modelType,
            variant: variant !== 'UNKNOWN' ? variant : attrs.variant,
            isMapped,
            notes,
            updatedById: req.authUser!.id,
          })
          .returning();
        saved = inserted;
      }

      let backfilledCount = 0;
      if (kitId && backfillUnmapped) {
        const unmappedProds = await tx
          .select()
          .from(productionRecords)
          .where(
            and(
              eq(productionRecords.rawMesCode, rawMesCode),
              isNull(productionRecords.kitId),
            ),
          );

        for (const prod of unmappedProds) {
          await tx
            .update(productionRecords)
            .set({ kitId, updatedById: req.authUser!.id, updatedAt: new Date() })
            .where(eq(productionRecords.id, prod.id));

          if (prod.realQty > 0) {
            await applyInventoryDelta(tx as unknown as typeof db, {
              kitId,
              transactionDate: prod.workDate,
              transactionType: 'PRODUCTION',
              referenceType: 'MAPPING_BACKFILL',
              referenceCode: rawMesCode,
              referenceId: prod.id,
              qtyIn: 0,
              qtyOut: prod.realQty,
              notes: `Rattrapage consommation après mapping de ${rawMesCode}`,
              userId: req.authUser!.id,
              username: req.authUser!.username,
            });
          }
          backfilledCount++;
        }
      }

      await writeAuditLog(tx as unknown as typeof db, {
        userId: req.authUser!.id,
        username: req.authUser!.username,
        operationType: existing ? 'UPDATE' : 'CREATE',
        entityType: 'mes_model_mappings',
        entityId: saved.id,
        previousValue: existing ?? null,
        newValue: { saved, backfilledCount },
        details: `Mapping MES ${rawMesCode} -> Kit #${kitId ?? 'Aucun'} (${backfilledCount} rattrapage(s))`,
      });

      return { mapping: saved, backfilledCount };
    });

    res.json(result);
  } catch (error) {
    console.error('MES mapping error:', error);
    res.status(500).json({ error: 'Erreur lors de la sauvegarde du mapping MES.' });
  }
});
