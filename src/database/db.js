const path = require('path');
const fs = require('fs');

let DatabaseSync = null;
try {
  const sqlite = require('node:sqlite');
  DatabaseSync = sqlite.DatabaseSync;
} catch (_err) {
  DatabaseSync = null;
}

let dbInstance = null;
let isJsonFallback = false;
let jsonFilePath = null;
let jsonData = {
  units: [],
  product_types: [],
  product_categories: [],
  product_sub_categories: [],
  products: [],
  purchases: [],
  purchase_items: [],
  sales: [],
  sale_items: []
};

function saveJsonData() {
  if (!jsonFilePath) return;
  try {
    fs.mkdirSync(path.dirname(jsonFilePath), { recursive: true });
    fs.writeFileSync(jsonFilePath, JSON.stringify(jsonData, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to write json db file:', err);
  }
}

function initJsonFallback(dbPath) {
  isJsonFallback = true;
  jsonFilePath = dbPath.replace(/\.db$/i, '') + '.json';
  fs.mkdirSync(path.dirname(jsonFilePath), { recursive: true });

  if (fs.existsSync(jsonFilePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(jsonFilePath, 'utf8'));
      jsonData = {
        units: Array.isArray(parsed.units) ? parsed.units : [],
        product_types: Array.isArray(parsed.product_types) ? parsed.product_types : [],
        product_categories: Array.isArray(parsed.product_categories) ? parsed.product_categories : [],
        product_sub_categories: Array.isArray(parsed.product_sub_categories) ? parsed.product_sub_categories : [],
        products: Array.isArray(parsed.products) ? parsed.products : [],
        purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
        purchase_items: Array.isArray(parsed.purchase_items) ? parsed.purchase_items : [],
        sales: Array.isArray(parsed.sales) ? parsed.sales : [],
        sale_items: Array.isArray(parsed.sale_items) ? parsed.sale_items : [],
        sales_returns: Array.isArray(parsed.sales_returns) ? parsed.sales_returns : [],
        sale_return_items: Array.isArray(parsed.sale_return_items) ? parsed.sale_return_items : []
      };
    } catch (e) {
      console.warn('Failed to parse existing JSON database, re-initializing:', e);
      jsonData = { units: [], product_types: [], product_categories: [], product_sub_categories: [], products: [], purchases: [], purchase_items: [], sales: [], sale_items: [], sales_returns: [], sale_return_items: [] };
    }
  } else {
    jsonData = { units: [], product_types: [], product_categories: [], product_sub_categories: [], products: [], purchases: [], purchase_items: [], sales: [], sale_items: [], sales_returns: [], sale_return_items: [] };
    saveJsonData();
  }

  dbInstance = { isFallback: true };
  return dbInstance;
}

const generalInfoDb = require('../general-info/general-info-db');
const accountsDb = require('../accounts/accounts-db');
const tradeFeaturesDb = require('./trade-features-db');

function tableHasColumn(db, tableName, columnName) {
  try {
    const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
    return cols.some(c => c.name.toLowerCase() === columnName.toLowerCase());
  } catch (_) {
    return false;
  }
}

function tableHasTable(db, tableName) {
  try {
    return Boolean(
      db.prepare(`
        SELECT 1
        FROM sqlite_master
        WHERE type = 'table' AND name = ?
      `).get(tableName),
    );
  } catch (_) {
    return false;
  }
}

function queueAdminSync(resource, id, operation = 'upsert', updatedAt = new Date().toISOString()) {
  try {
    if (global.cloudSync && global.cloudSync.addToOutbox) {
      global.cloudSync.addToOutbox(`@${resource}:${id}`, operation, updatedAt);
    }
  } catch (error) {
    console.warn('[CloudSync] Failed to queue admin record:', error.message);
  }
}

function initializeAdminSyncSchema(db) {
  const timestamp = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  for (const [table, column, definition] of [
    ['parties', 'updatedAt', "TEXT NOT NULL DEFAULT ''"],
    ['parties', 'deleted', 'INTEGER NOT NULL DEFAULT 0'],
    ['parties', 'updated_by', "TEXT NOT NULL DEFAULT ''"],
    ['accounts_vouchers', 'updatedAt', "TEXT NOT NULL DEFAULT ''"],
    ['accounts_vouchers', 'deleted', 'INTEGER NOT NULL DEFAULT 0'],
    ['accounts_vouchers', 'updated_by', "TEXT NOT NULL DEFAULT ''"],
    ['sales', 'updatedAt', "TEXT NOT NULL DEFAULT ''"],
    ['sales', 'deleted', 'INTEGER NOT NULL DEFAULT 0'],
    ['purchases', 'updatedAt', "TEXT NOT NULL DEFAULT ''"],
    ['purchases', 'deleted', 'INTEGER NOT NULL DEFAULT 0'],
    ['sales_returns', 'updatedAt', "TEXT NOT NULL DEFAULT ''"],
    ['sales_returns', 'deleted', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    if (!tableHasColumn(db, table, column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id TEXT NOT NULL UNIQUE,
      op TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      attempts INTEGER DEFAULT 0,
      last_error TEXT DEFAULT NULL,
      updated_at TEXT,
      next_retry_at TEXT DEFAULT NULL
    );

    UPDATE parties SET updatedAt = COALESCE(NULLIF(updatedAt, ''), createdAt, ${timestamp})
    WHERE updatedAt = '';
    UPDATE accounts_vouchers SET updatedAt = COALESCE(NULLIF(updatedAt, ''), createdAt, ${timestamp})
    WHERE updatedAt = '';
    UPDATE sales SET updatedAt = COALESCE(NULLIF(updatedAt, ''), createdAt, ${timestamp})
    WHERE updatedAt = '';
    UPDATE purchases SET updatedAt = COALESCE(NULLIF(updatedAt, ''), createdAt, ${timestamp})
    WHERE updatedAt = '';
    UPDATE sales_returns SET updatedAt = COALESCE(NULLIF(updatedAt, ''), createdAt, ${timestamp})
    WHERE updatedAt = '';

    CREATE TABLE IF NOT EXISTS sync_state (
      table_name TEXT PRIMARY KEY,
      last_pulled_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z'
    );

    CREATE TABLE IF NOT EXISTS admin_ledger_entries (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      voucher_no TEXT NOT NULL DEFAULT '',
      entry_type TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      debit REAL NOT NULL DEFAULT 0,
      credit REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT '',
      deleted INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT ''
    );

    DROP TRIGGER IF EXISTS trg_admin_accounts_insert;
    DROP TRIGGER IF EXISTS trg_admin_accounts_update;
    DROP TRIGGER IF EXISTS trg_admin_accounts_delete;
    DROP TRIGGER IF EXISTS trg_admin_vouchers_insert;
    DROP TRIGGER IF EXISTS trg_admin_vouchers_update;
    DROP TRIGGER IF EXISTS trg_admin_vouchers_delete;

    CREATE TRIGGER IF NOT EXISTS trg_admin_accounts_insert
    AFTER INSERT ON parties
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@accounts:' || NEW.id, 'upsert', datetime('now'), COALESCE(NULLIF(NEW.updatedAt, ''), ${timestamp}), 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_accounts_update
    AFTER UPDATE ON parties
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE parties SET updatedAt = ${timestamp} WHERE id = NEW.id;
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@accounts:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_accounts_delete
    AFTER DELETE ON parties
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@accounts:' || OLD.id, 'delete', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'delete', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_vouchers_insert
    AFTER INSERT ON accounts_vouchers
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@' || lower(NEW.voucherType) || ':' || NEW.id, 'upsert', datetime('now'), COALESCE(NULLIF(NEW.updatedAt, ''), ${timestamp}), 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_vouchers_update
    AFTER UPDATE ON accounts_vouchers
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE accounts_vouchers SET updatedAt = ${timestamp} WHERE id = NEW.id;
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      SELECT '@' || lower(OLD.voucherType) || ':' || NEW.id, 'delete', datetime('now'), ${timestamp}, 0, NULL, NULL
      WHERE OLD.voucherType <> NEW.voucherType
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'delete', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@' || lower(NEW.voucherType) || ':' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_vouchers_delete
    AFTER DELETE ON accounts_vouchers
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@' || lower(OLD.voucherType) || ':' || OLD.id, 'delete', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'delete', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    DROP TRIGGER IF EXISTS trg_admin_sales_insert;
    DROP TRIGGER IF EXISTS trg_admin_sales_update;
    DROP TRIGGER IF EXISTS trg_admin_sales_delete;
    DROP TRIGGER IF EXISTS trg_admin_purchases_insert;
    DROP TRIGGER IF EXISTS trg_admin_purchases_update;
    DROP TRIGGER IF EXISTS trg_admin_purchases_delete;
    DROP TRIGGER IF EXISTS trg_admin_returns_insert;
    DROP TRIGGER IF EXISTS trg_admin_returns_update;
    DROP TRIGGER IF EXISTS trg_admin_returns_delete;

    DROP TRIGGER IF EXISTS trg_transaction_sales_timestamp_insert;
    DROP TRIGGER IF EXISTS trg_transaction_sales_timestamp_update;
    DROP TRIGGER IF EXISTS trg_transaction_purchases_timestamp_insert;
    DROP TRIGGER IF EXISTS trg_transaction_purchases_timestamp_update;
    DROP TRIGGER IF EXISTS trg_transaction_returns_timestamp_insert;
    DROP TRIGGER IF EXISTS trg_transaction_returns_timestamp_update;

    CREATE TRIGGER trg_transaction_sales_timestamp_insert
    AFTER INSERT ON sales
    WHEN COALESCE(NEW.updatedAt, '') = ''
      AND COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE sales SET updatedAt = ${timestamp} WHERE id = NEW.id;
    END;
    CREATE TRIGGER trg_transaction_sales_timestamp_update
    AFTER UPDATE ON sales
    WHEN NEW.updatedAt IS OLD.updatedAt
      AND COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE sales SET updatedAt = ${timestamp} WHERE id = NEW.id;
    END;
    CREATE TRIGGER trg_transaction_purchases_timestamp_insert
    AFTER INSERT ON purchases
    WHEN COALESCE(NEW.updatedAt, '') = ''
      AND COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE purchases SET updatedAt = ${timestamp} WHERE id = NEW.id;
    END;
    CREATE TRIGGER trg_transaction_purchases_timestamp_update
    AFTER UPDATE ON purchases
    WHEN NEW.updatedAt IS OLD.updatedAt
      AND COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE purchases SET updatedAt = ${timestamp} WHERE id = NEW.id;
    END;
    CREATE TRIGGER trg_transaction_returns_timestamp_insert
    AFTER INSERT ON sales_returns
    WHEN COALESCE(NEW.updatedAt, '') = ''
      AND COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE sales_returns SET updatedAt = ${timestamp} WHERE id = NEW.id;
    END;
    CREATE TRIGGER trg_transaction_returns_timestamp_update
    AFTER UPDATE ON sales_returns
    WHEN NEW.updatedAt IS OLD.updatedAt
      AND COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      UPDATE sales_returns SET updatedAt = ${timestamp} WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_sales_insert
    AFTER INSERT ON sales
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_admin_sales_update
    AFTER UPDATE ON sales
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_admin_sales_delete
    AFTER DELETE ON sales
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || OLD.id, 'delete', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'delete', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_purchases_insert
    AFTER INSERT ON purchases
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_admin_purchases_update
    AFTER UPDATE ON purchases
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_admin_purchases_delete
    AFTER DELETE ON purchases
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || OLD.id, 'delete', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'delete', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_admin_returns_insert
    AFTER INSERT ON sales_returns
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_admin_returns_update
    AFTER UPDATE ON sales_returns
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || NEW.id, 'upsert', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'upsert', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_admin_returns_delete
    AFTER DELETE ON sales_returns
    WHEN COALESCE((SELECT last_pulled_at FROM sync_state WHERE table_name = '__applying_remote'), '0') <> '1'
    BEGIN
      INSERT INTO sync_queue (product_id, op, created_at, updated_at, attempts, next_retry_at, last_error)
      VALUES ('@ledger:' || OLD.id, 'delete', datetime('now'), ${timestamp}, 0, NULL, NULL)
      ON CONFLICT(product_id) DO UPDATE SET
        op = 'delete', created_at = datetime('now'), updated_at = excluded.updated_at,
        attempts = 0, next_retry_at = NULL, last_error = NULL;
    END;
  `);
}

function createSyncQueueTriggers(db) {
  db.exec(`
      DROP TRIGGER IF EXISTS trg_products_queue_insert;
      DROP TRIGGER IF EXISTS trg_products_queue_update;
      DROP TRIGGER IF EXISTS trg_products_queue_delete;

      CREATE TRIGGER trg_products_queue_insert
      AFTER INSERT ON products
      BEGIN
        UPDATE products
        SET synced = 0,
            updatedAt = COALESCE(updatedAt, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        WHERE id = NEW.id;

        INSERT INTO sync_queue (
          product_id,
          op,
          created_at,
          updated_at,
          attempts,
          next_retry_at,
          last_error
        )
        SELECT
          NEW.id,
          'upsert',
          datetime('now'),
          updatedAt,
          0,
          NULL,
          NULL
        FROM products
        WHERE id = NEW.id
        ON CONFLICT(product_id) DO UPDATE SET
          op = excluded.op,
          created_at = datetime('now'),
          updated_at = excluded.updated_at,
          attempts = 0,
          next_retry_at = NULL,
          last_error = NULL;
      END;

      CREATE TRIGGER trg_products_queue_update
      AFTER UPDATE ON products
      WHEN
        OLD.code IS NOT NEW.code OR
        OLD.barcode IS NOT NEW.barcode OR
        OLD.additionalCode IS NOT NEW.additionalCode OR
        OLD.categoryId IS NOT NEW.categoryId OR
        OLD.categoryName IS NOT NEW.categoryName OR
        OLD.subCategoryId IS NOT NEW.subCategoryId OR
        OLD.subCategoryName IS NOT NEW.subCategoryName OR
        OLD.titleEng IS NOT NEW.titleEng OR
        OLD.titleUrdu IS NOT NEW.titleUrdu OR
        OLD.packingType IS NOT NEW.packingType OR
        OLD.unitId IS NOT NEW.unitId OR
        OLD.unitName IS NOT NEW.unitName OR
        OLD.packSize IS NOT NEW.packSize OR
        OLD.purchasePrice IS NOT NEW.purchasePrice OR
        OLD.profitMargin IS NOT NEW.profitMargin OR
        OLD.retailPrice IS NOT NEW.retailPrice OR
        OLD.wholesalePrice IS NOT NEW.wholesalePrice OR
        OLD.averageCost IS NOT NEW.averageCost OR
        OLD.minStock IS NOT NEW.minStock OR
        OLD.reorderLevel IS NOT NEW.reorderLevel OR
        OLD.stockQty IS NOT NEW.stockQty OR
        OLD.location IS NOT NEW.location OR
        OLD.productType IS NOT NEW.productType OR
        OLD.taxPercent IS NOT NEW.taxPercent OR
        OLD.shortCode IS NOT NEW.shortCode OR
        OLD.shortLabel IS NOT NEW.shortLabel OR
        OLD.description IS NOT NEW.description OR
        OLD.useBatchExpiry IS NOT NEW.useBatchExpiry OR
        OLD.loosePackSize IS NOT NEW.loosePackSize OR
        OLD.inActive IS NOT NEW.inActive OR
        OLD.purchasePricingMode IS NOT NEW.purchasePricingMode OR
        OLD.purchaseDiscountPercent IS NOT NEW.purchaseDiscountPercent OR
        OLD.companyDiscountPercent IS NOT NEW.companyDiscountPercent OR
        OLD.effectiveCost IS NOT NEW.effectiveCost OR
        OLD.listPrice IS NOT NEW.listPrice OR
        OLD.price_updated_at IS NOT NEW.price_updated_at OR
        OLD.updatedAt IS NOT NEW.updatedAt
      BEGIN
        UPDATE products
        SET synced = 0,
            updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = NEW.id;

        INSERT INTO sync_queue (
          product_id,
          op,
          created_at,
          updated_at,
          attempts,
          next_retry_at,
          last_error
        )
        SELECT
          NEW.id,
          'upsert',
          datetime('now'),
          updatedAt,
          0,
          NULL,
          NULL
        FROM products
        WHERE id = NEW.id
        ON CONFLICT(product_id) DO UPDATE SET
          op = excluded.op,
          created_at = datetime('now'),
          updated_at = excluded.updated_at,
          attempts = 0,
          next_retry_at = NULL,
          last_error = NULL;
      END;

      CREATE TRIGGER trg_products_queue_delete
      AFTER DELETE ON products
      BEGIN
        INSERT INTO sync_queue (
          product_id,
          op,
          created_at,
          updated_at,
          attempts,
          next_retry_at,
          last_error
        )
        VALUES (
          OLD.id,
          'delete',
          datetime('now'),
          strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          0,
          NULL,
          NULL
        )
        ON CONFLICT(product_id) DO UPDATE SET
          op = excluded.op,
          created_at = datetime('now'),
          updated_at = excluded.updated_at,
          attempts = 0,
          next_retry_at = NULL,
          last_error = NULL;
      END;
  `);
}

function runAdditiveMigrations(db, dbPath) {
  let currentVersion = 0;
  try {
    const row = db.prepare('PRAGMA user_version;').get();
    if (row && typeof row.user_version === 'number') {
      currentVersion = row.user_version;
    }
  } catch (err) {
    console.warn('Could not read PRAGMA user_version:', err.message);
  }

  // Version 1: Additive column migrations guarded by tableHasColumn
  if (currentVersion < 1) {
    try {
      if (!tableHasColumn(db, 'sales', 'billStatus')) {
        db.exec("ALTER TABLE sales ADD COLUMN billStatus TEXT DEFAULT 'Paid';");
      }
    } catch (e) {
      console.warn('Migration v1 (sales.billStatus) note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 1;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 1:', e.message);
    }
  }

  // Version 2: List Price minus Discount pricing features
  if (currentVersion < 2) {
    try {
      if (dbPath && fs.existsSync(dbPath)) {
        backupDatabase(dbPath);
      }
    } catch (bkErr) {
      console.warn('Pre-migration v2 backup note:', bkErr.message);
    }

    try {
      // Products: purchasePricingMode ('list_discount' | 'direct', NULL = old behavior), purchaseDiscountPercent REAL NULL
      if (!tableHasColumn(db, 'products', 'purchasePricingMode')) {
        db.exec("ALTER TABLE products ADD COLUMN purchasePricingMode TEXT DEFAULT NULL;");
      }
      if (!tableHasColumn(db, 'products', 'purchaseDiscountPercent')) {
        db.exec("ALTER TABLE products ADD COLUMN purchaseDiscountPercent REAL DEFAULT NULL;");
      }

      // Purchase voucher items: pricingMode, listPrice, discountType ('percent' | 'flat'), discountValue, netCost
      if (!tableHasColumn(db, 'purchase_items', 'pricingMode')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN pricingMode TEXT DEFAULT 'direct';");
      }
      if (!tableHasColumn(db, 'purchase_items', 'listPrice')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN listPrice REAL DEFAULT 0;");
      }
      if (!tableHasColumn(db, 'purchase_items', 'discountType')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN discountType TEXT DEFAULT 'percent';");
      }
      if (!tableHasColumn(db, 'purchase_items', 'discountValue')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN discountValue REAL DEFAULT 0;");
      }
      if (!tableHasColumn(db, 'purchase_items', 'netCost')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN netCost REAL DEFAULT 0;");
      }

      // Sale items: costAtSale, listPrice, discountType, discountValue, purchaseDiscountAtSale
      if (!tableHasColumn(db, 'sale_items', 'costAtSale')) {
        db.exec("ALTER TABLE sale_items ADD COLUMN costAtSale REAL DEFAULT 0;");
      }
      if (!tableHasColumn(db, 'sale_items', 'listPrice')) {
        db.exec("ALTER TABLE sale_items ADD COLUMN listPrice REAL DEFAULT 0;");
      }
      if (!tableHasColumn(db, 'sale_items', 'discountType')) {
        db.exec("ALTER TABLE sale_items ADD COLUMN discountType TEXT DEFAULT 'percent';");
      }
      if (!tableHasColumn(db, 'sale_items', 'discountValue')) {
        db.exec("ALTER TABLE sale_items ADD COLUMN discountValue REAL DEFAULT 0;");
      }
      if (!tableHasColumn(db, 'sale_items', 'purchaseDiscountAtSale')) {
        db.exec("ALTER TABLE sale_items ADD COLUMN purchaseDiscountAtSale REAL DEFAULT 0;");
      }
    } catch (e) {
      console.warn('Migration v2 note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 2;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 2:', e.message);
    }
  }

  // Version 3: sale_return_items.purchasePrice, purchase_items.packSize
  if (currentVersion < 3) {
    try {
      if (!tableHasColumn(db, 'sale_return_items', 'purchasePrice')) {
        db.exec("ALTER TABLE sale_return_items ADD COLUMN purchasePrice REAL DEFAULT 0;");
      }
      if (!tableHasColumn(db, 'purchase_items', 'packSize')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN packSize REAL DEFAULT 1;");
      }
    } catch (e) {
      console.warn('Migration v3 note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 3;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 3:', e.message);
    }
  }

  // Version 4: Explicit List Price minus Discount columns & effectiveCost backfill
  if (currentVersion < 4) {
    try {
      if (dbPath && fs.existsSync(dbPath)) {
        backupDatabase(dbPath);
      }
    } catch (bkErr) {
      console.warn('Pre-migration v4 backup note:', bkErr.message);
    }

    try {
      if (!tableHasColumn(db, 'purchase_items', 'companyDiscountPercent')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN companyDiscountPercent REAL DEFAULT NULL;");
      }
      if (!tableHasColumn(db, 'purchase_items', 'effectiveCost')) {
        db.exec("ALTER TABLE purchase_items ADD COLUMN effectiveCost REAL DEFAULT NULL;");
      }
      if (!tableHasColumn(db, 'products', 'companyDiscountPercent')) {
        db.exec("ALTER TABLE products ADD COLUMN companyDiscountPercent REAL DEFAULT NULL;");
      }
      if (!tableHasColumn(db, 'products', 'effectiveCost')) {
        db.exec("ALTER TABLE products ADD COLUMN effectiveCost REAL DEFAULT NULL;");
      }
      if (!tableHasColumn(db, 'products', 'listPrice')) {
        db.exec("ALTER TABLE products ADD COLUMN listPrice REAL DEFAULT 0;");
        db.exec("UPDATE products SET listPrice = retailPrice WHERE listPrice = 0 OR listPrice IS NULL;");
      }
      if (!tableHasColumn(db, 'sale_items', 'effectiveCost')) {
        db.exec("ALTER TABLE sale_items ADD COLUMN effectiveCost REAL DEFAULT NULL;");
      }

      // Populate effectiveCost for old rows
      db.exec(`
        UPDATE products
        SET effectiveCost = CASE WHEN purchasePrice > 0 THEN purchasePrice ELSE averageCost END
        WHERE effectiveCost IS NULL;
      `);
      db.exec(`
        UPDATE products
        SET companyDiscountPercent = purchaseDiscountPercent
        WHERE companyDiscountPercent IS NULL AND purchasePricingMode = 'list_discount' AND purchaseDiscountPercent IS NOT NULL;
      `);
      db.exec(`
        UPDATE purchase_items
        SET effectiveCost = CASE WHEN netCost > 0 THEN netCost WHEN tradePrice > 0 THEN tradePrice ELSE 0 END
        WHERE effectiveCost IS NULL;
      `);
      db.exec(`
        UPDATE purchase_items
        SET companyDiscountPercent = discountValue
        WHERE companyDiscountPercent IS NULL AND pricingMode = 'list_discount' AND discountValue > 0;
      `);
      db.exec(`
        UPDATE sale_items
        SET effectiveCost = CASE WHEN costAtSale > 0 THEN costAtSale WHEN purchasePrice > 0 THEN purchasePrice ELSE 0 END
        WHERE effectiveCost IS NULL;
      `);
    } catch (e) {
      console.warn('Migration v4 note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 4;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 4:', e.message);
    }
  }

  // Version 5: Sales profitMethod (direct | list)
  if (currentVersion < 5) {
    try {
      if (!tableHasColumn(db, 'sales', 'profitMethod')) {
        db.exec("ALTER TABLE sales ADD COLUMN profitMethod TEXT DEFAULT 'direct';");
      }
    } catch (e) {
      console.warn('Migration v5 (sales.profitMethod) note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 5;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 5:', e.message);
    }
  }

  // Version 6: products.listPrice column check
  if (currentVersion < 6) {
    try {
      if (!tableHasColumn(db, 'products', 'listPrice')) {
        db.exec("ALTER TABLE products ADD COLUMN listPrice REAL DEFAULT 0;");
        db.exec("UPDATE products SET listPrice = retailPrice WHERE listPrice = 0 OR listPrice IS NULL;");
      }
    } catch (e) {
      console.warn('Migration v6 (products.listPrice) note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 6;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 6:', e.message);
    }
  }

  // Version 7: purchases.paymentType (Credit | Cash)
  if (currentVersion < 7) {
    try {
      if (!tableHasColumn(db, 'purchases', 'paymentType')) {
        db.exec("ALTER TABLE purchases ADD COLUMN paymentType TEXT DEFAULT 'Credit';");
      }
    } catch (e) {
      console.warn('Migration v7 (purchases.paymentType) note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 7;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 7:', e.message);
    }
  }

  // Version 8: price_updated_at column for tracking when product prices last changed
  // Used by LAN Sync Server /api/price-updates endpoint for employee mobile apps
  if (currentVersion < 8) {
    try {
      if (!tableHasColumn(db, 'products', 'price_updated_at')) {
        db.exec("ALTER TABLE products ADD COLUMN price_updated_at TEXT DEFAULT NULL;");
      }
      // Backfill existing rows: set price_updated_at = updatedAt (best effort)
      try {
        db.exec("UPDATE products SET price_updated_at = updatedAt WHERE price_updated_at IS NULL;");
      } catch (_bkErr) {}
    } catch (e) {
      console.warn('Migration v8 (products.price_updated_at) note:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 8;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 8:', e.message);
    }
  }

  // Version 9: Cloud Sync outbox table for Supabase synchronization
  if (currentVersion < 9) {
    try {
      // Create sync_outbox table for tracking changes to sync with Supabase
      db.exec(`
        CREATE TABLE IF NOT EXISTS sync_outbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id TEXT NOT NULL,
          op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
          created_at TEXT DEFAULT (datetime('now')),
          attempts INTEGER DEFAULT 0,
          last_error TEXT DEFAULT NULL
        )
      `);

      // Index for efficient querying
      db.exec('CREATE INDEX IF NOT EXISTS idx_sync_outbox_created_at ON sync_outbox(created_at)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_sync_outbox_attempts ON sync_outbox(attempts)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_sync_outbox_product_id ON sync_outbox(product_id)');

      // Create sync_status table for tracking sync state
      db.exec(`
        CREATE TABLE IF NOT EXISTS sync_status (
          key TEXT PRIMARY KEY,
          value TEXT,
          updated_at TEXT DEFAULT (datetime('now'))
        )
      `);

      // Initialize sync status
      db.exec(`
        INSERT OR REPLACE INTO sync_status (key, value) VALUES
        ('last_sync_time', NULL),
        ('last_sync_success', NULL),
        ('pending_count', '0'),
        ('full_sync_completed', '0')
      `);
    } catch (e) {
      console.warn('Migration v9 (sync_outbox) failed:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 9;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 9:', e.message);
    }
  }

  // Version 10: durable offline-first sync metadata
  if (currentVersion < 10) {
    try {
      if (!tableHasColumn(db, 'products', 'synced')) {
        db.exec('ALTER TABLE products ADD COLUMN synced INTEGER NOT NULL DEFAULT 1;');
      }

      if (!tableHasColumn(db, 'sync_outbox', 'updated_at')) {
        db.exec('ALTER TABLE sync_outbox ADD COLUMN updated_at TEXT;');
      }
      if (!tableHasColumn(db, 'sync_outbox', 'next_retry_at')) {
        db.exec('ALTER TABLE sync_outbox ADD COLUMN next_retry_at TEXT DEFAULT NULL;');
      }

      db.exec(`
        UPDATE sync_outbox
        SET updated_at = COALESCE(updated_at, created_at, datetime('now'))
        WHERE updated_at IS NULL;
      `);

      db.exec(`
        DELETE FROM sync_outbox
        WHERE id NOT IN (
          SELECT MAX(id)
          FROM sync_outbox
          GROUP BY product_id
        );
      `);
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_sync_outbox_product_id
        ON sync_outbox(product_id);
      `);
      db.exec(`
        INSERT OR REPLACE INTO sync_status (key, value)
        VALUES ('sync_state', 'Pending');
      `);

      db.exec(`
        DROP TRIGGER IF EXISTS trg_products_queue_insert;
        DROP TRIGGER IF EXISTS trg_products_queue_update;
        DROP TRIGGER IF EXISTS trg_products_queue_delete;

        CREATE TRIGGER trg_products_queue_insert
        AFTER INSERT ON products
        BEGIN
          UPDATE products
          SET synced = 0,
              updatedAt = COALESCE(updatedAt, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          WHERE id = NEW.id;

          INSERT INTO sync_outbox (
            product_id,
            op,
            created_at,
            updated_at,
            attempts,
            next_retry_at,
            last_error
          )
          SELECT
            NEW.id,
            'upsert',
            datetime('now'),
            updatedAt,
            0,
            NULL,
            NULL
          FROM products
          WHERE id = NEW.id
          ON CONFLICT(product_id) DO UPDATE SET
            op = excluded.op,
            created_at = datetime('now'),
            updated_at = excluded.updated_at,
            attempts = 0,
            next_retry_at = NULL,
            last_error = NULL;
        END;

        CREATE TRIGGER trg_products_queue_update
        AFTER UPDATE ON products
        WHEN
          OLD.code IS NOT NEW.code OR
          OLD.barcode IS NOT NEW.barcode OR
          OLD.additionalCode IS NOT NEW.additionalCode OR
          OLD.categoryId IS NOT NEW.categoryId OR
          OLD.categoryName IS NOT NEW.categoryName OR
          OLD.subCategoryId IS NOT NEW.subCategoryId OR
          OLD.subCategoryName IS NOT NEW.subCategoryName OR
          OLD.titleEng IS NOT NEW.titleEng OR
          OLD.titleUrdu IS NOT NEW.titleUrdu OR
          OLD.packingType IS NOT NEW.packingType OR
          OLD.unitId IS NOT NEW.unitId OR
          OLD.unitName IS NOT NEW.unitName OR
          OLD.packSize IS NOT NEW.packSize OR
          OLD.purchasePrice IS NOT NEW.purchasePrice OR
          OLD.profitMargin IS NOT NEW.profitMargin OR
          OLD.retailPrice IS NOT NEW.retailPrice OR
          OLD.wholesalePrice IS NOT NEW.wholesalePrice OR
          OLD.averageCost IS NOT NEW.averageCost OR
          OLD.minStock IS NOT NEW.minStock OR
          OLD.reorderLevel IS NOT NEW.reorderLevel OR
          OLD.stockQty IS NOT NEW.stockQty OR
          OLD.location IS NOT NEW.location OR
          OLD.productType IS NOT NEW.productType OR
          OLD.taxPercent IS NOT NEW.taxPercent OR
          OLD.shortCode IS NOT NEW.shortCode OR
          OLD.shortLabel IS NOT NEW.shortLabel OR
          OLD.description IS NOT NEW.description OR
          OLD.useBatchExpiry IS NOT NEW.useBatchExpiry OR
          OLD.loosePackSize IS NOT NEW.loosePackSize OR
          OLD.inActive IS NOT NEW.inActive OR
          OLD.purchasePricingMode IS NOT NEW.purchasePricingMode OR
          OLD.purchaseDiscountPercent IS NOT NEW.purchaseDiscountPercent OR
          OLD.companyDiscountPercent IS NOT NEW.companyDiscountPercent OR
          OLD.effectiveCost IS NOT NEW.effectiveCost OR
          OLD.listPrice IS NOT NEW.listPrice OR
          OLD.price_updated_at IS NOT NEW.price_updated_at OR
          OLD.updatedAt IS NOT NEW.updatedAt
        BEGIN
          UPDATE products
          SET synced = 0,
              updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = NEW.id;

          INSERT INTO sync_outbox (
            product_id,
            op,
            created_at,
            updated_at,
            attempts,
            next_retry_at,
            last_error
          )
          SELECT
            NEW.id,
            'upsert',
            datetime('now'),
            updatedAt,
            0,
            NULL,
            NULL
          FROM products
          WHERE id = NEW.id
          ON CONFLICT(product_id) DO UPDATE SET
            op = excluded.op,
            created_at = datetime('now'),
            updated_at = excluded.updated_at,
            attempts = 0,
            next_retry_at = NULL,
            last_error = NULL;
        END;

        CREATE TRIGGER trg_products_queue_delete
        AFTER DELETE ON products
        BEGIN
          INSERT INTO sync_outbox (
            product_id,
            op,
            created_at,
            updated_at,
            attempts,
            next_retry_at,
            last_error
          )
          VALUES (
            OLD.id,
            'delete',
            datetime('now'),
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
            0,
            NULL,
            NULL
          )
          ON CONFLICT(product_id) DO UPDATE SET
            op = excluded.op,
            created_at = datetime('now'),
            updated_at = excluded.updated_at,
            attempts = 0,
            next_retry_at = NULL,
            last_error = NULL;
        END;
      `);
    } catch (e) {
      console.warn('Migration v10 (offline sync metadata) failed:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 10;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 10:', e.message);
    }
  }

  // Version 11: explicit sync_queue name for durable offline writes
  if (currentVersion < 11) {
    try {
      const hasSyncQueue = tableHasTable(db, 'sync_queue');
      const hasLegacyOutbox = tableHasTable(db, 'sync_outbox');

      if (!hasSyncQueue && hasLegacyOutbox) {
        db.exec(`
          DROP TRIGGER IF EXISTS trg_products_queue_insert;
          DROP TRIGGER IF EXISTS trg_products_queue_update;
          DROP TRIGGER IF EXISTS trg_products_queue_delete;

          CREATE TABLE sync_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id TEXT NOT NULL,
            op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
            created_at TEXT DEFAULT (datetime('now')),
            attempts INTEGER DEFAULT 0,
            last_error TEXT DEFAULT NULL,
            updated_at TEXT,
            next_retry_at TEXT DEFAULT NULL
          );
          INSERT INTO sync_queue (
            product_id,
            op,
            created_at,
            attempts,
            last_error,
            updated_at,
            next_retry_at
          )
          SELECT
            product_id,
            op,
            created_at,
            attempts,
            last_error,
            updated_at,
            next_retry_at
          FROM sync_outbox;
          DROP TABLE sync_outbox;
        `);
      } else if (!hasSyncQueue) {
        db.exec(`
          CREATE TABLE sync_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id TEXT NOT NULL,
            op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
            created_at TEXT DEFAULT (datetime('now')),
            attempts INTEGER DEFAULT 0,
            last_error TEXT DEFAULT NULL,
            updated_at TEXT,
            next_retry_at TEXT DEFAULT NULL
          );
        `);
      }

      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_sync_queue_product_id
        ON sync_queue(product_id);
        CREATE INDEX IF NOT EXISTS idx_sync_queue_created_at
        ON sync_queue(created_at);
        CREATE INDEX IF NOT EXISTS idx_sync_queue_next_retry_at
        ON sync_queue(next_retry_at);
      `);

      db.exec(`
        UPDATE sync_queue
        SET updated_at = COALESCE(updated_at, created_at, datetime('now'))
        WHERE updated_at IS NULL;
      `);
    } catch (e) {
      console.warn('Migration v11 (sync_queue) failed:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 11;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 11:', e.message);
    }
  }

  // Version 12: bind product triggers to the explicit sync_queue table
  if (currentVersion < 12) {
    try {
      if (!tableHasTable(db, 'sync_queue')) {
        throw new Error('sync_queue table is missing');
      }
      createSyncQueueTriggers(db);
    } catch (e) {
      console.warn('Migration v12 (sync_queue triggers) failed:', e.message);
    }

    try {
      db.exec('PRAGMA user_version = 12;');
    } catch (e) {
      console.warn('Could not update PRAGMA user_version to 12:', e.message);
    }
  }
}

function initDatabase(dbPath) {
  if (dbInstance) return dbInstance;

  if (!DatabaseSync) {
    console.log('node:sqlite not available in this Node/Electron version. Using robust JSON database fallback.');
    const res = initJsonFallback(dbPath);
    generalInfoDb.initGeneralInfo(dbInstance, isJsonFallback, jsonData, saveJsonData, checkpoint);
    accountsDb.initAccountsDb(dbInstance, isJsonFallback, jsonData, saveJsonData, checkpoint, generalInfoDb);
    tradeFeaturesDb.initTradeFeatures(dbInstance, isJsonFallback, jsonData, saveJsonData);
    return res;
  }

  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);

    db.exec('PRAGMA journal_mode = WAL;');

    // 1. Units
    db.exec(`
      CREATE TABLE IF NOT EXISTS units (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        symbol TEXT DEFAULT '',
        createdAt TEXT NOT NULL
      );
    `);

    // 2. Product Types
    db.exec(`
      CREATE TABLE IF NOT EXISTS product_types (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        createdAt TEXT NOT NULL
      );
    `);

    // 3. Product Categories
    db.exec(`
      CREATE TABLE IF NOT EXISTS product_categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT DEFAULT '',
        createdAt TEXT NOT NULL
      );
    `);

    // 4. Product Sub Categories
    db.exec(`
      CREATE TABLE IF NOT EXISTS product_sub_categories (
        id TEXT PRIMARY KEY,
        categoryId TEXT NOT NULL,
        name TEXT NOT NULL,
        code TEXT DEFAULT '',
        createdAt TEXT NOT NULL
      );
    `);

    // 5. Products (Master Product Catalog)
    db.exec(`
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        barcode TEXT DEFAULT '',
        additionalCode TEXT DEFAULT '',
        categoryId TEXT DEFAULT '',
        categoryName TEXT DEFAULT '',
        subCategoryId TEXT DEFAULT '',
        subCategoryName TEXT DEFAULT '',
        titleEng TEXT NOT NULL,
        titleUrdu TEXT DEFAULT '',
        packingType TEXT DEFAULT 'Piece',
        unitId TEXT DEFAULT '',
        unitName TEXT DEFAULT '',
        packSize REAL DEFAULT 1,
        purchasePrice REAL DEFAULT 0,
        profitMargin REAL DEFAULT 0,
        retailPrice REAL DEFAULT 0,
        wholesalePrice REAL DEFAULT 0,
        averageCost REAL DEFAULT 0,
        minStock REAL DEFAULT 0,
        reorderLevel REAL DEFAULT 0,
        stockQty REAL DEFAULT 0,
        location TEXT DEFAULT '',
        productType TEXT DEFAULT 'Both',
        taxPercent REAL DEFAULT 0,
        shortCode TEXT DEFAULT '',
        shortLabel TEXT DEFAULT '',
        description TEXT DEFAULT '',
        useBatchExpiry INTEGER DEFAULT 0,
        loosePackSize INTEGER DEFAULT 0,
        inActive INTEGER DEFAULT 0,
        purchasePricingMode TEXT DEFAULT NULL,
        purchaseDiscountPercent REAL DEFAULT NULL,
        companyDiscountPercent REAL DEFAULT NULL,
        effectiveCost REAL DEFAULT NULL,
        listPrice REAL DEFAULT 0,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
    `);

    // 6. Purchases (Header)
    db.exec(`
      CREATE TABLE IF NOT EXISTS purchases (
        id TEXT PRIMARY KEY,
        voucherNo TEXT UNIQUE NOT NULL,
        manualNo TEXT DEFAULT '',
        entryDate TEXT NOT NULL,
        partyId TEXT NOT NULL,
        partyTitle TEXT NOT NULL,
        description TEXT DEFAULT '',
        storeTitle TEXT DEFAULT 'Store',
        receivable REAL DEFAULT 0,
        contactPerson TEXT DEFAULT '',
        dueDate TEXT DEFAULT '',
        paymentType TEXT DEFAULT 'Credit',
        totalAmount REAL DEFAULT 0,
        discount REAL DEFAULT 0,
        freightDisc REAL DEFAULT 0,
        freightExpn REAL DEFAULT 0,
        salesTax REAL DEFAULT 0,
        extraCharges REAL DEFAULT 0,
        grandTotal REAL DEFAULT 0,
        itemsJson TEXT DEFAULT '[]',
        createdAt TEXT NOT NULL
      );
    `);

    // 7. Purchase Items (Line Items)
    db.exec(`
      CREATE TABLE IF NOT EXISTS purchase_items (
        id TEXT PRIMARY KEY,
        purchaseId TEXT NOT NULL,
        srNo INTEGER DEFAULT 1,
        productId TEXT,
        productCode TEXT NOT NULL,
        productTitle TEXT NOT NULL,
        packQty REAL DEFAULT 0,
        unitQty REAL DEFAULT 0,
        bonus REAL DEFAULT 0,
        tradePrice REAL DEFAULT 0,
        profitMargin REAL DEFAULT 0,
        retailPrice REAL DEFAULT 0,
        wholesalePrice REAL DEFAULT 0,
        tradeOffer REAL DEFAULT 0,
        discountPercent REAL DEFAULT 0,
        netAmount REAL DEFAULT 0
      );
    `);

    // 8. Sales (Header)
    db.exec(`
      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY,
        voucherNo TEXT UNIQUE NOT NULL,
        manualNo TEXT DEFAULT '',
        entryDate TEXT NOT NULL,
        partyId TEXT NOT NULL,
        partyTitle TEXT NOT NULL,
        customerPhone TEXT DEFAULT '',
        areaName TEXT DEFAULT '',
        description TEXT DEFAULT '',
        storeTitle TEXT DEFAULT 'Main Store',
        paymentType TEXT DEFAULT 'Cash',
        previousBalance REAL DEFAULT 0,
        grossAmount REAL DEFAULT 0,
        discount REAL DEFAULT 0,
        netAmount REAL DEFAULT 0,
        paidAmount REAL DEFAULT 0,
        balanceDue REAL DEFAULT 0,
        billStatus TEXT DEFAULT 'Paid',
        profitMethod TEXT DEFAULT 'direct',
        itemsJson TEXT DEFAULT '[]',
        createdAt TEXT NOT NULL
      );
    `);

    // 9. Sale Items (Line items with Purchase & Wholesale rate visibility)
    db.exec(`
      CREATE TABLE IF NOT EXISTS sale_items (
        id TEXT PRIMARY KEY,
        saleId TEXT NOT NULL,
        srNo INTEGER DEFAULT 1,
        productId TEXT,
        productCode TEXT NOT NULL,
        productTitle TEXT NOT NULL,
        packSize REAL DEFAULT 1,
        packQty REAL DEFAULT 0,
        unitQty REAL DEFAULT 0,
        totalQty REAL DEFAULT 0,
        purchasePrice REAL DEFAULT 0,
        wholesalePrice REAL DEFAULT 0,
        retailPrice REAL DEFAULT 0,
        salePrice REAL DEFAULT 0,
        discountPercent REAL DEFAULT 0,
        discountAmount REAL DEFAULT 0,
        netAmount REAL DEFAULT 0,
        createdAt TEXT NOT NULL
      );
    `);

    // 10. Sales Returns (Customer return vouchers)
    db.exec(`
      CREATE TABLE IF NOT EXISTS sales_returns (
        id TEXT PRIMARY KEY,
        returnNo TEXT UNIQUE NOT NULL,
        saleVoucherRef TEXT DEFAULT '',
        entryDate TEXT NOT NULL,
        partyId TEXT NOT NULL,
        partyTitle TEXT NOT NULL,
        customerPhone TEXT DEFAULT '',
        areaName TEXT DEFAULT '',
        description TEXT DEFAULT '',
        refundMode TEXT DEFAULT 'Credit',
        totalItems INTEGER DEFAULT 0,
        totalPieces REAL DEFAULT 0,
        totalAmount REAL DEFAULT 0,
        paidRefund REAL DEFAULT 0,
        itemsJson TEXT DEFAULT '[]',
        createdAt TEXT NOT NULL
      );
    `);

    // 11. Sale Return Items (Returned items that restore stock)
    db.exec(`
      CREATE TABLE IF NOT EXISTS sale_return_items (
        id TEXT PRIMARY KEY,
        returnId TEXT NOT NULL,
        srNo INTEGER DEFAULT 1,
        productId TEXT,
        productCode TEXT NOT NULL,
        productTitle TEXT NOT NULL,
        packSize REAL DEFAULT 1,
        packQty REAL DEFAULT 0,
        unitQty REAL DEFAULT 0,
        totalQty REAL DEFAULT 0,
        returnRate REAL DEFAULT 0,
        netAmount REAL DEFAULT 0,
        condition TEXT DEFAULT 'Good',
        createdAt TEXT NOT NULL
      );
    `);

    // 11. Application Settings & Preferences
    db.exec(`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sale_items_saleId ON sale_items (saleId);
      CREATE INDEX IF NOT EXISTS idx_sale_items_productId ON sale_items (productId);
      CREATE INDEX IF NOT EXISTS idx_purchase_items_purchaseId ON purchase_items (purchaseId);
      CREATE INDEX IF NOT EXISTS idx_purchase_items_productId ON purchase_items (productId);
      CREATE INDEX IF NOT EXISTS idx_sales_party_date ON sales (partyId, entryDate);
      CREATE INDEX IF NOT EXISTS idx_purchases_party_date ON purchases (partyId, entryDate);
      CREATE INDEX IF NOT EXISTS idx_sales_returns_party_date ON sales_returns (partyId, entryDate);
      CREATE INDEX IF NOT EXISTS idx_sale_return_items_returnId ON sale_return_items (returnId);
      CREATE INDEX IF NOT EXISTS idx_products_code ON products (code);
    `);

    // Run versioned additive schema migrations
    runAdditiveMigrations(db, dbPath);

    seedDefaultAppSettings(db);

    dbInstance = db;
    generalInfoDb.initGeneralInfo(dbInstance, isJsonFallback, jsonData, saveJsonData, checkpoint);
    accountsDb.initAccountsDb(dbInstance, isJsonFallback, jsonData, saveJsonData, checkpoint, generalInfoDb);
    tradeFeaturesDb.initTradeFeatures(dbInstance, isJsonFallback, jsonData, saveJsonData);
    initializeAdminSyncSchema(dbInstance);
    return dbInstance;
  } catch (err) {
    console.warn('SQLite init failed, falling back to JSON database:', err);
    const res = initJsonFallback(dbPath);
    generalInfoDb.initGeneralInfo(dbInstance, isJsonFallback, jsonData, saveJsonData, checkpoint);
    accountsDb.initAccountsDb(dbInstance, isJsonFallback, jsonData, saveJsonData, checkpoint, generalInfoDb);
    tradeFeaturesDb.initTradeFeatures(dbInstance, isJsonFallback, jsonData, saveJsonData);
    return res;
  }
}

// ============================================
// UNITS CRUD
// ============================================
function getAllUnits() {
  if (isJsonFallback) return [...jsonData.units].sort((a, b) => a.name.localeCompare(b.name));
  if (!dbInstance) throw new Error('DB not initialized');
  return dbInstance.prepare('SELECT * FROM units ORDER BY name ASC').all();
}

function saveUnit(unit) {
  const id = unit.id || `u-${Date.now()}`;
  const now = new Date().toISOString();
  if (isJsonFallback) {
    const idx = jsonData.units.findIndex(u => u.id === id);
    if (idx !== -1) {
      jsonData.units[idx] = { ...jsonData.units[idx], name: unit.name, symbol: unit.symbol || '' };
    } else {
      jsonData.units.push({ id, name: unit.name, symbol: unit.symbol || '', createdAt: now });
    }
    saveJsonData();
    return { success: true, id };
  }
  const existing = dbInstance.prepare('SELECT id FROM units WHERE id = ?').get(id);
  if (existing) {
    dbInstance.prepare('UPDATE units SET name = ?, symbol = ? WHERE id = ?').run(unit.name, unit.symbol || '', id);
  } else {
    dbInstance.prepare('INSERT INTO units (id, name, symbol, createdAt) VALUES (?, ?, ?, ?)').run(id, unit.name, unit.symbol || '', now);
  }
  checkpoint();
  return { success: true, id };
}

function deleteUnit(id) {
  if (isJsonFallback) {
    jsonData.units = jsonData.units.filter(u => u.id !== id);
    saveJsonData();
    return { success: true };
  }
  dbInstance.prepare('DELETE FROM units WHERE id = ?').run(id);
  checkpoint();
  return { success: true };
}

// ============================================
// PRODUCT TYPES CRUD
// ============================================
function getAllProductTypes() {
  if (isJsonFallback) return [...jsonData.product_types].sort((a, b) => a.name.localeCompare(b.name));
  if (!dbInstance) throw new Error('DB not initialized');
  return dbInstance.prepare('SELECT * FROM product_types ORDER BY name ASC').all();
}

function saveProductType(pt) {
  const id = pt.id || `pt-${Date.now()}`;
  const now = new Date().toISOString();
  if (isJsonFallback) {
    const idx = jsonData.product_types.findIndex(p => p.id === id);
    if (idx !== -1) {
      jsonData.product_types[idx] = { ...jsonData.product_types[idx], name: pt.name, description: pt.description || '' };
    } else {
      jsonData.product_types.push({ id, name: pt.name, description: pt.description || '', createdAt: now });
    }
    saveJsonData();
    return { success: true, id };
  }
  const existing = dbInstance.prepare('SELECT id FROM product_types WHERE id = ?').get(id);
  if (existing) {
    dbInstance.prepare('UPDATE product_types SET name = ?, description = ? WHERE id = ?').run(pt.name, pt.description || '', id);
  } else {
    dbInstance.prepare('INSERT INTO product_types (id, name, description, createdAt) VALUES (?, ?, ?, ?)').run(id, pt.name, pt.description || '', now);
  }
  checkpoint();
  return { success: true, id };
}

function deleteProductType(id) {
  if (isJsonFallback) {
    jsonData.product_types = jsonData.product_types.filter(p => p.id !== id);
    saveJsonData();
    return { success: true };
  }
  dbInstance.prepare('DELETE FROM product_types WHERE id = ?').run(id);
  checkpoint();
  return { success: true };
}

// ============================================
// PRODUCT CATEGORIES & SUB-CATEGORIES CRUD
// ============================================
function getAllProductCategories() {
  if (isJsonFallback) return [...jsonData.product_categories].sort((a, b) => a.name.localeCompare(b.name));
  if (!dbInstance) throw new Error('DB not initialized');
  return dbInstance.prepare('SELECT * FROM product_categories ORDER BY name ASC').all();
}

function saveProductCategory(cat) {
  const id = cat.id || `cat-${Date.now()}`;
  const now = new Date().toISOString();
  if (isJsonFallback) {
    const idx = jsonData.product_categories.findIndex(c => c.id === id);
    if (idx !== -1) {
      jsonData.product_categories[idx] = { ...jsonData.product_categories[idx], name: cat.name, code: cat.code || '' };
    } else {
      jsonData.product_categories.push({ id, name: cat.name, code: cat.code || '', createdAt: now });
    }
    saveJsonData();
    return { success: true, id };
  }
  const existing = dbInstance.prepare('SELECT id FROM product_categories WHERE id = ?').get(id);
  if (existing) {
    dbInstance.prepare('UPDATE product_categories SET name = ?, code = ? WHERE id = ?').run(cat.name, cat.code || '', id);
  } else {
    dbInstance.prepare('INSERT INTO product_categories (id, name, code, createdAt) VALUES (?, ?, ?, ?)').run(id, cat.name, cat.code || '', now);
  }
  checkpoint();
  return { success: true, id };
}

function deleteProductCategory(id) {
  if (isJsonFallback) {
    jsonData.product_categories = jsonData.product_categories.filter(c => c.id !== id);
    jsonData.product_sub_categories = jsonData.product_sub_categories.filter(s => s.categoryId !== id);
    saveJsonData();
    return { success: true };
  }
  dbInstance.prepare('DELETE FROM product_categories WHERE id = ?').run(id);
  dbInstance.prepare('DELETE FROM product_sub_categories WHERE categoryId = ?').run(id);
  checkpoint();
  return { success: true };
}

function getSubCategoriesByCategory(categoryId = null) {
  if (isJsonFallback) {
    let list = [...jsonData.product_sub_categories];
    if (categoryId) list = list.filter(s => s.categoryId === categoryId);
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }
  if (!dbInstance) throw new Error('DB not initialized');
  if (categoryId) {
    return dbInstance.prepare('SELECT * FROM product_sub_categories WHERE categoryId = ? ORDER BY name ASC').all(categoryId);
  }
  return dbInstance.prepare('SELECT * FROM product_sub_categories ORDER BY name ASC').all();
}

function saveProductSubCategory(sub) {
  const id = sub.id || `sub-${Date.now()}`;
  const now = new Date().toISOString();
  if (isJsonFallback) {
    const idx = jsonData.product_sub_categories.findIndex(s => s.id === id);
    if (idx !== -1) {
      jsonData.product_sub_categories[idx] = {
        ...jsonData.product_sub_categories[idx],
        categoryId: sub.categoryId,
        name: sub.name,
        code: sub.code || ''
      };
    } else {
      jsonData.product_sub_categories.push({
        id,
        categoryId: sub.categoryId,
        name: sub.name,
        code: sub.code || '',
        createdAt: now
      });
    }
    saveJsonData();
    return { success: true, id };
  }
  const existing = dbInstance.prepare('SELECT id FROM product_sub_categories WHERE id = ?').get(id);
  if (existing) {
    dbInstance.prepare('UPDATE product_sub_categories SET categoryId = ?, name = ?, code = ? WHERE id = ?').run(sub.categoryId, sub.name, sub.code || '', id);
  } else {
    dbInstance.prepare('INSERT INTO product_sub_categories (id, categoryId, name, code, createdAt) VALUES (?, ?, ?, ?, ?)').run(id, sub.categoryId, sub.name, sub.code || '', now);
  }
  checkpoint();
  return { success: true, id };
}

function deleteProductSubCategory(id) {
  if (isJsonFallback) {
    jsonData.product_sub_categories = jsonData.product_sub_categories.filter(s => s.id !== id);
    saveJsonData();
    return { success: true };
  }
  dbInstance.prepare('DELETE FROM product_sub_categories WHERE id = ?').run(id);
  checkpoint();
  return { success: true };
}

// ============================================
// PRODUCTS (PRODUCT INFO) CRUD
// ============================================
function getAllProducts() {
  if (isJsonFallback) return [...jsonData.products].sort((a, b) => a.code.localeCompare(b.code));
  if (!dbInstance) throw new Error('DB not initialized');
  return dbInstance.prepare('SELECT * FROM products ORDER BY CAST(code AS INTEGER) ASC, code ASC').all();
}

function getProductById(id) {
  if (isJsonFallback) return jsonData.products.find(p => p.id === id) || null;
  return dbInstance.prepare('SELECT * FROM products WHERE id = ?').get(id) || null;
}

function getProductByCode(code) {
  if (isJsonFallback) return jsonData.products.find(p => p.code === code) || null;
  return dbInstance.prepare('SELECT * FROM products WHERE code = ?').get(code) || null;
}

function getNextProductCode() {
  const prods = getAllProducts();
  if (!prods || prods.length === 0) return '101';
  const numericCodes = prods
    .map(p => parseInt(p.code, 10))
    .filter(n => !isNaN(n) && n >= 100);
  if (numericCodes.length === 0) return '101';
  const max = Math.max(...numericCodes);
  return String(max + 1);
}

function saveProduct(p) {
  const isNew = !p.id || p.isNew === true;
  let id = isNew ? `prod-${Date.now()}` : p.id;
  let code = String(p.code || '').trim();
  const now = new Date().toISOString();

  if (isNew) {
    if (!code) {
      code = getNextProductCode();
    } else {
      const codeTaken = isJsonFallback
        ? jsonData.products.some(pr => String(pr.code || '').trim().toLowerCase() === code.toLowerCase())
        : dbInstance.prepare('SELECT id FROM products WHERE LOWER(TRIM(code)) = ?').get(code.toLowerCase());
      if (codeTaken) {
        throw new Error(`Product Code [${code}] is already in use by another product! Please assign a unique code.`);
      }
    }
  } else {
    if (code) {
      const codeCollision = isJsonFallback
        ? jsonData.products.some(pr => String(pr.code || '').trim().toLowerCase() === code.toLowerCase() && pr.id !== id)
        : dbInstance.prepare('SELECT id FROM products WHERE LOWER(TRIM(code)) = ? AND id != ?').get(code.toLowerCase(), id);
      if (codeCollision) {
        throw new Error(`Product Code [${code}] is already in use by another product! Please assign a unique code.`);
      }
    }
  }

  const pricingMode = p.purchasePricingMode === 'list_discount' ? 'list_discount' : 'direct';
  const discPercent = (p.purchaseDiscountPercent !== undefined && p.purchaseDiscountPercent !== null && p.purchaseDiscountPercent !== '')
    ? Number(p.purchaseDiscountPercent)
    : ((p.companyDiscountPercent !== undefined && p.companyDiscountPercent !== null && p.companyDiscountPercent !== '') ? Number(p.companyDiscountPercent) : null);

  const rawRetail = Number(p.retailPrice) || 0;
  const listP = Number(p.listPrice !== undefined && p.listPrice !== null && Number(p.listPrice) > 0 ? p.listPrice : rawRetail);
  let finalRetail = rawRetail > 0 ? rawRetail : listP;
  let finalWholesale = Number(p.wholesalePrice) || 0;
  let actualCost = Number(p.purchasePrice) || 0;

  if (pricingMode === 'list_discount') {
    // 1. List Price must remain quoted base reference
    // 2. Retail Price & Sale Price must remain set to List Price (e.g. 1,200). DO NOT overwrite with discounted value!
    finalRetail = listP;
    if (finalWholesale <= 0) finalWholesale = listP;
    // 3. Calculated discounted amount ONLY assigned to Actual Price (Purchase / Cost Price)
    if (discPercent !== null && listP > 0) {
      actualCost = Math.round(listP * (1 - (discPercent / 100)) * 100) / 100;
    }
  }

  if (isJsonFallback) {
    const idx = jsonData.products.findIndex(pr => pr.id === id);
    const updatedRecord = {
      id,
      code,
      barcode: p.barcode || '',
      additionalCode: p.additionalCode || '',
      categoryId: p.categoryId || '',
      categoryName: p.categoryName || '',
      subCategoryId: p.subCategoryId || '',
      subCategoryName: p.subCategoryName || '',
      titleEng: p.titleEng || '',
      titleUrdu: p.titleUrdu || '',
      packingType: p.packingType || 'Piece',
      unitId: p.unitId || '',
      unitName: p.unitName || '',
      packSize: Number(p.packSize) || 1,
      purchasePrice: actualCost,
      profitMargin: Number(p.profitMargin) || 0,
      retailPrice: finalRetail,
      wholesalePrice: finalWholesale,
      averageCost: actualCost,
      minStock: Number(p.minStock) || 0,
      reorderLevel: Number(p.reorderLevel) || 0,
      stockQty: Number(p.stockQty) || 0,
      location: p.location || '',
      productType: p.productType || 'Both',
      taxPercent: Number(p.taxPercent) || 0,
      shortCode: p.shortCode || '',
      shortLabel: p.shortLabel || '',
      description: p.description || '',
      useBatchExpiry: p.useBatchExpiry ? 1 : 0,
      loosePackSize: p.loosePackSize ? 1 : 0,
      inActive: p.inActive ? 1 : 0,
      purchasePricingMode: pricingMode,
      purchaseDiscountPercent: discPercent,
      companyDiscountPercent: discPercent,
      effectiveCost: actualCost,
      listPrice: listP,
      createdAt: (idx !== -1 ? jsonData.products[idx].createdAt : now),
      updatedAt: now,
      synced: 0
    };

    if (idx !== -1) {
      jsonData.products[idx] = updatedRecord;
    } else {
      jsonData.products.push(updatedRecord);
    }
    saveJsonData();
    return { success: true, id, code };
  }

  const existing = !isNew ? dbInstance.prepare('SELECT id, retailPrice, wholesalePrice, purchasePrice, listPrice FROM products WHERE id = ?').get(id) : null;
  // Track price_updated_at: only bump when a price-related field actually changed
  let priceUpdatedAt = null;
  if (existing && !isNew) {
    const oldRetail = Number(existing.retailPrice || 0);
    const oldWholesale = Number(existing.wholesalePrice || 0);
    const oldPurchase = Number(existing.purchasePrice || 0);
    const oldList = Number(existing.listPrice || 0);
    const newRetail = Number(finalRetail);
    const newWholesale = Number(finalWholesale);
    const newPurchase = Number(actualCost);
    const newList = Number(listP);
    const priceChanged = (oldRetail !== newRetail) || (oldWholesale !== newWholesale) || (oldPurchase !== newPurchase) || (oldList !== newList);
    priceUpdatedAt = priceChanged ? now : (existing.price_updated_at || null);
  } else {
    priceUpdatedAt = now;
  }
  if (existing) {
    const stmt = dbInstance.prepare(`
      UPDATE products SET
        code = ?, barcode = ?, additionalCode = ?, categoryId = ?, categoryName = ?,
        subCategoryId = ?, subCategoryName = ?, titleEng = ?, titleUrdu = ?, packingType = ?, unitId = ?, unitName = ?,
        packSize = ?, purchasePrice = ?, profitMargin = ?, retailPrice = ?, wholesalePrice = ?, averageCost = ?,
        minStock = ?, reorderLevel = ?, stockQty = ?, location = ?, productType = ?, taxPercent = ?,
        shortCode = ?, shortLabel = ?, description = ?, useBatchExpiry = ?, loosePackSize = ?, inActive = ?,
        purchasePricingMode = ?, purchaseDiscountPercent = ?, companyDiscountPercent = ?, effectiveCost = ?, listPrice = ?, updatedAt = ?, price_updated_at = ?, synced = 0
      WHERE id = ?
    `);
    stmt.run(
      code, p.barcode || '', p.additionalCode || '', p.categoryId || '', p.categoryName || '',
      p.subCategoryId || '', p.subCategoryName || '', p.titleEng || '', p.titleUrdu || '', p.packingType || 'Piece', p.unitId || '', p.unitName || '',
      Number(p.packSize) || 1, actualCost, Number(p.profitMargin) || 0, finalRetail, finalWholesale, actualCost,
      Number(p.minStock) || 0, Number(p.reorderLevel) || 0, Number(p.stockQty) || 0, p.location || '', p.productType || 'Both', Number(p.taxPercent) || 0,
      p.shortCode || '', p.shortLabel || '', p.description || '', p.useBatchExpiry ? 1 : 0, p.loosePackSize ? 1 : 0, p.inActive ? 1 : 0,
      pricingMode, discPercent, discPercent, actualCost, listP, now, priceUpdatedAt,
      existing.id
    );
  } else {
    const stmt = dbInstance.prepare(`
      INSERT INTO products (
        id, code, barcode, additionalCode, categoryId, categoryName,
        subCategoryId, subCategoryName, titleEng, titleUrdu, packingType, unitId, unitName,
        packSize, purchasePrice, profitMargin, retailPrice, wholesalePrice, averageCost,
        minStock, reorderLevel, stockQty, location, productType, taxPercent,
        shortCode, shortLabel, description, useBatchExpiry, loosePackSize, inActive,
        purchasePricingMode, purchaseDiscountPercent, companyDiscountPercent, effectiveCost, listPrice, createdAt, updatedAt, price_updated_at, synced
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `);
    stmt.run(
      id, code, p.barcode || '', p.additionalCode || '', p.categoryId || '', p.categoryName || '',
      p.subCategoryId || '', p.subCategoryName || '', p.titleEng || '', p.titleUrdu || '', p.packingType || 'Piece', p.unitId || '', p.unitName || '',
      Number(p.packSize) || 1, actualCost, Number(p.profitMargin) || 0, finalRetail, finalWholesale, actualCost,
      Number(p.minStock) || 0, Number(p.reorderLevel) || 0, Number(p.stockQty) || 0, p.location || '', p.productType || 'Both', Number(p.taxPercent) || 0,
      p.shortCode || '', p.shortLabel || '', p.description || '', p.useBatchExpiry ? 1 : 0, p.loosePackSize ? 1 : 0, p.inActive ? 1 : 0,
      pricingMode, discPercent, discPercent, actualCost, listP, now, now, priceUpdatedAt, 0
    );
  }
  checkpoint();

  // Add sync outbox entry for Supabase sync (non-blocking)
  try {
    // Only add if cloudSync is available globally
    if (global.cloudSync && global.cloudSync.addToOutbox) {
      global.cloudSync.addToOutbox(id, 'upsert', now);
    }
  } catch (syncErr) {
    // Never block product operations on sync errors
    console.warn('[CloudSync] Failed to add outbox entry:', syncErr.message);
  }

  return { success: true, id, code };
}

function deleteProduct(id) {
  if (isJsonFallback) {
    jsonData.products = jsonData.products.filter(p => p.id !== id && p.code !== id);
    saveJsonData();

    // Add sync outbox entry for Supabase sync (non-blocking)
    try {
      if (global.cloudSync && global.cloudSync.addToOutbox) {
        global.cloudSync.addToOutbox(id, 'delete', new Date().toISOString());
      }
    } catch (syncErr) {
      console.warn('[CloudSync] Failed to add outbox entry:', syncErr.message);
    }

    return { success: true };
  }
  dbInstance.prepare('DELETE FROM products WHERE id = ? OR code = ?').run(id, id);
  checkpoint();

  // Add sync outbox entry for Supabase sync (non-blocking)
  try {
    if (global.cloudSync && global.cloudSync.addToOutbox) {
      global.cloudSync.addToOutbox(id, 'delete', new Date().toISOString());
    }
  } catch (syncErr) {
    console.warn('[CloudSync] Failed to add outbox entry:', syncErr.message);
  }

  return { success: true };
}

function updateProductPrices(idOrCode, prices = {}) {
  const codeOrId = String(idOrCode || '').trim();
  if (!codeOrId) return { success: false, message: 'Invalid product' };
  const now = new Date().toISOString();

  const { purchasePrice, wholesalePrice, retailPrice, listPrice, purchasePricingMode, purchaseDiscountPercent, companyDiscountPercent, effectiveCost } = prices;

  if (isJsonFallback) {
    const prod = jsonData.products.find(p => p.id === codeOrId || String(p.code) === codeOrId);
    if (!prod) return { success: false, message: 'Product not found' };
    const newMode = (purchasePricingMode !== undefined) ? purchasePricingMode : (prod.purchasePricingMode || 'direct');
    const finalCompDisc = (companyDiscountPercent !== undefined && companyDiscountPercent !== null && companyDiscountPercent !== '') ? Number(companyDiscountPercent) : ((purchaseDiscountPercent !== undefined && purchaseDiscountPercent !== null && purchaseDiscountPercent !== '') ? Number(purchaseDiscountPercent) : prod.companyDiscountPercent);
    const rawLP = Number(listPrice !== undefined ? listPrice : (retailPrice !== undefined ? retailPrice : (prod.listPrice || prod.retailPrice || 0)));

    let newRP = (retailPrice !== undefined && Number(retailPrice) >= 0) ? Number(retailPrice) : Number(prod.retailPrice || 0);
    let newWP = (wholesalePrice !== undefined && Number(wholesalePrice) >= 0) ? Number(wholesalePrice) : Number(prod.wholesalePrice || 0);
    let newPP = (purchasePrice !== undefined && Number(purchasePrice) >= 0) ? Number(purchasePrice) : Number(prod.purchasePrice || 0);
    let finalEff = (effectiveCost !== undefined && Number(effectiveCost) > 0) ? Number(effectiveCost) : 0;

    if (newMode === 'list_discount') {
      newRP = rawLP;
      if (newWP <= 0) newWP = rawLP;
      if (finalCompDisc !== null && rawLP > 0) {
        newPP = Math.round(rawLP * (1 - (finalCompDisc / 100)) * 100) / 100;
        finalEff = newPP;
      }
    } else {
      if (finalEff <= 0) finalEff = newPP;
    }

    prod.purchasePrice = newPP;
    prod.wholesalePrice = newWP;
    prod.retailPrice = newRP;
    prod.listPrice = rawLP;
    prod.purchasePricingMode = newMode;
    prod.purchaseDiscountPercent = finalCompDisc;
    prod.companyDiscountPercent = finalCompDisc;
    prod.effectiveCost = finalEff;
    prod.profitMargin = newPP > 0 ? Number((((newRP - newPP) / newPP) * 100).toFixed(1)) : 0;
    const oldProdRetail = Number(prod.retailPrice || 0);
    const oldProdWholesale = Number(prod.wholesalePrice || 0);
    const oldProdPurchase = Number(prod.purchasePrice || 0);
    const oldProdList = Number(prod.listPrice || 0);
    const prodPriceChanged = (oldProdRetail !== newRP) || (oldProdWholesale !== newWP) || (oldProdPurchase !== newPP) || (oldProdList !== rawLP);
    prod.price_updated_at = prodPriceChanged ? now : (prod.price_updated_at || null);

    prod.updatedAt = now;
    prod.synced = 0;
    saveJsonData();
    return { success: true, data: prod };
  }

  const prod = dbInstance.prepare('SELECT * FROM products WHERE id = ? OR code = ?').get(codeOrId, codeOrId);
  if (!prod) return { success: false, message: 'Product not found' };

  const newMode = (purchasePricingMode !== undefined) ? purchasePricingMode : (prod.purchasePricingMode || 'direct');
  const finalCompDisc = (companyDiscountPercent !== undefined && companyDiscountPercent !== null && companyDiscountPercent !== '') ? Number(companyDiscountPercent) : ((purchaseDiscountPercent !== undefined && purchaseDiscountPercent !== null && purchaseDiscountPercent !== '') ? Number(purchaseDiscountPercent) : (prod.companyDiscountPercent !== undefined ? prod.companyDiscountPercent : null));
  const rawLP = Number(listPrice !== undefined ? listPrice : (retailPrice !== undefined ? retailPrice : (prod.listPrice || prod.retailPrice || 0)));

  let newRP = (retailPrice !== undefined && Number(retailPrice) >= 0) ? Number(retailPrice) : Number(prod.retailPrice || 0);
  let newWP = (wholesalePrice !== undefined && Number(wholesalePrice) >= 0) ? Number(wholesalePrice) : Number(prod.wholesalePrice || 0);
  let newPP = (purchasePrice !== undefined && Number(purchasePrice) >= 0) ? Number(purchasePrice) : Number(prod.purchasePrice || 0);
  let finalEff = (effectiveCost !== undefined && Number(effectiveCost) > 0) ? Number(effectiveCost) : 0;

  if (newMode === 'list_discount') {
    newRP = rawLP;
    if (newWP <= 0) newWP = rawLP;
    if (finalCompDisc !== null && rawLP > 0) {
      newPP = Math.round(rawLP * (1 - (finalCompDisc / 100)) * 100) / 100;
      finalEff = newPP;
    }
  } else {
    if (finalEff <= 0) finalEff = newPP;
  }

  const margin = newPP > 0 ? Number((((newRP - newPP) / newPP) * 100).toFixed(1)) : 0;
  // Track price_updated_at: only bump when a price-related field actually changed
  const oldRetail = Number(prod.retailPrice || 0);
  const oldWholesale = Number(prod.wholesalePrice || 0);
  const oldPurchase = Number(prod.purchasePrice || 0);
  const oldList = Number(prod.listPrice || 0);
  const priceChangedSQL = (oldRetail !== newRP) || (oldWholesale !== newWP) || (oldPurchase !== newPP) || (oldList !== rawLP);
  const priceUpdatedAtSQL = priceChangedSQL ? now : (prod.price_updated_at || null);


  dbInstance.prepare(`
    UPDATE products SET
      purchasePrice = ?,
      wholesalePrice = ?,
      retailPrice = ?,
      profitMargin = ?,
      purchasePricingMode = ?,
      purchaseDiscountPercent = ?,
      companyDiscountPercent = ?,
      effectiveCost = ?,
      listPrice = ?,
      updatedAt = ?,
      price_updated_at = ?,
      synced = 0
    WHERE id = ? OR code = ?
  `).run(newPP, newWP, newRP, margin, newMode, finalCompDisc, finalCompDisc, finalEff, rawLP, now, priceUpdatedAtSQL, prod.id, prod.code);
  checkpoint();

  // Add sync outbox entry for Supabase sync (non-blocking)
  try {
    if (global.cloudSync && global.cloudSync.addToOutbox) {
      global.cloudSync.addToOutbox(prod.id, 'upsert', now);
    }
  } catch (syncErr) {
    // Never block product operations on sync errors
    console.warn('[CloudSync] Failed to add outbox entry:', syncErr.message);
  }

  return { success: true, id: prod.id, code: prod.code, purchasePrice: newPP, wholesalePrice: newWP, retailPrice: newRP, profitMargin: margin, purchasePricingMode: newMode, purchaseDiscountPercent: finalCompDisc, companyDiscountPercent: finalCompDisc, effectiveCost: finalEff, listPrice: rawLP };
}

// Get products whose prices were updated on/after the given ISO timestamp string.
// Used by LAN Sync Server /api/price-updates for employee mobile apps.
function getProductsWithPriceUpdates(since = '') {
  if (isJsonFallback) {
    const cutoff = since ? new Date(since).getTime() : 0;
    return jsonData.products.filter(p => {
      const pu = p.price_updated_at || p.updatedAt || p.createdAt;
      return cutoff === 0 || new Date(pu).getTime() >= cutoff;
    }).sort((a, b) => {
      const ta = new Date(a.price_updated_at || a.updatedAt || a.createdAt).getTime();
      const tb = new Date(b.price_updated_at || b.updatedAt || b.createdAt).getTime();
      return tb - ta;
    });
  }
  if (!dbInstance) throw new Error('DB not initialized');
  if (since) {
    return dbInstance.prepare(
      'SELECT * FROM products WHERE price_updated_at >= ? OR updatedAt >= ? ORDER BY COALESCE(price_updated_at, updatedAt) DESC'
    ).all(since, since);
  }
  return dbInstance.prepare(
    'SELECT * FROM products ORDER BY COALESCE(price_updated_at, updatedAt) DESC'
  ).all();
}

// ============================================
// PURCHASES CRUD & STOCK INWARD
// ============================================
function getAllPurchases() {
  if (isJsonFallback) {
    return [...jsonData.purchases].sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || ''));
  }
  if (!dbInstance) throw new Error('DB not initialized');
  return dbInstance.prepare('SELECT * FROM purchases ORDER BY entryDate DESC, createdAt DESC').all();
}

function getPurchaseById(id) {
  if (isJsonFallback) {
    const p = jsonData.purchases.find(pr => pr.id === id || pr.voucherNo === id);
    if (!p) return null;
    const items = jsonData.purchase_items.filter(it => it.purchaseId === p.id);
    return { ...p, items };
  }
  const p = dbInstance.prepare('SELECT * FROM purchases WHERE id = ? OR voucherNo = ?').get(id, id);
  if (!p) return null;
  const items = dbInstance.prepare('SELECT * FROM purchase_items WHERE purchaseId = ? ORDER BY srNo ASC').all(p.id);
  return { ...p, items };
}

function getNextPurchaseVoucherNo() {
  const purchases = getAllPurchases();
  if (!purchases || purchases.length === 0) return '101';
  const numericNos = purchases
    .map(p => {
      const match = String(p.voucherNo || '').match(/\d+/);
      return match ? parseInt(match[0], 10) : NaN;
    })
    .filter(n => !isNaN(n));
  if (numericNos.length === 0) return '101';
  const max = Math.max(...numericNos);
  return String(max + 1);
}


function isRegisteredPartySql(partyId) {
  if (!partyId || partyId === 'walk-in') return false;
  if (!dbInstance) return false;
  try {
    return Boolean(dbInstance.prepare('SELECT 1 FROM parties WHERE id = ?').get(partyId));
  } catch (_) {
    return false;
  }
}

function isRegisteredPartyJson(partyId) {
  if (!partyId || partyId === 'walk-in') return false;
  if (!jsonData || !Array.isArray(jsonData.parties)) return true;
  return jsonData.parties.some(p => p.id === partyId);
}

function savePurchase(purchaseData, items = []) {
  const id = purchaseData.id || `pur-${Date.now()}`;
  const voucherNo = String(purchaseData.voucherNo || '').trim() || getNextPurchaseVoucherNo();
  const paymentType = String(purchaseData.paymentType || 'Credit').toLowerCase() === 'cash' ? 'Cash' : 'Credit';
  const now = new Date().toISOString();
  const itemsJson = JSON.stringify(items);

  if (isJsonFallback) {
    const pIdx = jsonData.purchases.findIndex(p => p.id === id || p.voucherNo === voucherNo);
    const purchaseRecord = {
      id,
      voucherNo,
      manualNo: purchaseData.manualNo || '',
      entryDate: purchaseData.entryDate || new Date().toISOString().split('T')[0],
      partyId: purchaseData.partyId || '',
      partyTitle: purchaseData.partyTitle || '',
      description: purchaseData.description || '',
      storeTitle: purchaseData.storeTitle || 'Store',
      receivable: Number(purchaseData.receivable) || 0,
      contactPerson: purchaseData.contactPerson || '',
      dueDate: purchaseData.dueDate || '',
      paymentType,
      totalAmount: Number(purchaseData.totalAmount) || 0,
      discount: Number(purchaseData.discount) || 0,
      freightDisc: Number(purchaseData.freightDisc) || 0,
      freightExpn: Number(purchaseData.freightExpn) || 0,
      salesTax: Number(purchaseData.salesTax) || 0,
      extraCharges: Number(purchaseData.extraCharges) || 0,
      grandTotal: Number(purchaseData.grandTotal) || 0,
      itemsJson,
      createdAt: pIdx !== -1 ? jsonData.purchases[pIdx].createdAt : now
    };

    let oldGrandTotal = 0;
    let oldPartyId = '';
    let oldPaymentType = 'Credit';
    if (pIdx !== -1) {
      const oldPur = jsonData.purchases[pIdx];
      oldGrandTotal = Number(oldPur.grandTotal) || 0;
      oldPartyId = oldPur.partyId || '';
      oldPaymentType = String(oldPur.paymentType || 'Credit').toLowerCase() === 'cash' ? 'Cash' : 'Credit';
      const oldItems = jsonData.purchase_items.filter(pi => pi.purchaseId === oldPur.id);
      for (const oldIt of oldItems) {
        const prod = jsonData.products.find(p => p.code === oldIt.productCode || p.id === oldIt.productId);
        let packSize = Number(oldIt.packSize) || 0;
        if (packSize <= 0 && prod && Number(prod.packSize) > 0) packSize = Number(prod.packSize);
        if (packSize <= 0) packSize = 1;
        const oldIncoming = (Number(oldIt.packQty || 0) * packSize) + Number(oldIt.unitQty || 0) + Number(oldIt.bonus || 0);
        if (prod && oldIncoming > 0) {
          prod.stockQty = (Number(prod.stockQty) || 0) - oldIncoming;
        }
      }
      jsonData.purchases[pIdx] = purchaseRecord;
    } else {
      jsonData.purchases.push(purchaseRecord);
    }

    jsonData.purchase_items = jsonData.purchase_items.filter(pi => pi.purchaseId !== id);
    let sr = 1;
    for (const item of items) {
      const code = String(item.productCode || item.code || '').trim();
      const tp = Number(item.tradePrice || item.tp || 0);
      let packSize = Number(item.packSize) || 0;
      const pRec = jsonData.products.find(p => (code && p.code === code) || p.id === item.productId);
      if (packSize <= 0 && pRec && pRec.packSize > 0) packSize = Number(pRec.packSize);
      if (packSize <= 0) packSize = 1;
      const incomingQty = (Number(item.packQty || item.pQty || 0) * packSize) + Number(item.unitQty || item.uQty || 0) + Number(item.bonus || 0);

      const itemDiscVal = Number(item.companyDiscountPercent !== undefined && item.companyDiscountPercent !== null ? item.companyDiscountPercent : (item.discountValue !== undefined ? item.discountValue : (Number(item.discountPercent) || 0))) || 0;
      const isListModeProduct = (item.pricingMode === 'list_discount') || (pRec && pRec.purchasePricingMode === 'list_discount');
      const itemPricingMode = (isListModeProduct || itemDiscVal > 0) ? 'list_discount' : 'direct';
      const itemListPrice = Number(item.listPrice) || (itemPricingMode === 'list_discount' ? Number(item.retailPrice || item.tradePrice || item.purchasePrice || 0) : tp);
      const itemDiscType = item.discountType === 'flat' ? 'flat' : 'percent';
      let itemNetCost = Number(item.effectiveCost !== undefined && item.effectiveCost !== null && Number(item.effectiveCost) > 0 ? item.effectiveCost : (item.netCost !== undefined ? item.netCost : 0));
      if (itemNetCost <= 0 || (itemPricingMode === 'list_discount' && itemNetCost === itemListPrice && itemDiscVal > 0)) {
        if (itemPricingMode === 'list_discount' && itemListPrice > 0 && itemDiscVal > 0) {
          itemNetCost = Math.round((itemListPrice * (1 - (itemDiscVal / 100))) * 100) / 100;
        } else {
          itemNetCost = tp;
        }
      }

      jsonData.purchase_items.push({
        id: `pi-${Date.now()}-${sr}`,
        purchaseId: id,
        srNo: sr,
        productId: item.productId || '',
        productCode: code,
        productTitle: item.productTitle || '',
        packQty: Number(item.packQty || item.pQty || 0),
        unitQty: Number(item.unitQty || item.uQty || 0),
        bonus: Number(item.bonus || 0),
        tradePrice: tp,
        profitMargin: Number(item.profitMargin || item.proPercent || 0),
        retailPrice: Number(item.retailPrice || item.rp || 0),
        wholesalePrice: Number(item.wholesalePrice || item.wp || 0),
        tradeOffer: Number(item.tradeOffer || item.to || 0),
        discountPercent: Number(item.discountPercent || item.discPercent || 0),
        netAmount: Number(item.netAmount || 0),
        pricingMode: itemPricingMode,
        listPrice: itemListPrice,
        discountType: itemDiscType,
        discountValue: itemDiscVal,
        netCost: itemNetCost
      });

      if (incomingQty > 0 && code) {
        const prod = jsonData.products.find(p => p.code === code || p.id === item.productId);
        if (prod) {
          const prevStock = Number(prod.stockQty) || 0;
          prod.stockQty = prevStock + incomingQty;
          const effectiveUnitCost = itemNetCost > 0 ? itemNetCost : tp;
          if (effectiveUnitCost > 0) {
            const prevCost = Number(prod.averageCost || prod.purchasePrice) || effectiveUnitCost;
            prod.averageCost = prevStock > 0 ? Number((((prevStock * prevCost) + (incomingQty * effectiveUnitCost)) / (prevStock + incomingQty)).toFixed(2)) : effectiveUnitCost;
          }
          if (item.syncCatalogPrices !== false) {
            if (itemPricingMode === 'list_discount') {
              prod.retailPrice = itemListPrice;
              prod.wholesalePrice = itemListPrice;
              prod.purchasePrice = itemNetCost;
              prod.effectiveCost = itemNetCost;
              prod.listPrice = itemListPrice;
              const discBench = itemDiscVal;
              prod.purchaseDiscountPercent = discBench;
              prod.companyDiscountPercent = discBench;
              prod.purchasePricingMode = 'list_discount';
              prod.profitMargin = itemNetCost > 0 ? Number((((itemListPrice - itemNetCost) / itemNetCost) * 100).toFixed(1)) : 0;
            } else {
              if (tp > 0) prod.purchasePrice = tp;
              const wpJson = Number(item.wholesalePrice || item.wp || 0);
              const rpJson = Number(item.retailPrice || item.rp || 0);
              if (wpJson > 0) prod.wholesalePrice = wpJson;
              if (rpJson > 0) prod.retailPrice = rpJson;
              prod.purchasePricingMode = 'direct';
              prod.purchaseDiscountPercent = null;
              if (Number(prod.purchasePrice) > 0 && Number(prod.retailPrice) > 0) {
                prod.profitMargin = Number((((prod.retailPrice - prod.purchasePrice) / prod.purchasePrice) * 100).toFixed(1));
              }
            }
          }
        }
      }
      sr++;
    }

    saveJsonData();
    const isRegParty = isRegisteredPartyJson(purchaseData.partyId);
    const oldCreditAmt = (oldPaymentType === 'Cash') ? 0 : oldGrandTotal;
    const newCreditAmt = (paymentType === 'Cash') ? 0 : (Number(purchaseData.grandTotal) || 0);
    if (pIdx !== -1) {
      if (oldPartyId === purchaseData.partyId) {
        const delta = newCreditAmt - oldCreditAmt;
        if (delta !== 0 && isRegParty) {
          generalInfoDb.updatePartyBalance(purchaseData.partyId, delta);
        }
      } else {
        if (isRegisteredPartyJson(oldPartyId) && oldCreditAmt > 0) {
          generalInfoDb.updatePartyBalance(oldPartyId, -oldCreditAmt);
        }
        if (isRegParty && newCreditAmt > 0) {
          generalInfoDb.updatePartyBalance(purchaseData.partyId, newCreditAmt);
        }
      }
    } else if (isRegParty && newCreditAmt > 0) {
      generalInfoDb.updatePartyBalance(purchaseData.partyId, newCreditAmt);
    }
    queueAdminSync('ledger', id, 'upsert', now);
    return { success: true, id, voucherNo };
  }

  dbInstance.exec('BEGIN TRANSACTION;');
  try {
    let oldGrandTotal = 0;
    let oldPartyId = '';
    let oldPaymentType = 'Credit';
    const existing = dbInstance.prepare('SELECT id, grandTotal, partyId, paymentType FROM purchases WHERE id = ? OR voucherNo = ?').get(id, voucherNo);
    if (existing) {
      oldGrandTotal = Number(existing.grandTotal) || 0;
      oldPartyId = existing.partyId || '';
      oldPaymentType = String(existing.paymentType || 'Credit').toLowerCase() === 'cash' ? 'Cash' : 'Credit';
      const oldItems = dbInstance.prepare('SELECT productCode, productId, packQty, unitQty, bonus, packSize FROM purchase_items WHERE purchaseId = ?').all(existing.id);
      for (const oldIt of oldItems) {
        let packSize = Number(oldIt.packSize) || 0;
        if (packSize <= 0) {
          const pRec = dbInstance.prepare('SELECT packSize FROM products WHERE code = ? OR id = ?').get(oldIt.productCode || '', oldIt.productId || '');
          if (pRec && Number(pRec.packSize) > 0) packSize = Number(pRec.packSize);
        }
        if (packSize <= 0) packSize = 1;
        const oldIncoming = (Number(oldIt.packQty || 0) * packSize) + Number(oldIt.unitQty || 0) + Number(oldIt.bonus || 0);
        if (oldIncoming > 0) {
          dbInstance.prepare('UPDATE products SET stockQty = stockQty - ? WHERE code = ? OR id = ?').run(oldIncoming, oldIt.productCode || '', oldIt.productId || '');
        }
      }

      const stmt = dbInstance.prepare(`
        UPDATE purchases SET
          voucherNo = ?, manualNo = ?, entryDate = ?, partyId = ?, partyTitle = ?,
          description = ?, storeTitle = ?, receivable = ?, contactPerson = ?, dueDate = ?, paymentType = ?,
          totalAmount = ?, discount = ?, freightDisc = ?, freightExpn = ?, salesTax = ?,
          extraCharges = ?, grandTotal = ?, itemsJson = ?
        WHERE id = ?
      `);
      stmt.run(
        voucherNo, purchaseData.manualNo || '', purchaseData.entryDate || '', purchaseData.partyId || '', purchaseData.partyTitle || '',
        purchaseData.description || '', purchaseData.storeTitle || 'Store', Number(purchaseData.receivable) || 0, purchaseData.contactPerson || '', purchaseData.dueDate || '', paymentType,
        Number(purchaseData.totalAmount) || 0, Number(purchaseData.discount) || 0, Number(purchaseData.freightDisc) || 0, Number(purchaseData.freightExpn) || 0, Number(purchaseData.salesTax) || 0,
        Number(purchaseData.extraCharges) || 0, Number(purchaseData.grandTotal) || 0, itemsJson,
        existing.id
      );
      dbInstance.prepare('DELETE FROM purchase_items WHERE purchaseId = ?').run(existing.id);
    } else {
      const stmt = dbInstance.prepare(`
        INSERT INTO purchases (
          id, voucherNo, manualNo, entryDate, partyId, partyTitle,
          description, storeTitle, receivable, contactPerson, dueDate, paymentType,
          totalAmount, discount, freightDisc, freightExpn, salesTax,
          extraCharges, grandTotal, itemsJson, createdAt
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?
        )
      `);
      stmt.run(
        id, voucherNo, purchaseData.manualNo || '', purchaseData.entryDate || '', purchaseData.partyId || '', purchaseData.partyTitle || '',
        purchaseData.description || '', purchaseData.storeTitle || 'Store', Number(purchaseData.receivable) || 0, purchaseData.contactPerson || '', purchaseData.dueDate || '', paymentType,
        Number(purchaseData.totalAmount) || 0, Number(purchaseData.discount) || 0, Number(purchaseData.freightDisc) || 0, Number(purchaseData.freightExpn) || 0, Number(purchaseData.salesTax) || 0,
        Number(purchaseData.extraCharges) || 0, Number(purchaseData.grandTotal) || 0, itemsJson, now
      );
    }

    const insertItem = dbInstance.prepare(`
      INSERT INTO purchase_items (
        id, purchaseId, srNo, productId, productCode, productTitle,
        packQty, unitQty, bonus, tradePrice, profitMargin,
        retailPrice, wholesalePrice, tradeOffer, discountPercent, netAmount,
        pricingMode, listPrice, discountType, discountValue, netCost,
        packSize, companyDiscountPercent, effectiveCost
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const updateProductStockDirect = dbInstance.prepare(`
      UPDATE products SET
        stockQty = stockQty + ?,
        purchasePrice = CASE WHEN ? > 0 THEN ? ELSE purchasePrice END,
        wholesalePrice = CASE WHEN ? > 0 THEN ? ELSE wholesalePrice END,
        retailPrice = CASE WHEN ? > 0 THEN ? ELSE retailPrice END,
        profitMargin = CASE WHEN ? > 0 AND ? > 0 THEN ROUND(((CAST(? AS REAL) - CAST(? AS REAL)) / CAST(? AS REAL)) * 100, 1) ELSE profitMargin END,
        purchasePricingMode = 'direct',
        purchaseDiscountPercent = NULL,
        companyDiscountPercent = NULL,
        effectiveCost = CASE WHEN ? > 0 THEN ? ELSE effectiveCost END
      WHERE code = ? OR id = ?
    `);

    const updateProductStockListDisc = dbInstance.prepare(`
      UPDATE products SET
        stockQty = stockQty + ?,
        purchasePrice = ?,
        wholesalePrice = ?,
        retailPrice = ?,
        profitMargin = ?,
        purchasePricingMode = 'list_discount',
        purchaseDiscountPercent = ?,
        companyDiscountPercent = ?,
        effectiveCost = ?,
        listPrice = ?
      WHERE code = ? OR id = ?
    `);

    const updateProductStockOnly = dbInstance.prepare(`
      UPDATE products SET
        stockQty = stockQty + ?
      WHERE code = ? OR id = ?
    `);

    let sr = 1;
    for (const item of items) {
      const itemId = `pi-${Date.now()}-${sr}`;
      const code = String(item.productCode || item.code || '').trim();
      const tp = Number(item.tradePrice || item.tp || 0);
      const wp = Number(item.wholesalePrice || item.wp || 0);
      const rp = Number(item.retailPrice || item.rp || 0);
      let packSize = Number(item.packSize) || 0;
      let pRec = null;
      if (code || item.productId) {
        try {
          pRec = dbInstance.prepare('SELECT packSize, purchasePricingMode FROM products WHERE code = ? OR id = ?').get(code || '', item.productId || '');
        } catch (_) {}
      }
      if (packSize <= 0 && pRec && pRec.packSize > 0) packSize = Number(pRec.packSize);
      if (packSize <= 0) packSize = 1;
      const incomingQty = (Number(item.packQty || item.pQty || 0) * packSize) + Number(item.unitQty || item.uQty || 0) + Number(item.bonus || 0);

      const itemDiscVal = Number(item.companyDiscountPercent !== undefined && item.companyDiscountPercent !== null ? item.companyDiscountPercent : (item.discountValue !== undefined ? item.discountValue : (Number(item.discountPercent) || 0))) || 0;
      const isListModeProduct = (item.pricingMode === 'list_discount') || (pRec && pRec.purchasePricingMode === 'list_discount');
      const itemPricingMode = (isListModeProduct || itemDiscVal > 0) ? 'list_discount' : 'direct';
      const itemListPrice = Number(item.listPrice) || (itemPricingMode === 'list_discount' ? Number(item.retailPrice || item.tradePrice || item.purchasePrice || 0) : tp);
      const itemDiscType = item.discountType === 'flat' ? 'flat' : 'percent';
      let itemEffectiveCost = Number(item.effectiveCost !== undefined && item.effectiveCost !== null && Number(item.effectiveCost) > 0 ? item.effectiveCost : (item.netCost !== undefined ? item.netCost : 0));
      if (itemEffectiveCost <= 0 || (itemPricingMode === 'list_discount' && itemEffectiveCost === itemListPrice && itemDiscVal > 0)) {
        if (itemPricingMode === 'list_discount' && itemListPrice > 0 && itemDiscVal > 0) {
          itemEffectiveCost = Math.round((itemListPrice * (1 - (itemDiscVal / 100))) * 100) / 100;
        } else {
          itemEffectiveCost = tp;
        }
      }
      const lineNetAmount = Number(item.netAmount !== undefined ? item.netAmount : (itemEffectiveCost * incomingQty));

      insertItem.run(
        itemId, id, sr, item.productId || '', code, item.productTitle || '',
        Number(item.packQty || item.pQty || 0), Number(item.unitQty || item.uQty || 0), Number(item.bonus || 0),
        tp, Number(item.profitMargin || item.proPercent || 0),
        rp, wp,
        Number(item.tradeOffer || item.to || 0), Number(item.discountPercent || item.discPercent || 0),
        lineNetAmount,
        itemPricingMode, itemListPrice, itemDiscType, itemDiscVal, itemEffectiveCost,
        packSize, itemDiscVal, itemEffectiveCost
      );

      if (incomingQty > 0 && code) {
        if (item.syncCatalogPrices === false) {
          updateProductStockOnly.run(incomingQty, code, item.productId || '');
        } else if (itemPricingMode === 'list_discount') {
          const listMargin = itemEffectiveCost > 0 ? Number((((itemListPrice - itemEffectiveCost) / itemEffectiveCost) * 100).toFixed(1)) : 0;
          updateProductStockListDisc.run(
            incomingQty,
            itemEffectiveCost, // Actual / Cost price = 240!
            itemListPrice,     // wholesalePrice = 1200
            itemListPrice,     // retailPrice = 1200
            listMargin,
            itemDiscVal,
            itemDiscVal,
            itemEffectiveCost, // effectiveCost = 240
            itemListPrice,     // listPrice = 1200
            code, item.productId || ''
          );
        } else {
          updateProductStockDirect.run(
            incomingQty,
            tp, tp,
            wp, wp,
            rp, rp,
            tp, rp, rp, tp, tp,
            tp, tp,
            code, item.productId || ''
          );
        }

        const effectiveUnitCost = itemEffectiveCost > 0 ? itemEffectiveCost : tp;
        if (effectiveUnitCost > 0) {
          const pRec = dbInstance.prepare('SELECT stockQty, averageCost, purchasePrice FROM products WHERE code = ? OR id = ?').get(code, item.productId || '');
          if (pRec) {
            const prevStock = Math.max(0, (Number(pRec.stockQty) || 0) - incomingQty);
            const prevCost = Number(pRec.averageCost || pRec.purchasePrice) || effectiveUnitCost;
            const wac = prevStock > 0 ? (((prevStock * prevCost) + (incomingQty * effectiveUnitCost)) / (prevStock + incomingQty)) : effectiveUnitCost;
            dbInstance.prepare('UPDATE products SET averageCost = ? WHERE code = ? OR id = ?').run(Number(wac.toFixed(2)), code, item.productId || '');
          }
        }
      }
      sr++;
    }

    const isRegPartySql = isRegisteredPartySql(purchaseData.partyId);
    const oldCreditAmtSql = (oldPaymentType === 'Cash') ? 0 : oldGrandTotal;
    const newCreditAmtSql = (paymentType === 'Cash') ? 0 : (Number(purchaseData.grandTotal) || 0);
    if (existing) {
      if (oldPartyId === purchaseData.partyId) {
        const delta = newCreditAmtSql - oldCreditAmtSql;
        if (delta !== 0 && isRegPartySql) {
          generalInfoDb.updatePartyBalance(purchaseData.partyId, delta);
        }
      } else {
        if (isRegisteredPartySql(oldPartyId) && oldCreditAmtSql > 0) {
          generalInfoDb.updatePartyBalance(oldPartyId, -oldCreditAmtSql);
        }
        if (isRegPartySql && newCreditAmtSql > 0) {
          generalInfoDb.updatePartyBalance(purchaseData.partyId, newCreditAmtSql);
        }
      }
    } else if (isRegPartySql && newCreditAmtSql > 0) {
      generalInfoDb.updatePartyBalance(purchaseData.partyId, newCreditAmtSql);
    }

    dbInstance.exec('COMMIT;');
    checkpoint();
    queueAdminSync('ledger', id, 'upsert', now);
    return { success: true, id, voucherNo };
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  }
}

function deletePurchase(id) {
  if (isJsonFallback) {
    const p = jsonData.purchases.find(pr => pr.id === id || pr.voucherNo === id);
    if (p) {
      const isRegParty = isRegisteredPartyJson(p.partyId);
      const wasCash = String(p.paymentType || 'Credit').toLowerCase() === 'cash';
      if (isRegParty && !wasCash && Number(p.grandTotal) > 0) {
        generalInfoDb.updatePartyBalance(p.partyId, -Number(p.grandTotal));
      }
      const items = jsonData.purchase_items.filter(pi => pi.purchaseId === p.id);
      for (const it of items) {
        let packSize = 1;
        const prod = jsonData.products.find(pr => pr.code === it.productCode || pr.id === it.productId);
        if (prod && Number(prod.packSize) > 0) packSize = Number(prod.packSize);
        const incoming = (Number(it.packQty || 0) * packSize) + Number(it.unitQty || 0) + Number(it.bonus || 0);
        if (prod && incoming > 0) {
          prod.stockQty = Math.max(0, (Number(prod.stockQty) || 0) - incoming);
        }
      }
      jsonData.purchases = jsonData.purchases.filter(pr => pr.id !== p.id);
      jsonData.purchase_items = jsonData.purchase_items.filter(pi => pi.purchaseId !== p.id);
      saveJsonData();
      queueAdminSync('ledger', p.id, 'delete');
    }
    return { success: true };
  }
  dbInstance.exec('BEGIN TRANSACTION;');
  let deletedPurchaseId = null;
  try {
    const p = dbInstance.prepare('SELECT id, partyId, grandTotal, paymentType FROM purchases WHERE id = ? OR voucherNo = ?').get(id, id);
    if (p) {
      deletedPurchaseId = p.id;
      const isRegPartySql = isRegisteredPartySql(p.partyId);
      const wasCashSql = String(p.paymentType || 'Credit').toLowerCase() === 'cash';
      if (isRegPartySql && !wasCashSql && Number(p.grandTotal) > 0) {
        generalInfoDb.updatePartyBalance(p.partyId, -Number(p.grandTotal));
      }
      const items = dbInstance.prepare('SELECT productCode, productId, packQty, unitQty, bonus, packSize FROM purchase_items WHERE purchaseId = ?').all(p.id);
      for (const it of items) {
        let packSize = Number(it.packSize) || 0;
        if (packSize <= 0) {
          const pRec = dbInstance.prepare('SELECT packSize FROM products WHERE code = ? OR id = ?').get(it.productCode || '', it.productId || '');
          if (pRec && pRec.packSize > 0) packSize = Number(pRec.packSize);
        }
        if (packSize <= 0) packSize = 1;
        const incoming = (Number(it.packQty || 0) * packSize) + Number(it.unitQty || 0) + Number(it.bonus || 0);
        if (incoming > 0) {
          dbInstance.prepare('UPDATE products SET stockQty = MAX(0, stockQty - ?) WHERE code = ? OR id = ?').run(incoming, it.productCode || '', it.productId || '');
        }

        const remainingPi = dbInstance.prepare('SELECT effectiveCost, netCost, tradePrice, packQty, unitQty, bonus, packSize FROM purchase_items WHERE (productCode = ? OR productId = ?) AND purchaseId != ?').all(it.productCode || '', it.productId || '', p.id);
        if (remainingPi.length > 0) {
          let totU = 0;
          let totC = 0;
          for (const pi of remainingPi) {
            const ps = Number(pi.packSize) || 1;
            const q = (Number(pi.packQty || 0) * ps) + Number(pi.unitQty || 0) + Number(pi.bonus || 0);
            const c = Number(pi.effectiveCost !== null && pi.effectiveCost !== undefined ? pi.effectiveCost : (pi.netCost || pi.tradePrice || 0));
            totU += q;
            totC += (q * c);
          }
          const newAvg = totU > 0 ? (totC / totU) : 0;
          const lastPi = remainingPi[remainingPi.length - 1];
          const lastCost = Number(lastPi.effectiveCost !== null && lastPi.effectiveCost !== undefined ? lastPi.effectiveCost : (lastPi.netCost || lastPi.tradePrice || 0));
          dbInstance.prepare('UPDATE products SET averageCost = ?, effectiveCost = ? WHERE code = ? OR id = ?').run(Number(newAvg.toFixed(2)), lastCost, it.productCode || '', it.productId || '');
        } else {
          dbInstance.prepare('UPDATE products SET averageCost = purchasePrice, effectiveCost = purchasePrice WHERE code = ? OR id = ?').run(it.productCode || '', it.productId || '');
        }
      }
      dbInstance.prepare('DELETE FROM purchase_items WHERE purchaseId = ?').run(p.id);
      dbInstance.prepare('DELETE FROM purchases WHERE id = ?').run(p.id);
    }
    dbInstance.exec('COMMIT;');
    checkpoint();
    if (deletedPurchaseId) queueAdminSync('ledger', deletedPurchaseId, 'delete');
    return { success: true };
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  }
}

// ============================================
// SALES CRUD & STOCK OUTWARD (WITH RATES VISIBILITY)
// ============================================
function getAllSales() {
  if (isJsonFallback) {
    return [...jsonData.sales].sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || ''));
  }
  if (!dbInstance) throw new Error('DB not initialized');
  return dbInstance.prepare('SELECT * FROM sales ORDER BY entryDate DESC, createdAt DESC').all();
}

function getSaleById(id) {
  if (isJsonFallback) {
    const s = jsonData.sales.find(sr => sr.id === id || sr.voucherNo === id);
    if (!s) return null;
    const items = jsonData.sale_items.filter(it => it.saleId === s.id);
    return { ...s, items };
  }
  const s = dbInstance.prepare('SELECT * FROM sales WHERE id = ? OR voucherNo = ?').get(id, id);
  if (!s) return null;
  const items = dbInstance.prepare('SELECT * FROM sale_items WHERE saleId = ? ORDER BY srNo ASC').all(s.id);
  return { ...s, items };
}

function getNextSaleVoucherNo() {
  const sales = getAllSales();
  if (!sales || sales.length === 0) return 'SV-0001';
  const numericNos = sales
    .map(s => {
      const match = String(s.voucherNo || '').match(/\d+/);
      return match ? parseInt(match[0], 10) : 0;
    })
    .filter(n => !isNaN(n) && n > 0);
  if (numericNos.length === 0) return 'SV-0001';
  const max = Math.max(...numericNos);
  return 'SV-' + String(max + 1).padStart(4, '0');
}

function saveSale(saleData, items = []) {
  const id = saleData.id || `sale-${Date.now()}`;
  const voucherNo = String(saleData.voucherNo || '').trim() || getNextSaleVoucherNo();
  const now = new Date().toISOString();
  const itemsJson = JSON.stringify(items);

  const billStatus = saleData.billStatus === 'Estimated' ? 'Estimated' : 'Paid';
  const isEstimated = (billStatus === 'Estimated');
  const profitMethod = saleData.profitMethod === 'list' ? 'list' : 'direct';

  const saleRecord = {
    id,
    voucherNo,
    manualNo: saleData.manualNo || '',
    entryDate: saleData.entryDate || new Date().toISOString().split('T')[0],
    partyId: saleData.partyId || '',
    partyTitle: saleData.partyTitle || '',
    customerPhone: saleData.customerPhone || '',
    areaName: saleData.areaName || '',
    description: saleData.description || '',
    storeTitle: saleData.storeTitle || 'Main Store',
    paymentType: saleData.paymentType || 'Cash',
    previousBalance: Number(saleData.previousBalance) || 0,
    grossAmount: Number(saleData.grossAmount) || 0,
    discount: Number(saleData.discount) || 0,
    netAmount: Number(saleData.netAmount) || 0,
    paidAmount: Number(saleData.paidAmount) || 0,
    balanceDue: Number(saleData.balanceDue) || 0,
    billStatus,
    profitMethod,
    itemsJson,
    createdAt: now
  };

  if (isJsonFallback) {
    let oldBalanceDue = 0;
    let oldPartyId = '';
    const existing = jsonData.sales.find(s => s.id === id || s.voucherNo === voucherNo);
    if (existing) {
      oldBalanceDue = Number(existing.balanceDue) || 0;
      oldPartyId = existing.partyId || '';
      const wasEstimated = (existing.billStatus === 'Estimated');
      if (!wasEstimated) {
        const oldItems = jsonData.sale_items.filter(it => it.saleId === existing.id);
        for (const oldIt of oldItems) {
          const prod = jsonData.products.find(p => p.id === oldIt.productId || p.code === oldIt.productCode);
          if (prod) {
            prod.stockQty = (Number(prod.stockQty) || 0) + (Number(oldIt.totalQty) || 0);
          }
        }
      }
      jsonData.sales = jsonData.sales.filter(s => s.id !== existing.id);
      jsonData.sale_items = jsonData.sale_items.filter(it => it.saleId !== existing.id);
      saleRecord.createdAt = existing.createdAt;
    }


    jsonData.sales.unshift(saleRecord);

    let sr = 1;
    for (const item of items) {
      const code = String(item.productCode || item.code || '').trim();
      let packSize = Number(item.packSize) || 1;
      const packQty = Number(item.packQty || 0);
      const unitQty = Number(item.unitQty || 0);
      const totalQty = (packQty * packSize) + unitQty;
      const salePrice = Number(item.salePrice || item.retailPrice || 0);
      const purchasePrice = Number(item.purchasePrice || 0);
      const wholesalePrice = Number(item.wholesalePrice || 0);
      const retailPrice = Number(item.retailPrice || 0);
      const discountPercent = Number(item.discountPercent || 0);
      const discountAmount = Number(item.discountAmount || 0);
      const netAmount = Number(item.netAmount || (totalQty * salePrice - discountAmount));

      const costAtSale = Number(item.costAtSale !== undefined ? item.costAtSale : (item.purchasePrice || 0));
      const listPrice = Number(item.listPrice !== undefined ? item.listPrice : (item.retailPrice || item.salePrice || 0));
      const discountType = item.discountType === 'flat' ? 'flat' : 'percent';
      const discountValue = Number(item.discountValue !== undefined ? item.discountValue : (item.discountPercent || 0));
      const purchaseDiscountAtSale = Number(item.purchaseDiscountAtSale || 0);

      jsonData.sale_items.push({
        id: `si-${Date.now()}-${sr}`,
        saleId: id,
        srNo: sr,
        productId: item.productId || '',
        productCode: code,
        productTitle: item.productTitle || '',
        packSize,
        packQty,
        unitQty,
        totalQty,
        purchasePrice: costAtSale,
        wholesalePrice,
        retailPrice,
        salePrice,
        discountPercent,
        discountAmount,
        netAmount,
        costAtSale,
        listPrice,
        discountType,
        discountValue,
        purchaseDiscountAtSale,
        createdAt: now
      });

      if (!isEstimated && totalQty > 0) {
        const prod = jsonData.products.find(p => (code && p.code === code) || (item.productId && p.id === item.productId));
        if (prod) {
          prod.stockQty = (Number(prod.stockQty) || 0) - totalQty;
        }
      }
      sr++;
    }

    saveJsonData();
    const isRegParty = isRegisteredPartyJson(saleRecord.partyId);
    if (isEstimated) {
      // If converting from a previously paid bill with balance due, revert the old balance
      if (existing && existing.billStatus !== 'Estimated' && oldBalanceDue !== 0 && isRegisteredPartyJson(oldPartyId)) {
        generalInfoDb.updatePartyBalance(oldPartyId, -oldBalanceDue);
      }
    } else if (existing) {
      if (existing.billStatus === 'Estimated') {
        if (isRegParty && (Number(saleRecord.balanceDue) || 0) !== 0) {
          generalInfoDb.updatePartyBalance(saleRecord.partyId, Number(saleRecord.balanceDue) || 0);
        }
      } else if (oldPartyId === saleRecord.partyId) {
        const delta = (Number(saleRecord.balanceDue) || 0) - oldBalanceDue;
        if (delta !== 0 && isRegParty) {
          generalInfoDb.updatePartyBalance(saleRecord.partyId, delta);
        }
      } else {
        if (isRegisteredPartyJson(oldPartyId) && oldBalanceDue !== 0) {
          generalInfoDb.updatePartyBalance(oldPartyId, -oldBalanceDue);
        }
        if (isRegParty && (Number(saleRecord.balanceDue) || 0) !== 0) {
          generalInfoDb.updatePartyBalance(saleRecord.partyId, Number(saleRecord.balanceDue) || 0);
        }
      }
    } else if (isRegParty && (Number(saleRecord.balanceDue) || 0) !== 0) {
      generalInfoDb.updatePartyBalance(saleRecord.partyId, Number(saleRecord.balanceDue) || 0);
    }
    queueAdminSync('ledger', id, 'upsert', now);
    return { success: true, id, voucherNo };
  }

  dbInstance.exec('BEGIN TRANSACTION;');
  try {
    let oldBalanceDue = 0;
    let oldPartyId = '';
    const existing = dbInstance.prepare('SELECT id, createdAt, balanceDue, partyId, billStatus FROM sales WHERE id = ? OR voucherNo = ?').get(id, voucherNo);
    if (existing) {
      oldBalanceDue = Number(existing.balanceDue) || 0;
      oldPartyId = existing.partyId || '';
      const wasEstimated = (existing.billStatus === 'Estimated');
      if (!wasEstimated) {
        const oldItems = dbInstance.prepare('SELECT productId, productCode, totalQty FROM sale_items WHERE saleId = ?').all(existing.id);
        for (const oldIt of oldItems) {
          dbInstance.prepare(`
            UPDATE products SET stockQty = stockQty + ? WHERE code = ? OR id = ?
          `).run(Number(oldIt.totalQty) || 0, oldIt.productCode || '', oldIt.productId || '');
        }
      }
      dbInstance.prepare('DELETE FROM sale_items WHERE saleId = ?').run(existing.id);
    }


    const actualSaleId = existing ? existing.id : id;
    if (existing) {
      dbInstance.prepare(`
        UPDATE sales SET
          voucherNo = ?, manualNo = ?, entryDate = ?, partyId = ?, partyTitle = ?,
          customerPhone = ?, areaName = ?, description = ?, storeTitle = ?, paymentType = ?,
          previousBalance = ?, grossAmount = ?, discount = ?, netAmount = ?,
          paidAmount = ?, balanceDue = ?, billStatus = ?, profitMethod = ?, itemsJson = ?
        WHERE id = ?
      `).run(
        voucherNo, saleRecord.manualNo, saleRecord.entryDate, saleRecord.partyId, saleRecord.partyTitle,
        saleRecord.customerPhone, saleRecord.areaName, saleRecord.description, saleRecord.storeTitle, saleRecord.paymentType,
        saleRecord.previousBalance, saleRecord.grossAmount, saleRecord.discount, saleRecord.netAmount,
        saleRecord.paidAmount, saleRecord.balanceDue, billStatus, profitMethod, itemsJson, actualSaleId
      );
    } else {
      dbInstance.prepare(`
        INSERT INTO sales (
          id, voucherNo, manualNo, entryDate, partyId, partyTitle,
          customerPhone, areaName, description, storeTitle, paymentType,
          previousBalance, grossAmount, discount, netAmount,
          paidAmount, balanceDue, billStatus, profitMethod, itemsJson, createdAt
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?
        )
      `).run(
        actualSaleId, voucherNo, saleRecord.manualNo, saleRecord.entryDate, saleRecord.partyId, saleRecord.partyTitle,
        saleRecord.customerPhone, saleRecord.areaName, saleRecord.description, saleRecord.storeTitle, saleRecord.paymentType,
        saleRecord.previousBalance, saleRecord.grossAmount, saleRecord.discount, saleRecord.netAmount,
        saleRecord.paidAmount, saleRecord.balanceDue, billStatus, profitMethod, itemsJson, now
      );
    }

    const insertItem = dbInstance.prepare(`
      INSERT INTO sale_items (
        id, saleId, srNo, productId, productCode, productTitle,
        packSize, packQty, unitQty, totalQty,
        purchasePrice, wholesalePrice, retailPrice, salePrice,
        discountPercent, discountAmount, netAmount, createdAt,
        costAtSale, listPrice, discountType, discountValue, purchaseDiscountAtSale,
        effectiveCost
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const deductStock = dbInstance.prepare(`
      UPDATE products SET stockQty = stockQty - ? WHERE code = ? OR id = ?
    `);

    let sr = 1;
    for (const item of items) {
      const itemId = `si-${Date.now()}-${sr}`;
      const code = String(item.productCode || item.code || '').trim();
      let packSize = Number(item.packSize) || 1;
      const packQty = Number(item.packQty || 0);
      const unitQty = Number(item.unitQty || 0);
      const totalQty = Number(item.totalQty) > 0 ? Number(item.totalQty) : ((packQty * packSize) + unitQty);
      const salePrice = Number(item.salePrice || item.retailPrice || 0);
      const purchasePrice = Number(item.purchasePrice || 0);
      const wholesalePrice = Number(item.wholesalePrice || 0);
      const retailPrice = Number(item.retailPrice || 0);
      const discountPercent = Number(item.discountPercent || 0);
      const discountAmount = Number(item.discountAmount || 0);
      const netAmount = Number(item.netAmount || (totalQty * salePrice - discountAmount));

      const costAtSale = Number(item.costAtSale !== undefined ? item.costAtSale : (item.purchasePrice || 0));
      const listPrice = Number(item.listPrice !== undefined ? item.listPrice : (item.retailPrice || item.salePrice || 0));
      const discountType = item.discountType === 'flat' ? 'flat' : 'percent';
      const discountValue = Number(item.discountValue !== undefined ? item.discountValue : (item.discountPercent || 0));
      const purchaseDiscountAtSale = Number(item.purchaseDiscountAtSale || 0);

      let lineEff = Number(item.effectiveCost !== undefined && item.effectiveCost !== null ? item.effectiveCost : 0);
      if (lineEff <= 0) {
        const prodRec = dbInstance.prepare('SELECT effectiveCost, averageCost, purchasePrice FROM products WHERE code = ? OR id = ?').get(code, item.productId || '');
        if (prodRec) {
          lineEff = Number(prodRec.effectiveCost > 0 ? prodRec.effectiveCost : (prodRec.averageCost > 0 ? prodRec.averageCost : (prodRec.purchasePrice > 0 ? prodRec.purchasePrice : 0)));
        }
      }
      if (lineEff <= 0) {
        lineEff = costAtSale > 0 ? costAtSale : purchasePrice;
      }

      insertItem.run(
        itemId, actualSaleId, sr, item.productId || '', code, item.productTitle || '',
        packSize, packQty, unitQty, totalQty,
        lineEff, wholesalePrice, retailPrice, salePrice,
        discountPercent, discountAmount, netAmount, now,
        lineEff, listPrice, discountType, discountValue, purchaseDiscountAtSale,
        lineEff
      );

      if (!isEstimated && totalQty > 0) {
        deductStock.run(totalQty, code, item.productId || '');
      }
      sr++;
    }

    const isRegPartySql = isRegisteredPartySql(saleRecord.partyId);
    if (isEstimated) {
      // If converting from a previously paid bill, revert the old balance
      if (existing && existing.billStatus !== 'Estimated' && oldBalanceDue !== 0 && isRegisteredPartySql(oldPartyId)) {
        generalInfoDb.updatePartyBalance(oldPartyId, -oldBalanceDue);
      }
    } else if (existing) {
      if (existing.billStatus === 'Estimated') {
        if (isRegPartySql && (Number(saleRecord.balanceDue) || 0) !== 0) {
          generalInfoDb.updatePartyBalance(saleRecord.partyId, Number(saleRecord.balanceDue) || 0);
        }
      } else if (oldPartyId === saleRecord.partyId) {
        const delta = (Number(saleRecord.balanceDue) || 0) - oldBalanceDue;
        if (delta !== 0 && isRegPartySql) {
          generalInfoDb.updatePartyBalance(saleRecord.partyId, delta);
        }
      } else {
        if (isRegisteredPartySql(oldPartyId) && oldBalanceDue !== 0) {
          generalInfoDb.updatePartyBalance(oldPartyId, -oldBalanceDue);
        }
        if (isRegPartySql && (Number(saleRecord.balanceDue) || 0) !== 0) {
          generalInfoDb.updatePartyBalance(saleRecord.partyId, Number(saleRecord.balanceDue) || 0);
        }
      }
    } else if (isRegPartySql && (Number(saleRecord.balanceDue) || 0) !== 0) {
      generalInfoDb.updatePartyBalance(saleRecord.partyId, Number(saleRecord.balanceDue) || 0);
    }

    dbInstance.exec('COMMIT;');
    checkpoint();
    queueAdminSync('ledger', actualSaleId, 'upsert', now);
    return { success: true, id: actualSaleId, voucherNo };
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  }
}

function deleteSale(id) {
  if (isJsonFallback) {
    const existing = jsonData.sales.find(s => s.id === id || s.voucherNo === id);
    if (existing) {
      const wasEstimated = (existing.billStatus === 'Estimated');
      if (!wasEstimated) {
        if (existing.balanceDue > 0 && existing.partyId) {
          generalInfoDb.updatePartyBalance(existing.partyId, -Number(existing.balanceDue));
        }
        const items = jsonData.sale_items.filter(it => it.saleId === existing.id);
        for (const it of items) {
          const prod = jsonData.products.find(p => p.id === it.productId || p.code === it.productCode);
          if (prod) {
            prod.stockQty = (Number(prod.stockQty) || 0) + (Number(it.totalQty) || 0);
          }
        }
      }
      jsonData.sales = jsonData.sales.filter(s => s.id !== existing.id);
      jsonData.sale_items = jsonData.sale_items.filter(it => it.saleId !== existing.id);
      saveJsonData();
      queueAdminSync('ledger', existing.id, 'delete');
    }
    return { success: true };
  }

  dbInstance.exec('BEGIN TRANSACTION;');
  let deletedSaleId = null;
  try {
    const s = dbInstance.prepare('SELECT id, partyId, balanceDue, billStatus FROM sales WHERE id = ? OR voucherNo = ?').get(id, id);
    if (s) {
      deletedSaleId = s.id;
      const wasEstimated = (s.billStatus === 'Estimated');
      if (!wasEstimated) {
        if (s.balanceDue !== 0 && s.partyId) {
          generalInfoDb.updatePartyBalance(s.partyId, -Number(s.balanceDue));
        }
        const items = dbInstance.prepare('SELECT productId, productCode, totalQty FROM sale_items WHERE saleId = ?').all(s.id);
        for (const it of items) {
          dbInstance.prepare(`
            UPDATE products SET stockQty = stockQty + ? WHERE code = ? OR id = ?
          `).run(Number(it.totalQty) || 0, it.productCode || '', it.productId || '');
        }
      }
      dbInstance.prepare('DELETE FROM sale_items WHERE saleId = ?').run(s.id);
      dbInstance.prepare('DELETE FROM sales WHERE id = ?').run(s.id);
    }
    dbInstance.exec('COMMIT;');
    checkpoint();
    if (deletedSaleId) queueAdminSync('ledger', deletedSaleId, 'delete');
    return { success: true };
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  }
}

function getAllData() {
  return {
    units: getAllUnits(),
    product_types: getAllProductTypes(),
    product_categories: getAllProductCategories(),
    product_sub_categories: getSubCategoriesByCategory(),
    products: getAllProducts(),
    purchases: getAllPurchases(),
    sales: getAllSales(),
    sales_returns: getAllSaleReturns(),
    expenses: tradeFeaturesDb && tradeFeaturesDb.getAllExpenses ? tradeFeaturesDb.getAllExpenses() : [],
    parties: generalInfoDb.getParties ? generalInfoDb.getParties() : [],
    party_types: generalInfoDb.getPartyTypes ? generalInfoDb.getPartyTypes() : [],
    areas: generalInfoDb.getAreas ? generalInfoDb.getAreas() : [],
    provinces: generalInfoDb.getProvinces ? generalInfoDb.getProvinces() : [],
    company_info: generalInfoDb.getCompanyInfo ? generalInfoDb.getCompanyInfo() : null,
    vouchers: accountsDb.getAllVouchers ? accountsDb.getAllVouchers() : []
  };
}

function getReportsMasterData() {
  return {
    sales: getAllSales(),
    purchases: getAllPurchases(),
    products: getAllProducts(),
    returns: getAllSaleReturns(),
    expenses: tradeFeaturesDb && tradeFeaturesDb.getAllExpenses ? tradeFeaturesDb.getAllExpenses() : [],
    categories: getAllProductCategories(),
    subCategories: getSubCategoriesByCategory(),
    units: getAllUnits(),
    productTypes: getAllProductTypes(),
    parties: generalInfoDb.getParties ? generalInfoDb.getParties() : [],
    partyTypes: generalInfoDb.getPartyTypes ? generalInfoDb.getPartyTypes() : [],
    areas: generalInfoDb.getAreas ? generalInfoDb.getAreas() : [],
    provinces: generalInfoDb.getProvinces ? generalInfoDb.getProvinces() : [],
    companyInfo: generalInfoDb.getCompanyInfo ? generalInfoDb.getCompanyInfo() : null,
    vouchers: accountsDb.getAllVouchers ? accountsDb.getAllVouchers() : []
  };
}

// ============================================
// SALES RETURN FUNCTIONS
// ============================================

function getAllSaleReturns() {
  if (isJsonFallback) {
    return [...(jsonData.sales_returns || [])].reverse();
  }
  return dbInstance.prepare(`
    SELECT * FROM sales_returns ORDER BY createdAt DESC
  `).all();
}

function getSaleReturnById(id) {
  if (isJsonFallback) {
    const ret = (jsonData.sales_returns || []).find(r => r.id === id || r.returnNo === id);
    if (!ret) return null;
    const items = (jsonData.sale_return_items || []).filter(it => it.returnId === ret.id);
    return { ...ret, items };
  }
  const ret = dbInstance.prepare('SELECT * FROM sales_returns WHERE id = ? OR returnNo = ?').get(id, id);
  if (!ret) return null;
  const items = dbInstance.prepare('SELECT * FROM sale_return_items WHERE returnId = ? ORDER BY srNo ASC').all(ret.id);
  return { ...ret, items };
}

function getNextSaleReturnNo() {
  if (isJsonFallback) {
    let max = 0;
    for (const r of (jsonData.sales_returns || [])) {
      const match = (r.returnNo || '').match(/SR-(\d+)/);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > max) max = n;
      }
    }
    return `SR-${String(max + 1).padStart(4, '0')}`;
  }
  const rows = dbInstance.prepare('SELECT returnNo FROM sales_returns ORDER BY id DESC LIMIT 50').all();
  let max = 0;
  for (const r of rows) {
    const match = (r.returnNo || '').match(/SR-(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > max) max = n;
    }
  }
  return `SR-${String(max + 1).padStart(4, '0')}`;
}

function saveSaleReturn(returnData, items = []) {
  const now = new Date().toISOString();
  const id = returnData.id || `sr-${Date.now()}`;
  const returnNo = returnData.returnNo || getNextSaleReturnNo();

  if (isJsonFallback) {
    if (!jsonData.sales_returns) jsonData.sales_returns = [];
    if (!jsonData.sale_return_items) jsonData.sale_return_items = [];

    const returnRecord = {
      id,
      returnNo,
      saleVoucherRef: returnData.saleVoucherRef || '',
      entryDate: returnData.entryDate || now.slice(0, 10),
      partyId: String(returnData.partyId || ''),
      partyTitle: returnData.partyTitle || 'Walk-in Customer',
      customerPhone: returnData.customerPhone || '',
      areaName: returnData.areaName || '',
      description: returnData.description || '',
      refundMode: returnData.refundMode || 'Credit',
      totalItems: Number(returnData.totalItems || items.length),
      totalPieces: Number(returnData.totalPieces || 0),
      totalAmount: Number(returnData.totalAmount || 0),
      paidRefund: Number(returnData.paidRefund || 0),
      itemsJson: JSON.stringify(items),
      createdAt: returnData.createdAt || now
    };

    // If updating, revert previous return stock addition and previous credit party balance first
    const existingIdx = jsonData.sales_returns.findIndex(r => r.id === id);
    if (existingIdx !== -1) {
      const existing = jsonData.sales_returns[existingIdx];
      if (existing && existing.refundMode === 'Credit' && existing.partyId && Number(existing.totalAmount) > 0) {
        generalInfoDb.updatePartyBalance(existing.partyId, Number(existing.totalAmount));
      }
      const oldItems = jsonData.sale_return_items.filter(it => it.returnId === id);
      for (const it of oldItems) {
        const prod = jsonData.products.find(p => p.id === it.productId || p.code === it.productCode);
        if (prod) {
          prod.stockQty = Math.max(0, (Number(prod.stockQty) || 0) - (Number(it.totalQty) || 0));
        }
      }
      jsonData.sales_returns.splice(existingIdx, 1);
      jsonData.sale_return_items = jsonData.sale_return_items.filter(it => it.returnId !== id);
    }

    jsonData.sales_returns.push(returnRecord);

    let sr = 1;
    for (const item of items) {
      const totalQty = Number(item.totalQty) || 0;
      const returnRate = Number(item.returnRate || item.salePrice || 0);
      const netAmount = Number(item.netAmount || (totalQty * returnRate));

      const itemRec = {
        id: `sri-${Date.now()}-${sr}`,
        returnId: id,
        srNo: sr,
        productId: item.productId || '',
        productCode: item.productCode || item.code || '',
        productTitle: item.productTitle || item.title || '',
        packSize: Number(item.packSize) || 1,
        packQty: Number(item.packQty || 0),
        unitQty: Number(item.unitQty || 0),
        totalQty,
        returnRate,
        netAmount,
        condition: item.condition || 'Good',
        createdAt: now
      };
      jsonData.sale_return_items.push(itemRec);

      // ADD stock back to inventory!
      const prod = jsonData.products.find(p => p.id === item.productId || p.code === itemRec.productCode);
      if (prod && totalQty > 0) {
        prod.stockQty = (Number(prod.stockQty) || 0) + totalQty;
      }
      sr++;
    }

    if (returnData.refundMode === 'Credit' && returnData.partyId && Number(returnData.totalAmount) > 0) {
      generalInfoDb.updatePartyBalance(returnData.partyId, -Number(returnData.totalAmount));
    }

    saveJsonData();
    queueAdminSync('ledger', id, 'upsert', now);
    return { success: true, id, returnNo };
  }

  // SQLite execution with transaction
  let oldPartyId = null;
  let oldRefundMode = null;
  let oldTotalAmount = 0;

  dbInstance.exec('BEGIN TRANSACTION;');
  try {
    const existing = dbInstance.prepare('SELECT id, partyId, refundMode, totalAmount FROM sales_returns WHERE id = ?').get(id);
    if (existing) {
      oldPartyId = existing.partyId;
      oldRefundMode = existing.refundMode;
      oldTotalAmount = Number(existing.totalAmount) || 0;

      const oldItems = dbInstance.prepare('SELECT productId, productCode, totalQty FROM sale_return_items WHERE returnId = ?').all(id);
      for (const it of oldItems) {
        dbInstance.prepare(`
          UPDATE products SET stockQty = MAX(0, stockQty - ?) WHERE code = ? OR id = ?
        `).run(Number(it.totalQty) || 0, it.productCode || '', it.productId || '');
      }
      dbInstance.prepare('DELETE FROM sale_return_items WHERE returnId = ?').run(id);
      dbInstance.prepare('DELETE FROM sales_returns WHERE id = ?').run(id);
    }

    const insertReturn = dbInstance.prepare(`
      INSERT INTO sales_returns (
        id, returnNo, saleVoucherRef, entryDate, partyId, partyTitle,
        customerPhone, areaName, description, refundMode,
        totalItems, totalPieces, totalAmount, paidRefund,
        itemsJson, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertReturn.run(
      id, returnNo, returnData.saleVoucherRef || '', returnData.entryDate || now.slice(0, 10),
      String(returnData.partyId || ''), returnData.partyTitle || 'Walk-in Customer',
      returnData.customerPhone || '', returnData.areaName || '', returnData.description || '',
      returnData.refundMode || 'Credit',
      Number(returnData.totalItems || items.length), Number(returnData.totalPieces || 0),
      Number(returnData.totalAmount || 0), Number(returnData.paidRefund || 0),
      JSON.stringify(items), returnData.createdAt || now
    );

    const insertItem = dbInstance.prepare(`
      INSERT INTO sale_return_items (
        id, returnId, srNo, productId, productCode, productTitle,
        packSize, packQty, unitQty, totalQty, returnRate, netAmount,
        condition, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Add returned stock back to inventory
    const addStock = dbInstance.prepare(`
      UPDATE products SET stockQty = stockQty + ? WHERE code = ? OR id = ?
    `);

    let sr = 1;
    for (const item of items) {
      const itemId = `sri-${Date.now()}-${sr}`;
      const code = String(item.productCode || item.code || '').trim();
      const packQty = Number(item.packQty || 0);
      const unitQty = Number(item.unitQty || 0);
      const packSize = Number(item.packSize) || 1;
      const totalQty = Number(item.totalQty) > 0 ? Number(item.totalQty) : (((packQty * packSize) + unitQty) || 1);
      const returnRate = Number(item.returnRate || item.salePrice || 0);
      const netAmount = Number(item.netAmount || (totalQty * returnRate));

      insertItem.run(
        itemId, id, sr, item.productId || '', code, item.productTitle || '',
        packSize, packQty, unitQty, totalQty, returnRate, netAmount,
        item.condition || 'Good', now
      );

      if (totalQty > 0) {
        addStock.run(totalQty, code, item.productId || '');
      }
      sr++;
    }

    // Revert previous credit return if needed
    if (oldPartyId && oldRefundMode === 'Credit' && oldTotalAmount > 0) {
      generalInfoDb.updatePartyBalance(oldPartyId, oldTotalAmount);
    }
    // Apply new credit return if needed
    if (returnData.refundMode === 'Credit' && returnData.partyId && Number(returnData.totalAmount) > 0) {
      generalInfoDb.updatePartyBalance(returnData.partyId, -Number(returnData.totalAmount));
    }

    dbInstance.exec('COMMIT;');
    checkpoint();
    queueAdminSync('ledger', id, 'upsert', now);
    return { success: true, id, returnNo };
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  }
}

function deleteSaleReturn(id) {
  if (isJsonFallback) {
    const existing = (jsonData.sales_returns || []).find(r => r.id === id || r.returnNo === id);
    if (existing) {
      if (existing.refundMode === 'Credit' && existing.partyId && Number(existing.totalAmount) > 0) {
        generalInfoDb.updatePartyBalance(existing.partyId, Number(existing.totalAmount));
      }
      const items = (jsonData.sale_return_items || []).filter(it => it.returnId === existing.id);
      for (const it of items) {
        const prod = jsonData.products.find(p => p.id === it.productId || p.code === it.productCode);
        if (prod) {
          prod.stockQty = Math.max(0, (Number(prod.stockQty) || 0) - (Number(it.totalQty) || 0));
        }
      }
      jsonData.sales_returns = jsonData.sales_returns.filter(r => r.id !== existing.id);
      jsonData.sale_return_items = jsonData.sale_return_items.filter(it => it.returnId !== existing.id);
      saveJsonData();
      queueAdminSync('ledger', existing.id, 'delete');
    }
    return { success: true };
  }

  let creditPartyId = null;
  let creditAmount = 0;

  dbInstance.exec('BEGIN TRANSACTION;');
  let deletedReturnId = null;
  try {
    const r = dbInstance.prepare('SELECT id, partyId, refundMode, totalAmount FROM sales_returns WHERE id = ? OR returnNo = ?').get(id, id);
    if (r) {
      deletedReturnId = r.id;
      if (r.refundMode === 'Credit' && r.partyId && Number(r.totalAmount) > 0) {
        creditPartyId = r.partyId;
        creditAmount = Number(r.totalAmount);
      }
      const items = dbInstance.prepare('SELECT productId, productCode, totalQty FROM sale_return_items WHERE returnId = ?').all(r.id);
      for (const it of items) {
        dbInstance.prepare(`
          UPDATE products SET stockQty = MAX(0, stockQty - ?) WHERE code = ? OR id = ?
        `).run(Number(it.totalQty) || 0, it.productCode || '', it.productId || '');
      }
      dbInstance.prepare('DELETE FROM sale_return_items WHERE returnId = ?').run(r.id);
      dbInstance.prepare('DELETE FROM sales_returns WHERE id = ?').run(r.id);

      if (creditPartyId && creditAmount > 0) {
        generalInfoDb.updatePartyBalance(creditPartyId, creditAmount);
      }
    }
    dbInstance.exec('COMMIT;');
    checkpoint();
    if (deletedReturnId) queueAdminSync('ledger', deletedReturnId, 'delete');
    return { success: true };
  } catch (err) {
    dbInstance.exec('ROLLBACK;');
    throw err;
  }
}

// ============================================
// APPLICATION SETTINGS & PREFERENCES
// ============================================
const DEFAULT_APP_SETTINGS = {
  storeName: 'Shahzaib Traders',
  storeTagline: 'Wholesale & Retail Trading Solutions',
  contactPerson: 'Shahzaib Ali',
  contactPhone: '0300-1234567',
  altPhone: '042-37654321',
  contactEmail: 'info@shahzaibtraders.com',
  address: 'Main Bazar, Electrical Market, Lahore',
  ntn: '7654321-9',
  strn: '32-77-8765-432-1',
  currency: 'PKR',
  defaultWarehouse: 'Main Godown',
  defaultRateMode: 'retail', // 'retail' | 'wholesale' | 'last'
  lowStockThreshold: '10',
  paperSize: '80mm', // '80mm' | 'A4'
  autoPrintVoucher: 'false',
  requirePinOnDelete: 'true',
  receiptHeaderTitle: 'SHAHZAIB TRADERS',
  receiptSubtitle: 'Dealers in Electrical Goods & Accessories',
  receiptFooterNote: 'Thank you for your business!\nGoods once sold cannot be returned without bill.\nNo warranty on burnt or short-circuit electrical items.',
  invoiceTerms: '1. Please inspect all items upon receipt.\n2. In case of return, original sale slip is required within 7 days.',
  invoiceHeading: 'Sale Tax Invoice',
  invoiceHeadingA5: 'Sale Memo',
  estimateHeading: 'Estimate / Quotation',
  previousBillLabel: 'Previous Bill / Balance',
  netPayableLabel: 'TOTAL NET PAYABLE',
  signatureLabel1: 'Prepared By',
  signatureLabel2: 'Checked By',
  signatureLabel3: 'Customer Signature',
  showCostAndProfitOnBilling: 'true'
};

function seedDefaultAppSettings(db) {
  try {
    const existingCount = db.prepare('SELECT COUNT(*) as count FROM app_settings').get();
    if (!existingCount || existingCount.count === 0) {
      const stmt = db.prepare('INSERT OR IGNORE INTO app_settings (key, value, updatedAt) VALUES (?, ?, ?)');
      const now = new Date().toISOString();
      for (const [key, value] of Object.entries(DEFAULT_APP_SETTINGS)) {
        stmt.run(key, String(value), now);
      }
    }
  } catch (err) {
    console.warn('Could not seed default app settings:', err);
  }
}

function getAppPin() {
  if (isJsonFallback) {
    if (jsonData.app_settings && jsonData.app_settings.adminPin) {
      return String(jsonData.app_settings.adminPin).trim();
    }
    return String(process.env.APP_PIN || '1996').trim();
  }
  if (!dbInstance) return String(process.env.APP_PIN || '1996').trim();
  try {
    const row = dbInstance.prepare("SELECT value FROM app_settings WHERE key = 'adminPin'").get();
    if (row && row.value) return String(row.value).trim();
  } catch (_e) {}
  return String(process.env.APP_PIN || '1996').trim();
}

function setAppPin(newPin) {
  const cleanPin = String(newPin).trim();
  const now = new Date().toISOString();
  if (isJsonFallback) {
    jsonData.app_settings = jsonData.app_settings || {};
    jsonData.app_settings.adminPin = cleanPin;
    saveJsonData();
    return true;
  }
  if (!dbInstance) return false;
  try {
    dbInstance.prepare(`
      INSERT INTO app_settings (key, value, updatedAt)
      VALUES ('adminPin', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
    `).run(cleanPin, now);
    checkpoint();
    return true;
  } catch (err) {
    console.error('Failed to set app PIN in db:', err);
    return false;
  }
}

function getAppSettings() {
  const result = { ...DEFAULT_APP_SETTINGS };

  // Overlay live company info if available as fallback defaults
  try {
    const comp = generalInfoDb.getCompanyInfo();
    if (comp && comp.name) {
      if (comp.name) result.storeName = comp.name;
      if (comp.tagline) result.storeTagline = comp.tagline;
      if (comp.phone) result.contactPhone = comp.phone;
      if (comp.altPhone) result.altPhone = comp.altPhone;
      if (comp.address) result.address = comp.address;
      if (comp.ntn) result.ntn = comp.ntn;
      if (comp.strn) result.strn = comp.strn;
      if (comp.email) result.contactEmail = comp.email;
      if (comp.contactPerson) result.contactPerson = comp.contactPerson;
    }
  } catch (_compErr) {}

  if (isJsonFallback) {
    if (jsonData.app_settings && typeof jsonData.app_settings === 'object') {
      Object.assign(result, jsonData.app_settings);
    }
    return result;
  }

  if (!dbInstance) return result;

  try {
    const rows = dbInstance.prepare('SELECT key, value FROM app_settings').all();
    for (const row of rows) {
      result[row.key] = row.value;
    }
    return result;
  } catch (err) {
    console.error('Failed to get app settings:', err);
    return result;
  }
}

function saveAppSettings(settingsMap) {
  if (!settingsMap || typeof settingsMap !== 'object') {
    return { success: false, message: 'Invalid settings payload' };
  }

  const now = new Date().toISOString();

  if (isJsonFallback) {
    jsonData.app_settings = jsonData.app_settings || {};
    Object.assign(jsonData.app_settings, settingsMap);
    saveJsonData();
    return { success: true };
  }

  if (!dbInstance) throw new Error('DB not initialized');

  try {
    dbInstance.exec('BEGIN TRANSACTION;');
    const stmt = dbInstance.prepare(`
      INSERT INTO app_settings (key, value, updatedAt)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
    `);

    for (const [key, val] of Object.entries(settingsMap)) {
      stmt.run(key, String(val ?? ''), now);
    }

    dbInstance.exec('COMMIT;');
    checkpoint();

    // Also update company_info if core store details changed
    try {
      const companyPayload = {};
      if (settingsMap.storeName) companyPayload.name = settingsMap.storeName;
      if (settingsMap.storeTagline !== undefined) companyPayload.tagline = settingsMap.storeTagline;
      if (settingsMap.contactPhone !== undefined) companyPayload.phone = settingsMap.contactPhone;
      if (settingsMap.altPhone !== undefined) companyPayload.altPhone = settingsMap.altPhone;
      if (settingsMap.contactPerson !== undefined) companyPayload.contactPerson = settingsMap.contactPerson;
      if (settingsMap.address !== undefined) companyPayload.address = settingsMap.address;
      if (settingsMap.ntn !== undefined) companyPayload.ntn = settingsMap.ntn;
      if (settingsMap.strn !== undefined) companyPayload.strn = settingsMap.strn;
      if (settingsMap.contactEmail !== undefined) companyPayload.email = settingsMap.contactEmail;

      if (Object.keys(companyPayload).length > 0) {
        generalInfoDb.saveCompanyInfo(companyPayload);
      }
    } catch (_syncErr) {}

    return { success: true };
  } catch (err) {
    try { dbInstance.exec('ROLLBACK;'); } catch (_e) {}
    console.error('Failed to save app settings:', err);
    throw err;
  }
}

function getDbStats(dbPath) {
  try {
    const stats = {
      dbPath: dbPath || 'inventory.db',
      fileSizeBytes: 0,
      fileSizeKB: '0 KB',
      productsCount: 0,
      partiesCount: 0,
      salesCount: 0,
      purchasesCount: 0,
      vouchersCount: 0,
      journalMode: 'WAL'
    };

    if (dbPath && fs.existsSync(dbPath)) {
      const st = fs.statSync(dbPath);
      stats.fileSizeBytes = st.size;
      stats.fileSizeKB = (st.size / 1024).toFixed(1) + ' KB';
      if (st.size > 1024 * 1024) {
        stats.fileSizeKB = (st.size / (1024 * 1024)).toFixed(2) + ' MB';
      }
    }

    if (dbInstance) {
      try { stats.productsCount = dbInstance.prepare('SELECT COUNT(*) as c FROM products').get()?.c || 0; } catch (_) {}
      try { stats.partiesCount = dbInstance.prepare('SELECT COUNT(*) as c FROM parties').get()?.c || 0; } catch (_) {}
      try { stats.salesCount = dbInstance.prepare('SELECT COUNT(*) as c FROM sales').get()?.c || 0; } catch (_) {}
      try { stats.purchasesCount = dbInstance.prepare('SELECT COUNT(*) as c FROM purchases').get()?.c || 0; } catch (_) {}
      try { stats.vouchersCount = dbInstance.prepare('SELECT COUNT(*) as c FROM accounts_vouchers').get()?.c || 0; } catch (_) {}
    } else if (isJsonFallback) {
      stats.productsCount = (jsonData.products || []).length;
      stats.salesCount = (jsonData.sales || []).length;
      stats.purchasesCount = (jsonData.purchases || []).length;
      stats.journalMode = 'JSON';
    }

    return { success: true, stats };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function backupDatabase(dbPath) {
  try {
    if (!dbPath || !fs.existsSync(dbPath)) {
      throw new Error(`Database file not found at: ${dbPath}`);
    }

    // Flush WAL to disk completely with TRUNCATE to avoid stale WAL
    if (dbInstance && typeof dbInstance.exec === 'function') {
      try {
        dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch (_e) {}
    } else if (isJsonFallback) {
      saveJsonData();
    }

    const backupDir = path.join(path.dirname(dbPath), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const ext = path.extname(dbPath) || (isJsonFallback ? '.json' : '.db');
    const filename = `inventory_backup_${dateStr}${ext}`;
    const targetPath = path.join(backupDir, filename);

    fs.copyFileSync(dbPath, targetPath);

    const st = fs.statSync(targetPath);
    const sizeKB = (st.size / 1024).toFixed(1) + ' KB';

    return {
      success: true,
      backupPath: targetPath,
      filename,
      sizeBytes: st.size,
      sizeFormatted: sizeKB,
      timestamp: now.toISOString()
    };
  } catch (err) {
    console.error('Backup error:', err);
    return { success: false, error: err.message };
  }
}

function optimizeDatabase() {
  try {
    if (dbInstance && typeof dbInstance.exec === 'function') {
      dbInstance.exec('PRAGMA wal_checkpoint(FULL);');
      dbInstance.exec('VACUUM;');
      dbInstance.exec('PRAGMA optimize;');
      return { success: true, message: 'Database optimized, vacuumed, and WAL checkpoints flushed successfully.' };
    }
    return { success: true, message: 'No active SQLite engine to vacuum (JSON mode).' };
  } catch (err) {
    console.error('Optimize error:', err);
    return { success: false, error: err.message };
  }
}

function exportAllDatabaseJson() {
  return getAllData();
}

function checkpoint() {
  if (dbInstance && typeof dbInstance.exec === 'function') {
    try {
      dbInstance.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch (e) {}
  }
}

function closeDatabase() {
  if (dbInstance && typeof dbInstance.close === 'function') {
    try {
      dbInstance.exec('PRAGMA wal_checkpoint(FULL);');
      dbInstance.close();
    } catch (e) {}
    dbInstance = null;
  }
}

function restoreDatabase(backupPath, currentDbPath) {
  try {
    if (!backupPath || !fs.existsSync(backupPath)) {
      throw new Error(`Backup file not found at: ${backupPath}`);
    }

    if (!currentDbPath) {
      throw new Error('Current database target path is missing');
    }

    const ext = path.extname(backupPath).toLowerCase();

    // 1. Validate the backup file before touching active database
    if (ext === '.json') {
      const raw = fs.readFileSync(backupPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('Invalid JSON backup structure');
      }
    } else {
      if (DatabaseSync) {
        const testDb = new DatabaseSync(backupPath);
        const check = testDb.prepare("PRAGMA quick_check").get();
        testDb.close();
        if (!check || check.quick_check !== 'ok') {
          throw new Error('Backup file verification failed: file is corrupted or not a valid SQLite database.');
        }
      }
    }

    // 2. Create safety backup of the active database before overwriting
    let safetyBackupResult = null;
    if (fs.existsSync(currentDbPath)) {
      try {
        safetyBackupResult = backupDatabase(currentDbPath);
      } catch (bkpErr) {
        console.warn('Pre-restore safety backup notice:', bkpErr);
      }
    }

    // 3. Close the active database connection
    closeDatabase();

    // 4. Remove active WAL & SHM files to avoid page conflicts
    const walFile = currentDbPath + '-wal';
    const shmFile = currentDbPath + '-shm';
    if (fs.existsSync(walFile)) {
      try { fs.unlinkSync(walFile); } catch (_) {}
    }
    if (fs.existsSync(shmFile)) {
      try { fs.unlinkSync(shmFile); } catch (_) {}
    }

    // 5. Replace current database with backup file
    fs.mkdirSync(path.dirname(currentDbPath), { recursive: true });
    fs.copyFileSync(backupPath, currentDbPath);

    // 6. Re-initialize database instance and sub-modules
    initDatabase(currentDbPath);

    return {
      success: true,
      message: `Database successfully restored from ${path.basename(backupPath)}.`,
      filename: path.basename(backupPath),
      safetyBackup: safetyBackupResult?.filename || null
    };
  } catch (err) {
    console.error('Database restore error:', err);
    // Ensure database instance is restored if possible
    if (!dbInstance) {
      try { initDatabase(currentDbPath); } catch (_) {}
    }
    return {
      success: false,
      error: err.message
    };
  }
}

function clearAllLedgers() {
  if (isJsonFallback) {
    const vouchersCount = Array.isArray(jsonData.accounts_vouchers) ? jsonData.accounts_vouchers.length : 0;
    jsonData.accounts_vouchers = [];

    let partiesCount = 0;
    if (Array.isArray(jsonData.parties)) {
      partiesCount = jsonData.parties.length;
      for (const p of jsonData.parties) {
        p.openingBalance = 0;
        p.currentBalance = 0;
      }
    }

    if (Array.isArray(jsonData.sales)) {
      for (const s of jsonData.sales) {
        if (s.partyId && s.partyId !== "walk-in") {
          s.partyId = "walk-in";
          s.previousBalance = 0;
          s.balanceDue = 0;
          s.paidAmount = Number(s.netAmount ?? s.totalAmount ?? 0);
        }
      }
    }

    if (Array.isArray(jsonData.purchases)) {
      for (const pu of jsonData.purchases) {
        if (pu.partyId && pu.partyId !== "walk-in") {
          pu.partyId = "walk-in";
        }
      }
    }

    if (Array.isArray(jsonData.sales_returns)) {
      for (const sr of jsonData.sales_returns) {
        if (sr.partyId && sr.partyId !== "walk-in") {
          sr.partyId = "walk-in";
          sr.refundMode = "Cash";
        }
      }
    }

    saveJsonData();
    return {
      success: true,
      clearedVouchers: vouchersCount,
      resetParties: partiesCount
    };
  }

  if (!dbInstance) {
    throw new Error("Database instance is not initialized");
  }

  dbInstance.exec("BEGIN TRANSACTION;");
  try {
    let vouchersCount = 0;
    let partiesCount = 0;
    try {
      vouchersCount = dbInstance.prepare("SELECT COUNT(*) as c FROM accounts_vouchers").get()?.c || 0;
    } catch (_) {}
    try {
      partiesCount = dbInstance.prepare("SELECT COUNT(*) as c FROM parties").get()?.c || 0;
    } catch (_) {}

    // 1. Delete all accounts vouchers (CRV & CPV)
    try {
      dbInstance.exec("DELETE FROM accounts_vouchers;");
    } catch (_) {}

    // 2. Reset all parties opening and current balance to 0
    try {
      dbInstance.exec("UPDATE parties SET openingBalance = 0, currentBalance = 0;");
    } catch (_) {}

    // 3. Clear party ledger debt on historical sales, purchases, and returns
    try {
      dbInstance.exec(`
        UPDATE sales
        SET partyId = 'walk-in', previousBalance = 0, balanceDue = 0, paidAmount = COALESCE(netAmount, totalAmount, 0)
        WHERE partyId IS NOT NULL AND partyId != '' AND partyId != 'walk-in';
      `);
    } catch (_) {}

    try {
      dbInstance.exec(`
        UPDATE purchases
        SET partyId = 'walk-in'
        WHERE partyId IS NOT NULL AND partyId != '' AND partyId != 'walk-in';
      `);
    } catch (_) {}

    try {
      dbInstance.exec(`
        UPDATE sales_returns
        SET partyId = 'walk-in', refundMode = 'Cash'
        WHERE partyId IS NOT NULL AND partyId != '' AND partyId != 'walk-in';
      `);
    } catch (_) {}

    dbInstance.exec("COMMIT;");
    checkpoint();

    return {
      success: true,
      clearedVouchers: vouchersCount,
      resetParties: partiesCount
    };
  } catch (err) {
    try {
      dbInstance.exec("ROLLBACK;");
    } catch (_) {}
    throw err;
  }
}

function normalizeItemsForDupCheck(items) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map(it => {
      const key = String(it.productCode || it.code || it.productId || '').trim().toLowerCase();
      const qty = Number(it.totalQty !== undefined ? it.totalQty : (it.quantity !== undefined ? it.quantity : (it.unitQty || it.packQty || 0)));
      return `${key}:${qty}`;
    })
    .filter(s => !s.startsWith(':0') && s !== ':')
    .sort()
    .join('|');
}

function checkDuplicate(params = {}) {
  const { module, id, partyId, partyTitle, entryDate, manualNo, amount, netAmount, totalAmount, grandTotal, items, voucherType, chequeOrRefNo, remarks, code, barcode, title, titleEng } = params;
  const matches = [];

  try {
    if (module === 'sales') {
      const targetAmount = Number(netAmount !== undefined ? netAmount : (totalAmount !== undefined ? totalAmount : amount)) || 0;
      const cleanDate = String(entryDate || '').trim();
      const cleanPartyId = String(partyId || '').trim();
      const cleanPartyTitle = String(partyTitle || '').trim();
      const cleanId = String(id || '').trim();
      const incomingNorm = normalizeItemsForDupCheck(items);

      if (dbInstance) {
        const stmt = dbInstance.prepare(`
          SELECT id, voucherNo, entryDate, partyId, partyTitle, netAmount, itemsJson
          FROM sales
          WHERE entryDate = ?
            AND (partyId = ? OR LOWER(TRIM(partyTitle)) = LOWER(TRIM(?)))
            AND (? = '' OR id != ?)
            AND LOWER(COALESCE(billStatus, '')) NOT IN ('cancelled', 'deleted')
        `);
        const candidates = stmt.all(cleanDate, cleanPartyId, cleanPartyTitle, cleanId, cleanId);

        for (const cand of candidates) {
          const candAmount = Number(cand.netAmount) || 0;
          const isSameAmount = Math.abs(candAmount - targetAmount) < 0.01;
          let isSameItems = false;
          if (incomingNorm) {
            try {
              const candItems = JSON.parse(cand.itemsJson || '[]');
              const candNorm = normalizeItemsForDupCheck(candItems);
              if (candNorm && candNorm === incomingNorm) {
                isSameItems = true;
              }
            } catch (_) {}
          }

          if (isSameAmount || isSameItems) {
            matches.push({
              id: cand.id,
              voucherNo: cand.voucherNo,
              entryDate: cand.entryDate,
              partyTitle: cand.partyTitle,
              amount: candAmount,
              reason: isSameAmount && isSameItems ? 'Same amount and line items' : (isSameAmount ? 'Same total amount' : 'Identical line items')
            });
          }
        }
      } else if (isJsonFallback) {
        const salesList = Array.isArray(jsonData.sales) ? jsonData.sales : [];
        for (const cand of salesList) {
          if (cleanId && String(cand.id || '') === cleanId) continue;
          if (String(cand.entryDate || '').trim() !== cleanDate) continue;
          const candPartyId = String(cand.partyId || '').trim();
          const candPartyTitle = String(cand.partyTitle || '').trim().toLowerCase();
          const matchesParty = (candPartyId === cleanPartyId) || (candPartyTitle && candPartyTitle === cleanPartyTitle.toLowerCase());
          if (!matchesParty) continue;
          if (['cancelled', 'deleted'].includes(String(cand.billStatus || '').toLowerCase())) continue;

          const candAmount = Number(cand.netAmount) || 0;
          const isSameAmount = Math.abs(candAmount - targetAmount) < 0.01;
          let isSameItems = false;
          if (incomingNorm) {
            const candItems = Array.isArray(cand.items) ? cand.items : (typeof cand.itemsJson === 'string' ? JSON.parse(cand.itemsJson || '[]') : []);
            const candNorm = normalizeItemsForDupCheck(candItems);
            if (candNorm && candNorm === incomingNorm) isSameItems = true;
          }
          if (isSameAmount || isSameItems) {
            matches.push({
              id: cand.id,
              voucherNo: cand.voucherNo,
              entryDate: cand.entryDate,
              partyTitle: cand.partyTitle,
              amount: candAmount
            });
          }
        }
      }
    } else if (module === 'purchases') {
      const targetTotal = Number(grandTotal !== undefined ? grandTotal : (totalAmount !== undefined ? totalAmount : (netAmount !== undefined ? netAmount : amount))) || 0;
      const cleanDate = String(entryDate || '').trim();
      const cleanPartyId = String(partyId || '').trim();
      const cleanManualNo = String(manualNo || '').trim();
      const cleanId = String(id || '').trim();

      if (dbInstance) {
        const stmt = dbInstance.prepare(`
          SELECT id, voucherNo, entryDate, partyId, partyTitle, manualNo, grandTotal
          FROM purchases
          WHERE partyId = ?
            AND (? = '' OR id != ?)
            AND (
              (? != '' AND manualNo != '' AND LOWER(TRIM(manualNo)) = LOWER(TRIM(?)))
              OR
              (entryDate = ? AND ABS(grandTotal - ?) < 0.01)
            )
        `);
        const rows = stmt.all(cleanPartyId, cleanId, cleanId, cleanManualNo, cleanManualNo, cleanDate, targetTotal);
        for (const row of rows) {
          matches.push({
            id: row.id,
            voucherNo: row.voucherNo,
            entryDate: row.entryDate,
            partyTitle: row.partyTitle,
            manualNo: row.manualNo,
            amount: Number(row.grandTotal) || 0
          });
        }
      } else if (isJsonFallback) {
        const purList = Array.isArray(jsonData.purchases) ? jsonData.purchases : [];
        for (const cand of purList) {
          if (cleanId && String(cand.id || '') === cleanId) continue;
          if (String(cand.partyId || '').trim() !== cleanPartyId) continue;
          const candManual = String(cand.manualNo || '').trim().toLowerCase();
          const matchesManual = cleanManualNo !== '' && candManual !== '' && candManual === cleanManualNo.toLowerCase();
          const matchesDateTotal = String(cand.entryDate || '').trim() === cleanDate && Math.abs((Number(cand.grandTotal) || 0) - targetTotal) < 0.01;
          if (matchesManual || matchesDateTotal) {
            matches.push({
              id: cand.id,
              voucherNo: cand.voucherNo,
              entryDate: cand.entryDate,
              partyTitle: cand.partyTitle,
              manualNo: cand.manualNo,
              amount: Number(cand.grandTotal) || 0
            });
          }
        }
      }
    } else if (module === 'vouchers') {
      const targetAmount = Number(amount !== undefined ? amount : netAmount) || 0;
      const cleanDate = String(entryDate || '').trim();
      const cleanPartyId = String(partyId || '').trim();
      const cleanType = String(voucherType || '').trim().toUpperCase();
      const cleanRef = String(chequeOrRefNo || '').trim();
      const cleanRemarks = String(remarks || '').trim();
      const cleanId = String(id || '').trim();

      if (dbInstance) {
        const stmt = dbInstance.prepare(`
          SELECT id, voucherNo, entryDate, partyId, partyTitle, voucherType, amount, netAmount, chequeOrRefNo, remarks
          FROM accounts_vouchers
          WHERE voucherType = ?
            AND entryDate = ?
            AND partyId = ?
            AND ABS(amount - ?) < 0.01
            AND (? = '' OR id != ?)
            AND (
              (? != '' AND LOWER(TRIM(COALESCE(chequeOrRefNo, ''))) = LOWER(TRIM(?)))
              OR
              (? != '' AND LOWER(TRIM(COALESCE(remarks, ''))) = LOWER(TRIM(?)))
              OR
              (? = '' AND ? = '' AND TRIM(COALESCE(chequeOrRefNo, '')) = '' AND TRIM(COALESCE(remarks, '')) = '')
            )
        `);
        const rows = stmt.all(
          cleanType, cleanDate, cleanPartyId, targetAmount,
          cleanId, cleanId,
          cleanRef, cleanRef,
          cleanRemarks, cleanRemarks,
          cleanRef, cleanRemarks
        );
        for (const row of rows) {
          matches.push({
            id: row.id,
            voucherNo: row.voucherNo,
            entryDate: row.entryDate,
            partyTitle: row.partyTitle,
            voucherType: row.voucherType,
            amount: Number(row.amount) || 0
          });
        }
      } else if (isJsonFallback) {
        const vList = Array.isArray(jsonData.accounts_vouchers) ? jsonData.accounts_vouchers : [];
        for (const cand of vList) {
          if (cleanId && String(cand.id || '') === cleanId) continue;
          if (String(cand.voucherType || '').trim().toUpperCase() !== cleanType) continue;
          if (String(cand.entryDate || '').trim() !== cleanDate) continue;
          if (String(cand.partyId || '').trim() !== cleanPartyId) continue;
          if (Math.abs((Number(cand.amount) || 0) - targetAmount) >= 0.01) continue;

          const candRef = String(cand.chequeOrRefNo || '').trim().toLowerCase();
          const candRemarks = String(cand.remarks || '').trim().toLowerCase();
          const matchesRef = cleanRef !== '' && candRef !== '' && candRef === cleanRef.toLowerCase();
          const matchesRemarks = cleanRemarks !== '' && candRemarks !== '' && candRemarks === cleanRemarks.toLowerCase();
          const bothEmpty = cleanRef === '' && cleanRemarks === '' && candRef === '' && candRemarks === '';

          if (matchesRef || matchesRemarks || bothEmpty) {
            matches.push({
              id: cand.id,
              voucherNo: cand.voucherNo,
              entryDate: cand.entryDate,
              partyTitle: cand.partyTitle,
              voucherType: cand.voucherType,
              amount: Number(cand.amount) || 0
            });
          }
        }
      }
    } else if (module === 'returns' || module === 'sales_returns') {
      const targetAmount = Number(totalAmount !== undefined ? totalAmount : (netAmount !== undefined ? netAmount : amount)) || 0;
      const cleanDate = String(entryDate || '').trim();
      const cleanPartyId = String(partyId || '').trim();
      const cleanPartyTitle = String(partyTitle || '').trim();
      const cleanId = String(id || '').trim();
      const incomingNorm = normalizeItemsForDupCheck(items);

      if (dbInstance) {
        const stmt = dbInstance.prepare(`
          SELECT id, returnNo, entryDate, partyId, partyTitle, totalAmount, itemsJson
          FROM sales_returns
          WHERE entryDate = ?
            AND (partyId = ? OR LOWER(TRIM(partyTitle)) = LOWER(TRIM(?)))
            AND (? = '' OR id != ?)
        `);
        const candidates = stmt.all(cleanDate, cleanPartyId, cleanPartyTitle, cleanId, cleanId);

        for (const cand of candidates) {
          const candAmount = Number(cand.totalAmount) || 0;
          const isSameAmount = Math.abs(candAmount - targetAmount) < 0.01;
          let isSameItems = false;
          if (incomingNorm) {
            try {
              const candItems = JSON.parse(cand.itemsJson || '[]');
              const candNorm = normalizeItemsForDupCheck(candItems);
              if (candNorm && candNorm === incomingNorm) {
                isSameItems = true;
              }
            } catch (_) {}
          }

          if (isSameAmount || isSameItems) {
            matches.push({
              id: cand.id,
              voucherNo: cand.returnNo,
              entryDate: cand.entryDate,
              partyTitle: cand.partyTitle,
              amount: candAmount,
              reason: isSameAmount && isSameItems ? 'Same refund amount and line items' : (isSameAmount ? 'Same refund total amount' : 'Identical returned line items')
            });
          }
        }
      } else if (isJsonFallback) {
        const returnsList = Array.isArray(jsonData.sales_returns) ? jsonData.sales_returns : [];
        for (const cand of returnsList) {
          if (cleanId && String(cand.id || '') === cleanId) continue;
          if (String(cand.entryDate || '').trim() !== cleanDate) continue;
          const candPartyId = String(cand.partyId || '').trim();
          const candPartyTitle = String(cand.partyTitle || '').trim().toLowerCase();
          const matchesParty = (candPartyId === cleanPartyId) || (candPartyTitle && candPartyTitle === cleanPartyTitle.toLowerCase());
          if (!matchesParty) continue;

          const candAmount = Number(cand.totalAmount) || 0;
          const isSameAmount = Math.abs(candAmount - targetAmount) < 0.01;
          let isSameItems = false;
          if (incomingNorm) {
            const candItems = Array.isArray(cand.items) ? cand.items : (typeof cand.itemsJson === 'string' ? JSON.parse(cand.itemsJson || '[]') : []);
            const candNorm = normalizeItemsForDupCheck(candItems);
            if (candNorm && candNorm === incomingNorm) isSameItems = true;
          }
          if (isSameAmount || isSameItems) {
            matches.push({
              id: cand.id,
              voucherNo: cand.returnNo,
              entryDate: cand.entryDate,
              partyTitle: cand.partyTitle,
              amount: candAmount,
              reason: isSameAmount && isSameItems ? 'Same refund amount and line items' : (isSameAmount ? 'Same refund total amount' : 'Identical returned line items')
            });
          }
        }
      }
    } else if (module === 'products') {
      const cleanId = String(id || '').trim();
      const cleanCode = String(code || '').trim().toLowerCase();
      const cleanBarcode = String(barcode || '').trim().toLowerCase();
      const cleanTitle = String(title || titleEng || '').trim().toLowerCase();

      if (dbInstance) {
        const stmt = dbInstance.prepare(`
          SELECT id, code, barcode, titleEng
          FROM products
          WHERE (? = '' OR id != ?)
            AND (
              (? != '' AND LOWER(TRIM(code)) = ?)
              OR (? != '' AND LOWER(TRIM(barcode)) = ?)
              OR (? != '' AND LOWER(TRIM(titleEng)) = ?)
            )
        `);
        const rows = stmt.all(cleanId, cleanId, cleanCode, cleanCode, cleanBarcode, cleanBarcode, cleanTitle, cleanTitle);
        for (const row of rows) {
          let reason = '';
          if (cleanCode && row.code && row.code.toLowerCase().trim() === cleanCode) {
            reason = `Product code '${row.code}' is already used by '${row.titleEng}'`;
          } else if (cleanBarcode && row.barcode && row.barcode.toLowerCase().trim() === cleanBarcode) {
            reason = `Barcode '${row.barcode}' is already assigned to '${row.titleEng}'`;
          } else if (cleanTitle && row.titleEng && row.titleEng.toLowerCase().trim() === cleanTitle) {
            reason = `A product with title '${row.titleEng}' already exists (Code: ${row.code})`;
          }

          matches.push({
            id: row.id,
            code: row.code,
            barcode: row.barcode,
            title: row.titleEng,
            reason
          });
        }
      } else if (isJsonFallback) {
        const prodList = Array.isArray(jsonData.products) ? jsonData.products : [];
        for (const pr of prodList) {
          if (cleanId && String(pr.id || '') === cleanId) continue;
          const prCode = String(pr.code || '').trim().toLowerCase();
          const prBarcode = String(pr.barcode || '').trim().toLowerCase();
          const prTitle = String(pr.titleEng || pr.title || '').trim().toLowerCase();

          let reason = '';
          if (cleanCode && prCode && prCode === cleanCode) {
            reason = `Product code '${pr.code}' is already used by '${pr.titleEng}'`;
          } else if (cleanBarcode && prBarcode && prBarcode === cleanBarcode) {
            reason = `Barcode '${pr.barcode}' is already assigned to '${pr.titleEng}'`;
          } else if (cleanTitle && prTitle && prTitle === cleanTitle) {
            reason = `A product with title '${pr.titleEng}' already exists (Code: ${pr.code})`;
          }

          if (reason) {
            matches.push({
              id: pr.id,
              code: pr.code,
              barcode: pr.barcode,
              title: pr.titleEng,
              reason
            });
          }
        }
      }
    }
  } catch (err) {
    console.error('checkDuplicate error:', err);
  }

  return { duplicate: matches.length > 0, matches };
}

module.exports = {
  initDatabase,
  closeDatabase,
  getDbInstance: () => dbInstance,
  isJsonFallbackMode: () => isJsonFallback,
  getJsonData: () => jsonData,
  checkpoint,
  getAllData,
  getReportsMasterData,

  // Units
  getAllUnits,
  saveUnit,
  deleteUnit,

  // Product Types
  getAllProductTypes,
  saveProductType,
  deleteProductType,

  // Product Categories & Sub-Categories
  getAllProductCategories,
  saveProductCategory,
  deleteProductCategory,
  getSubCategoriesByCategory,
  saveProductSubCategory,
  deleteProductSubCategory,

  // Products
  getAllProducts,
  getProductById,
  getProductByCode,
  getNextProductCode,
  saveProduct,
  deleteProduct,
  updateProductPrices,
  getProductsWithPriceUpdates,

  // Purchases
  getAllPurchases,
  getPurchaseById,
  getNextPurchaseVoucherNo,
  savePurchase,
  deletePurchase,

  // Sales
  getAllSales,
  getSaleById,
  getNextSaleVoucherNo,
  saveSale,
  deleteSale,

  // Sales Returns
  getAllSaleReturns,
  getSaleReturnById,
  getNextSaleReturnNo,
  saveSaleReturn,
  deleteSaleReturn,

  // General Info Module (Company, Provinces, Areas, Party Types, Parties)
  getCompanyInfo: generalInfoDb.getCompanyInfo,
  saveCompanyInfo: generalInfoDb.saveCompanyInfo,
  getProvinces: generalInfoDb.getProvinces,
  addProvince: generalInfoDb.addProvince,
  updateProvince: generalInfoDb.updateProvince,
  deleteProvince: generalInfoDb.deleteProvince,
  getAreas: generalInfoDb.getAreas,
  addArea: generalInfoDb.addArea,
  updateArea: generalInfoDb.updateArea,
  deleteArea: generalInfoDb.deleteArea,
  getPartyTypes: generalInfoDb.getPartyTypes,
  addPartyType: generalInfoDb.addPartyType,
  updatePartyType: generalInfoDb.updatePartyType,
  deletePartyType: generalInfoDb.deletePartyType,
  getParties: generalInfoDb.getParties,
  addParty: generalInfoDb.addParty,
  updateParty: generalInfoDb.updateParty,
  deleteParty: generalInfoDb.deleteParty,
  updatePartyBalance: generalInfoDb.updatePartyBalance,
  getAllGeneralInfo: generalInfoDb.getAllGeneralInfo,

  // Accounts Module (Cash Receipt Voucher, Cash Payment Voucher, Party Ledgers)
  getAccountsNextVoucherNo: accountsDb.getNextVoucherNo,
  getAccountsVouchers: accountsDb.getAllVouchers,
  getAccountsVoucherById: accountsDb.getVoucherById,
  saveAccountsVoucher: accountsDb.saveVoucher,
  deleteAccountsVoucher: accountsDb.deleteVoucher,
  getPartyLedger: accountsDb.getPartyLedger,

  // Trade Features: Expenses, Estimates, Claims, Day-End Closing & Chart of Accounts
  getNextExpenseVoucherNo: tradeFeaturesDb.getNextExpenseVoucherNo,
  getAllExpenses: tradeFeaturesDb.getAllExpenses,
  saveExpense: tradeFeaturesDb.saveExpense,
  deleteExpense: tradeFeaturesDb.deleteExpense,
  getChartOfAccounts: tradeFeaturesDb.getChartOfAccounts,
  getNextEstimateNo: tradeFeaturesDb.getNextEstimateNo,
  getAllEstimates: tradeFeaturesDb.getAllEstimates,
  getEstimateById: tradeFeaturesDb.getEstimateById,
  saveEstimate: tradeFeaturesDb.saveEstimate,
  deleteEstimate: tradeFeaturesDb.deleteEstimate,
  getNextClaimNo: tradeFeaturesDb.getNextClaimNo,
  getAllClaims: tradeFeaturesDb.getAllClaims,
  saveClaim: tradeFeaturesDb.saveClaim,
  deleteClaim: tradeFeaturesDb.deleteClaim,
  getDailyClosingSummary: tradeFeaturesDb.getDailyClosingSummary,
  getAllDayEndClosings: tradeFeaturesDb.getAllDayEndClosings,
  saveDayEndClosing: tradeFeaturesDb.saveDayEndClosing,

  // Settings & System Maintenance
  getAppSettings,
  saveAppSettings,
  getAppPin,
  setAppPin,
  getDbStats,
  backupDatabase,
  restoreDatabase,
  optimizeDatabase,
  exportAllDatabaseJson,
  clearAllLedgers,

  // Duplicate Check
  checkDuplicate
};
