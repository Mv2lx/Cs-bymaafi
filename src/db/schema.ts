import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. ROLES & PERMISSIONS
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // ADMINISTRATEUR, OPERATEUR, CONSULTATION, or custom
  name: text('name').notNull(),
  description: text('description').default(''),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  module: text('module').notNull(),
  label: text('label').notNull(),
});

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [
    uniqueIndex('role_permissions_role_perm_idx').on(table.roleId, table.permissionId),
  ],
);

// 2. USERS & SESSIONS
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    matricule: text('matricule'),
    passwordHash: text('password_hash'),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    email: text('email').unique(),
    username: text('username').notNull(),
    fullName: text('full_name').notNull(),
    roleId: integer('role_id')
      .references(() => roles.id)
      .notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('users_role_idx').on(table.roleId),
    uniqueIndex('users_matricule_unique_idx').on(table.matricule),
  ],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('user_sessions_user_idx').on(table.userId),
    index('user_sessions_expires_idx').on(table.expiresAt),
  ],
);

// 3. MASTER DATA: BRANDS, PRODUCTION LINES, LINE ALIASES, MODELS, KITS, MES MAPPINGS
export const brands = pgTable('brands', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull().unique(),
  description: text('description').default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const productionLines = pgTable('production_lines', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // AC1, AC2, AC05, etc.
  name: text('name').notNull(),
  description: text('description').default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const lineAliases = pgTable(
  'line_aliases',
  {
    id: serial('id').primaryKey(),
    rawCode: text('raw_code').notNull().unique(), // e.g., AC01, AC1#, AC-1
    productionLineId: integer('production_line_id')
      .references(() => productionLines.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('line_aliases_line_idx').on(table.productionLineId)],
);

export const models = pgTable(
  'models',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    brandId: integer('brand_id').references(() => brands.id),
    capacityKbtu: text('capacity_kbtu').default(''),
    modelType: text('model_type').default(''),
    variant: text('variant').notNull().default('UNIT'), // INDOOR, OUTDOOR, UNIT
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('models_brand_idx').on(table.brandId)],
);

export const kits = pgTable(
  'kits',
  {
    id: serial('id').primaryKey(),
    kitName: text('kit_name').notNull().unique(), // Exact user-controlled Kit name (Indoor & Outdoor separate)
    modelId: integer('model_id').references(() => models.id),
    brandId: integer('brand_id').references(() => brands.id),
    capacity: text('capacity').default(''),
    modelType: text('model_type').default(''),
    variant: text('variant').notNull().default('OUTDOOR'), // INDOOR | OUTDOOR
    minStockThreshold: integer('min_stock_threshold').notNull().default(100),
    status: text('status').notNull().default('ACTIF'), // ACTIF | INACTIF
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('kits_brand_idx').on(table.brandId),
    index('kits_model_idx').on(table.modelId),
  ],
);

export const mesModelMappings = pgTable(
  'mes_model_mappings',
  {
    id: serial('id').primaryKey(),
    rawMesCode: text('raw_mes_code').notNull().unique(), // Preserved verbatim e.g. CS12-ALX4T3-O
    modelId: integer('model_id').references(() => models.id),
    kitId: integer('kit_id').references(() => kits.id),
    brandId: integer('brand_id').references(() => brands.id),
    capacity: text('capacity').default(''),
    modelType: text('model_type').default(''),
    variant: text('variant').notNull().default('UNKNOWN'), // INDOOR | OUTDOOR | UNKNOWN
    isMapped: boolean('is_mapped').notNull().default(false),
    notes: text('notes').default(''),
    updatedById: integer('updated_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('mes_mappings_kit_idx').on(table.kitId),
    index('mes_mappings_mapped_idx').on(table.isMapped),
  ],
);

// 4. ARRIVAGE (SHIPMENTS)
export const shipments = pgTable(
  'shipments',
  {
    id: serial('id').primaryKey(),
    shipmentRef: text('shipment_ref').notNull().unique(),
    arrivalDate: text('arrival_date').notNull(), // YYYY-MM-DD
    blNumber: text('bl_number').notNull(),
    bcNumber: text('bc_number').default(''),
    supplier: text('supplier').default(''),
    observations: text('observations').default(''),
    status: text('status').notNull().default('VALIDE'), // VALIDE | ANNULE
    createdById: integer('created_by_id').references(() => users.id),
    createdByUsername: text('created_by_username').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('shipments_date_idx').on(table.arrivalDate),
    index('shipments_bl_idx').on(table.blNumber),
    index('shipments_bc_idx').on(table.bcNumber),
  ],
);

export const shipmentDetails = pgTable(
  'shipment_details',
  {
    id: serial('id').primaryKey(),
    shipmentId: integer('shipment_id')
      .references(() => shipments.id, { onDelete: 'cascade' })
      .notNull(),
    kitId: integer('kit_id')
      .references(() => kits.id)
      .notNull(),
    kitNameSnapshot: text('kit_name_snapshot').notNull(),
    modelName: text('model_name').default(''),
    brandName: text('brand_name').default(''),
    quantityReceived: integer('quantity_received').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('shipment_details_shipment_idx').on(table.shipmentId),
    index('shipment_details_kit_idx').on(table.kitId),
  ],
);

// 5. MES IMPORTS & PRODUCTION RECORDS
export const mesImports = pgTable(
  'mes_imports',
  {
    id: serial('id').primaryKey(),
    importRef: text('import_ref').notNull().unique(),
    filename: text('filename').notNull(),
    fileHash: text('file_hash').notNull(),
    totalRows: integer('total_rows').notNull().default(0),
    importedRows: integer('imported_rows').notNull().default(0),
    duplicateRows: integer('duplicate_rows').notNull().default(0),
    conflictRows: integer('conflict_rows').notNull().default(0),
    invalidRows: integer('invalid_rows').notNull().default(0),
    unknownModelRows: integer('unknown_model_rows').notNull().default(0),
    rejectedRows: integer('rejected_rows').notNull().default(0),
    status: text('status').notNull().default('PREVIEW'), // PREVIEW | COMPLETED
    columnMapping: jsonb('column_mapping'),
    matchingKey: jsonb('matching_key'),
    importedById: integer('imported_by_id').references(() => users.id),
    importedByUsername: text('imported_by_username').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('mes_imports_hash_idx').on(table.fileHash),
    index('mes_imports_created_idx').on(table.createdAt),
  ],
);

export const mesImportRows = pgTable(
  'mes_import_rows',
  {
    id: serial('id').primaryKey(),
    importId: integer('import_id')
      .references(() => mesImports.id, { onDelete: 'cascade' })
      .notNull(),
    rowIndex: integer('row_index').notNull(),
    rawLineSub: text('raw_line_sub').default(''),
    normalizedLineId: integer('normalized_line_id').references(() => productionLines.id),
    workDate: text('work_date').default(''),
    rawMesModel: text('raw_mes_model').default(''),
    modelTypeValue: text('model_type_value').default(''),
    rawBrand: text('raw_brand').default(''),
    realQty: integer('real_qty').notNull().default(0),
    planQty: integer('plan_qty').notNull().default(0),
    repairQty: integer('repair_qty').notNull().default(0),
    status: text('status').notNull(), // VALID | IMPORTED | DUPLICATE | CONFLICT | UNKNOWN_MODEL | INVALID | REJECTED
    resolution: text('resolution'), // ADD | REPLACE | IGNORE
    errorMessage: text('error_message').default(''),
    existingRecordId: integer('existing_record_id'),
    rawPayload: jsonb('raw_payload'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('mes_import_rows_import_idx').on(table.importId),
    index('mes_import_rows_status_idx').on(table.status),
  ],
);

export const productionRecords = pgTable(
  'production_records',
  {
    id: serial('id').primaryKey(),
    workDate: text('work_date').notNull(), // YYYY-MM-DD
    rawMesCode: text('raw_mes_code').notNull(),
    modelId: integer('model_id').references(() => models.id),
    brandId: integer('brand_id').references(() => brands.id),
    brandName: text('brand_name').default(''),
    productionLineId: integer('production_line_id')
      .references(() => productionLines.id)
      .notNull(),
    rawLineSub: text('raw_line_sub').notNull(),
    kitId: integer('kit_id').references(() => kits.id),
    planQty: integer('plan_qty').notNull().default(0),
    realQty: integer('real_qty').notNull().default(0),
    repairQty: integer('repair_qty').notNull().default(0), // Independent, does NOT consume Kit
    source: text('source').notNull().default('MES_IMPORT'), // MES_IMPORT | MANUAL
    importId: integer('import_id').references(() => mesImports.id),
    createdById: integer('created_by_id').references(() => users.id),
    updatedById: integer('updated_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('production_records_business_key_idx').on(
      table.workDate,
      table.rawMesCode,
      table.productionLineId,
    ),
    index('production_records_date_idx').on(table.workDate),
    index('production_records_line_idx').on(table.productionLineId),
    index('production_records_kit_idx').on(table.kitId),
    index('production_records_brand_idx').on(table.brandId),
  ],
);

// 6. PRODUCTION PLANNING (DAILY & MONTHLY SEPARATE)
export const dailyTargets = pgTable(
  'daily_targets',
  {
    id: serial('id').primaryKey(),
    targetDate: text('target_date').notNull(), // YYYY-MM-DD
    rawMesCode: text('raw_mes_code').default(''),
    modelId: integer('model_id').references(() => models.id),
    productionLineId: integer('production_line_id').references(() => productionLines.id),
    brandId: integer('brand_id').references(() => brands.id),
    targetQty: integer('target_qty').notNull(),
    notes: text('notes').default(''),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('daily_targets_date_idx').on(table.targetDate),
    index('daily_targets_line_idx').on(table.productionLineId),
  ],
);

export const monthlyTargets = pgTable(
  'monthly_targets',
  {
    id: serial('id').primaryKey(),
    targetMonth: text('target_month').notNull(), // YYYY-MM
    rawMesCode: text('raw_mes_code').default(''),
    modelId: integer('model_id').references(() => models.id),
    productionLineId: integer('production_line_id').references(() => productionLines.id),
    brandId: integer('brand_id').references(() => brands.id),
    targetQty: integer('target_qty').notNull(),
    notes: text('notes').default(''),
    createdById: integer('created_by_id').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('monthly_targets_month_idx').on(table.targetMonth),
    index('monthly_targets_line_idx').on(table.productionLineId),
  ],
);

// 7. KIT INVENTORY LEDGER (TRANSACTION-BASED)
export const inventoryTransactions = pgTable(
  'inventory_transactions',
  {
    id: serial('id').primaryKey(),
    transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
    kitId: integer('kit_id')
      .references(() => kits.id)
      .notNull(),
    transactionType: text('transaction_type').notNull(), // ARRIVAGE | PRODUCTION | CORRECTION_ARRIVAGE | CORRECTION_PRODUCTION
    referenceType: text('reference_type').notNull(), // SHIPMENT | PRODUCTION_RECORD | MES_IMPORT | MANUAL_CORRECTION
    referenceCode: text('reference_code').notNull(),
    referenceId: integer('reference_id'),
    qtyIn: integer('qty_in').notNull().default(0),
    qtyOut: integer('qty_out').notNull().default(0),
    runningBalance: integer('running_balance').notNull().default(0),
    notes: text('notes').default(''),
    userId: integer('user_id').references(() => users.id),
    username: text('username').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('inv_tx_kit_idx').on(table.kitId),
    index('inv_tx_date_idx').on(table.transactionDate),
    index('inv_tx_type_idx').on(table.transactionType),
  ],
);

// 8. AUDIT LOGS & SYSTEM SETTINGS
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id),
    username: text('username').notNull(),
    operationType: text('operation_type').notNull(), // CREATE, UPDATE, IMPORT, RESOLVE_CONFLICT, ROLE_CHANGE, DISABLE_USER, SETTINGS_UPDATE
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    previousValue: jsonb('previous_value'),
    newValue: jsonb('new_value'),
    details: text('details').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('audit_logs_created_idx').on(table.createdAt),
    index('audit_logs_entity_idx').on(table.entityType),
    index('audit_logs_user_idx').on(table.userId),
  ],
);

export const systemSettings = pgTable('system_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').notNull(),
  description: text('description').default(''),
  updatedById: integer('updated_by_id').references(() => users.id),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
