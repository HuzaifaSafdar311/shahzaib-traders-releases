const { BrowserWindow, net } = require('electron');
const {
  createSupabaseClient,
  getDesktopAdminCredentials,
  getSupabaseConfig,
  getSupabaseConfigStatus,
} = require('./supabase-client');
const path = require('path');

function timestampIsNewer(candidate, current) {
  const candidateTime = Date.parse(candidate || '');
  const currentTime = Date.parse(current || '');
  if (Number.isFinite(candidateTime) && Number.isFinite(currentTime)) {
    return candidateTime > currentTime;
  }
  return String(candidate || '') > String(current || '');
}

function camelizeColumn(name) {
  return String(name).replace(/_([a-z])/g, (_match, letter) => letter.toUpperCase());
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replace(/"/g, '""')}"`;
}

class CloudSync {
  constructor(db, app, envPath, defaultConfigPath) {
    this.db = db;
    this.app = app;
    this.envPath = envPath;
    this.defaultConfigPath = defaultConfigPath;
    this.settingsPath = path.join(app.getPath('userData'), 'settings.json');
    try {
      this.supabaseConfigStatus = getSupabaseConfigStatus(
        envPath,
        this.settingsPath,
        this.defaultConfigPath,
      );
    } catch (error) {
      this.supabaseConfigStatus = { configured: false, message: error.message };
    }
    this.supabase = null;
    this.supabaseAuthenticated = false;
    this.lastSupabaseInitError = null;
    this.syncInterval = null;
    this.connectivityInterval = null;
    this.initialSyncTimer = null;
    this.changeSyncTimer = null;
    this.realtimeChannel = null;
    this.realtimeRefreshTimer = null;
    this.pendingRealtimeRows = new Map();
    this.isSyncing = false;
    this.isFullResyncing = false;
    this.fullSyncCompleted = false;
    this.wasOnline = null;
    this.isOnlineState = true;
    this.batchSize = 50;
    this.maxRetryDelayMs = 5 * 60 * 1000;
    this.supabaseConfigured = this.supabaseConfigStatus.configured;
  }

  getAdminCredentials() {
    try {
      const credentials = getDesktopAdminCredentials(this.settingsPath);
      return credentials.email && credentials.password ? credentials : null;
    } catch (error) {
      console.error('[CloudSync] Could not read desktop admin credentials:', error.message);
      return null;
    }
  }

  isOnline() {
    try {
      return net.isOnline();
    } catch (_) {
      return false;
    }
  }

  async checkConnectivity() {
    if (this.isOnline()) {
      this.isOnlineState = true;
      return true;
    }

    const configStatus = getSupabaseConfigStatus(
      this.envPath,
      this.settingsPath,
      this.defaultConfigPath,
    );
    if (!configStatus.configured) {
      this.isOnlineState = false;
      return false;
    }

    try {
      const { url, anonKey } = getSupabaseConfig(
        this.envPath,
        this.settingsPath,
        this.defaultConfigPath,
      );
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`${url}/auth/v1/health`, {
        signal: controller.signal,
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
      });
      clearTimeout(timeout);
      this.isOnlineState = response.ok;
      return response.ok;
    } catch (_) {
      this.isOnlineState = false;
      return false;
    }
  }

  getDbInstance() {
    return this.db.getDbInstance
      ? this.db.getDbInstance()
      : this.db.dbInstance;
  }

  isJsonFallback() {
    return this.db.isJsonFallbackMode
      ? this.db.isJsonFallbackMode()
      : Boolean(this.db.isJsonFallback);
  }

  notifyRemoteChange(tables) {
    const changedTables = [...new Set(tables)];
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send('cloud-sync:remote-change', {
          tables: changedTables,
          receivedAt: new Date().toISOString(),
        });
      }
    }
  }

  startRealtimeSubscriptions() {
    if (!this.supabase || this.realtimeChannel) return;
    const tables = [
      'accounts',
      'ledger_entries',
      'cpv',
      'crv',
      'sales',
      'purchases',
      'sales_returns',
      'products',
    ];
    let channel = this.supabase.channel('desktop-shared-data');
    for (const table of tables) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload) => this.queueRealtimeChange(table, payload),
      );
    }
    this.realtimeChannel = channel;
    channel.subscribe((status, error) => {
      if (error) {
        console.error('[CloudSync] Realtime subscription error:', error.message || error);
      }
      if (status === 'SUBSCRIBED') {
        console.info('[CloudSync] Realtime subscriptions are active.');
      }
    });
  }

  stopRealtimeSubscriptions() {
    if (this.realtimeRefreshTimer) clearTimeout(this.realtimeRefreshTimer);
    this.realtimeRefreshTimer = null;
    this.pendingRealtimeRows.clear();
    const channel = this.realtimeChannel;
    this.realtimeChannel = null;
    if (channel && this.supabase) {
      void this.supabase.removeChannel(channel).catch((error) => {
        console.error('[CloudSync] Failed to remove Realtime channel:', error.message);
      });
    }
  }

  queueRealtimeChange(table, payload) {
    const row = payload?.new && Object.keys(payload.new).length
      ? payload.new
      : payload?.old;
    const id = row?.id ? String(row.id) : `${table}:refresh`;
    if (!this.pendingRealtimeRows.has(table)) {
      this.pendingRealtimeRows.set(table, new Map());
    }
    this.pendingRealtimeRows.get(table).set(id, row || null);
    if (this.realtimeRefreshTimer) clearTimeout(this.realtimeRefreshTimer);
    this.realtimeRefreshTimer = setTimeout(() => {
      this.realtimeRefreshTimer = null;
      void this.applyRealtimeChanges();
    }, 250);
  }

  async applyRealtimeChanges() {
    const changes = this.pendingRealtimeRows;
    this.pendingRealtimeRows = new Map();
    const changedTables = [];
    for (const [table, rows] of changes) {
      try {
        if (table === 'products') {
          await this.pullProductsFromSupabase();
        } else {
          for (const row of rows.values()) {
            if (!row?.id) {
              if (table === 'sales' || table === 'purchases' || table === 'sales_returns') {
                await this.pullTransactionTable(table);
              } else {
                await this.pullAdminTable(table);
              }
              continue;
            }
            if (table === 'accounts' || table === 'ledger_entries' || table === 'cpv' || table === 'crv') {
              await this.applyRemoteAdminRow(table, row);
              if (row.updated_at) {
                const cursor = this.getPullCursor(table);
                if (timestampIsNewer(row.updated_at, cursor)) {
                  this.setPullCursor(table, row.updated_at);
                }
              }
            } else {
              await this.applyRemoteTransactionRow(table, row);
            }
          }
        }
        changedTables.push(table);
      } catch (error) {
        console.error(`[CloudSync] Failed to apply Realtime ${table} change:`, error.message);
      }
    }
    if (changedTables.length) this.notifyRemoteChange(changedTables);
  }

  addToOutbox(productId, operation, updatedAt = new Date().toISOString()) {
    try {
      if (this.isJsonFallback()) return;

      this.getDbInstance().prepare(`
        INSERT INTO sync_queue (
          product_id,
          op,
          created_at,
          updated_at,
          attempts,
          next_retry_at,
          last_error
        )
        VALUES (?, ?, datetime('now'), ?, 0, NULL, NULL)
        ON CONFLICT(product_id) DO UPDATE SET
          op = excluded.op,
          created_at = datetime('now'),
          updated_at = excluded.updated_at,
          attempts = 0,
          next_retry_at = NULL,
          last_error = NULL
      `).run(String(productId), operation, updatedAt);

      this.updatePendingCount();
      this.updateSyncStatus('sync_state', 'Pending');
      this.scheduleImmediateSync();
    } catch (error) {
      console.error('[CloudSync] Failed to queue local change:', error.message);
    }
  }

  scheduleImmediateSync() {
    if (!this.supabaseConfigured || !this.isOnlineState) return;
    if (this.changeSyncTimer) clearTimeout(this.changeSyncTimer);

    this.changeSyncTimer = setTimeout(() => {
      this.changeSyncTimer = null;
      void this.processOutbox();
    }, 250);
  }

  updateSyncStatus(key, value) {
    try {
      if (this.isJsonFallback()) return;
      this.getDbInstance().prepare(`
        INSERT OR REPLACE INTO sync_status (key, value, updated_at)
        VALUES (?, ?, datetime('now'))
      `).run(key, String(value));
    } catch (error) {
      console.error('[CloudSync] Failed to update sync status:', error.message);
    }
  }

  getPendingCount() {
    try {
      if (this.isJsonFallback()) return 0;
      return Number(
        this.getDbInstance().prepare(`
          SELECT COUNT(*) AS count
          FROM sync_queue
        `).get()?.count || 0,
      );
    } catch (error) {
      console.error('[CloudSync] Failed to read pending changes:', error.message);
      return 0;
    }
  }

  updatePendingCount() {
    this.updateSyncStatus('pending_count', this.getPendingCount());
  }

  getSyncStatus() {
    const pendingCount = this.getPendingCount();
    let lastSyncTime = null;
    let lastSyncSuccess = null;
    let state = 'Offline';

    try {
      if (!this.isJsonFallback()) {
        const rows = this.getDbInstance().prepare(`
          SELECT key, value
          FROM sync_status
          WHERE key IN ('last_sync_time', 'last_sync_success', 'sync_state')
        `).all();
        const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
        lastSyncTime = values.last_sync_time || null;
        lastSyncSuccess = values.last_sync_success || null;
        state = values.sync_state || 'Pending';
      }
    } catch (error) {
      console.error('[CloudSync] Failed to read sync status:', error.message);
    }

    if (!this.isOnlineState) {
      state = 'Offline';
    } else if (this.isSyncing) {
      state = 'Syncing';
    } else if (pendingCount > 0) {
      state = 'Pending';
    } else if (state !== 'Offline') {
      state = 'Synced';
    }

    return {
      enabled: this.supabaseConfigured,
      message: this.supabaseConfigStatus.message || (
        this.getAdminCredentials()
          ? null
          : 'Enter desktop admin credentials in Settings'
      ),
      state,
      pending_count: pendingCount,
      last_sync_time: lastSyncTime,
      last_sync_success: lastSyncSuccess,
    };
  }

  async initSupabase() {
    this.lastSupabaseInitError = null;
    if (!this.supabaseConfigured || !this.isOnlineState) return false;

    try {
      this.supabase = createSupabaseClient(
        {},
        this.envPath,
        this.settingsPath,
        this.defaultConfigPath,
      );
      const credentials = this.getAdminCredentials();
      if (!credentials || !credentials.email || !credentials.password) {
        this.supabase = null;
        this.supabaseAuthenticated = false;
        console.warn('[CloudSync] Desktop admin credentials are not configured.');
        return false;
      }
      const { error } = await this.supabase.auth.signInWithPassword(credentials);
      if (error) throw error;
      this.supabaseAuthenticated = true;
      this.startRealtimeSubscriptions();
      return true;
    } catch (error) {
      this.lastSupabaseInitError = error;
      console.error('[CloudSync] Sync initialization failed:', error.message);
      this.supabase = null;
      this.supabaseAuthenticated = false;
      return false;
    }
  }

  refreshSupabaseConfig() {
    this.stopRealtimeSubscriptions();
    this.supabaseConfigStatus = getSupabaseConfigStatus(
      this.envPath,
      this.settingsPath,
      this.defaultConfigPath,
    );
    this.supabaseConfigured = this.supabaseConfigStatus.configured;
    this.supabase = null;
    this.supabaseAuthenticated = false;
    this.fullSyncCompleted = false;

    if (this.supabaseConfigured) {
      this.isOnlineState = this.isOnline();
      this.startSync(60000);
    } else {
      this.stopSync();
      this.updateSyncStatus('sync_state', 'Offline');
    }

    return this.supabaseConfigStatus;
  }

  async testConnection() {
    let status;
    try {
      status = getSupabaseConfigStatus(
        this.envPath,
        this.settingsPath,
        this.defaultConfigPath,
      );
    } catch (error) {
      return { success: false, message: error.message };
    }
    if (!status.configured) {
      return {
        success: false,
        message: 'Open Settings to add Supabase URL and key',
        needsConfiguration: true,
      };
    }

    this.supabaseConfigStatus = status;
    this.supabaseConfigured = true;
    if (!await this.checkConnectivity()) {
      return {
        success: false,
        message: 'Could not reach Supabase. Check the internet connection and project URL.',
      };
    }

    try {
      const connected = await this.initSupabase();
      if (!connected) {
        const credentials = this.getAdminCredentials();
        return {
          success: false,
          message: credentials
            ? this.lastSupabaseInitError
              ? `Supabase sign-in failed: ${this.lastSupabaseInitError.message}`
              : 'Could not sign in. Check the saved credentials and Supabase project settings.'
            : 'Enter desktop admin credentials in Settings.',
        };
      }
      const { error } = await this.supabase.from('products').select('id').limit(1);
      if (error) {
        return {
          success: false,
          message: this.getConnectionErrorMessage(error),
        };
      }
      return { success: true, message: 'Supabase connection successful; products table is accessible.' };
    } catch (error) {
      return {
        success: false,
        message: this.getConnectionErrorMessage(error),
      };
    }
  }

  getConnectionErrorMessage(error) {
    const details = error.message || String(error);
    const code = error.code || '';
    const status = Number(error.status || error.statusCode || 0);

    if (['PGRST205', 'PGRST204', '42P01'].includes(code)) {
      return `Table missing: ${details}`;
    }
    if (code === '42501' || status === 403) {
      return `RLS blocked: ${details}`;
    }
    if (status === 401 || ['PGRST301', 'PGRST302'].includes(code)) {
      return `Key wrong: ${details}`;
    }
    if (!status || status === 404 || error.name === 'TypeError') {
      return `URL wrong or unreachable: ${details}`;
    }
    return details;
  }

  enqueueUnsyncedProducts() {
    try {
      if (this.isJsonFallback()) return;
      const products = this.getDbInstance().prepare(`
        SELECT id, updatedAt
        FROM products
        WHERE synced = 0
      `).all();

      for (const product of products) {
        this.addToOutbox(product.id, 'upsert', product.updatedAt);
      }
    } catch (error) {
      console.error('[CloudSync] Failed to queue unsynced products:', error.message);
    }
  }

  getProductPayload(productId) {
    const product = this.getDbInstance().prepare(`
      SELECT
        id,
        titleEng AS name,
        titleUrdu AS urdu_title,
        barcode,
        categoryName AS category,
        retailPrice AS selling_price,
        wholesalePrice AS wholesale_price,
        stockQty AS stock_qty,
        unitName AS unit,
        minStock AS min_stock,
        updatedAt AS updated_at
      FROM products
      WHERE id = ? OR code = ?
    `).get(productId, productId);

    if (!product) return null;
    return {
      id: product.id,
      name: product.name || '',
      urdu_title: product.urdu_title || '',
      barcode: product.barcode || '',
      category: product.category || '',
      selling_price: Number(product.selling_price) || 0,
      wholesale_price: product.wholesale_price == null
        ? null
        : Number(product.wholesale_price) || 0,
      stock_qty: Number(product.stock_qty) || 0,
      unit: product.unit || 'Piece',
      min_stock: Number(product.min_stock) || 0,
      updated_at: product.updated_at || new Date().toISOString(),
    };
  }

  getAdminLocalPayload(resource, recordId, updatedAt) {
    const database = this.getDbInstance();
    const updatedBy = this.getAdminCredentials()?.email || '';
    if (resource === 'accounts') {
      const row = database.prepare('SELECT * FROM parties WHERE id = ?').get(recordId);
      if (!row) return null;
      return {
        id: row.id,
        name: row.name || '',
        party_type_id: row.partyTypeId || '',
        party_type_name: row.partyTypeName || '',
        contact_person: row.contactPerson || '',
        phone: row.phone || '',
        email: row.email || '',
        province_id: row.provinceId || '',
        province_name: row.provinceName || '',
        area_id: row.areaId || '',
        area_name: row.areaName || '',
        city: row.city || '',
        address: row.address || '',
        ntn: row.ntn || '',
        opening_balance: Number(row.openingBalance) || 0,
        current_balance: Number(row.currentBalance) || 0,
        status: row.status || 'Active',
        created_at: row.createdAt,
        updated_at: updatedAt || row.updatedAt || row.createdAt,
        deleted: Boolean(row.deleted),
        updated_by: updatedBy,
      };
    }

    if (resource === 'cpv' || resource === 'crv') {
      const row = database.prepare(
        'SELECT * FROM accounts_vouchers WHERE id = ?',
      ).get(recordId);
      if (!row) return null;
      const tableType = resource.toUpperCase();
      if (row.voucherType !== tableType) return null;
      return {
        id: row.id,
        voucher_type: row.voucherType,
        voucher_no: row.voucherNo,
        manual_no: row.manualNo || '',
        entry_date: row.entryDate,
        party_id: row.partyId,
        party_title: row.partyTitle,
        party_type: row.partyType || '',
        phone: row.phone || '',
        area_name: row.areaName || '',
        city: row.city || '',
        previous_balance: Number(row.previousBalance) || 0,
        amount: Number(row.amount) || 0,
        discount: Number(row.discount) || 0,
        net_amount: Number(row.netAmount) || 0,
        new_balance: Number(row.newBalance) || 0,
        payment_mode: row.paymentMode || 'Cash',
        account_title: row.accountTitle || 'Main Cash Account',
        cheque_or_ref_no: row.chequeOrRefNo || '',
        remarks: row.remarks || '',
        created_at: row.createdAt,
        updated_at: updatedAt || row.updatedAt || row.createdAt,
        deleted: Boolean(row.deleted),
        updated_by: updatedBy,
      };
    }

    if (resource === 'ledger') {
      const parties = database.prepare('SELECT id FROM parties').all();
      for (const party of parties) {
        const ledger = this.db.getPartyLedger(party.id);
        const entry = ledger.entries.find((item) => String(item.id) === recordId);
        if (!entry) continue;
        return {
          id: String(entry.id),
          account_id: String(party.id),
          entry_date: entry.date,
          voucher_no: entry.voucherNo || '',
          entry_type: entry.type || '',
          description: entry.description || '',
          debit: Number(entry.debit) || 0,
          credit: Number(entry.credit) || 0,
          balance: Number(entry.balance) || 0,
          created_at: entry.createdAt || entry.date,
          updated_at: updatedAt || entry.createdAt || entry.date,
          deleted: false,
          updated_by: updatedBy,
        };
      }
      return null;
    }

    throw new Error(`Unsupported admin sync resource: ${resource}`);
  }

  async syncAdminRecord(item, resource, recordId) {
    if (resource === 'ledger') {
      if (await this.syncSharedTransaction(item, recordId)) return;
      const voucher = this.getDbInstance().prepare(
        'SELECT id FROM accounts_vouchers WHERE id = ?',
      ).get(recordId);
      if (voucher) return;
      const entry = this.getAdminLocalPayload('ledger', recordId, item.updated_at);
      if (!entry) return;
      const { error } = await this.supabase.rpc(
        'upsert_shared_ledger_entry',
        { p_entry: entry },
      );
      if (error) throw error;
      return;
    }

    const table = resource === 'accounts' ? 'accounts' : resource;
    const { data: existing, error: selectError } = await this.supabase
      .from(table)
      .select('*')
      .eq('id', recordId)
      .maybeSingle();
    if (selectError) throw selectError;

    let payload = this.getAdminLocalPayload(resource, recordId, item.updated_at);
    if (item.op === 'delete' || !payload) {
      if (!existing) return;
      payload = {
        ...existing,
        updated_at: item.updated_at || new Date().toISOString(),
        deleted: true,
        updated_by: this.getAdminCredentials()?.email || '',
      };
    }
    if (
      existing?.updated_at &&
      payload.updated_at &&
      timestampIsNewer(existing.updated_at, payload.updated_at)
    ) {
      return;
    }

    if (resource === 'accounts') {
      const { error } = await this.supabase.rpc('save_shared_account', {
        p_payload: payload,
        p_expected_updated_at: existing?.updated_at || null,
      });
      if (error) throw error;
      return;
    }

    if (resource === 'cpv' || resource === 'crv') {
      if (payload.deleted) {
        if (!existing) return;
        const { error } = await this.supabase.rpc('delete_shared_voucher', {
          p_voucher_type: resource.toUpperCase(),
          p_id: recordId,
          p_expected_updated_at: existing.updated_at || null,
        });
        if (error) throw error;
      } else {
        const { error } = await this.supabase.rpc('save_shared_voucher', {
          p_voucher_type: resource.toUpperCase(),
          p_payload: payload,
          p_expected_updated_at: existing?.updated_at || null,
        });
        if (error) throw error;
      }
      return;
    }

    throw new Error(`Unsupported admin sync resource: ${resource}`);
  }

  getLocalTransaction(recordId) {
    const db = this.getDbInstance();
    for (const transaction of [
      { kind: 'sale', table: 'sales', itemsTable: 'sale_items', foreignKey: 'saleId' },
      { kind: 'purchase', table: 'purchases', itemsTable: 'purchase_items', foreignKey: 'purchaseId' },
      { kind: 'return', table: 'sales_returns', itemsTable: 'sale_return_items', foreignKey: 'returnId' },
    ]) {
      const row = db.prepare(
        `SELECT * FROM ${quoteIdentifier(transaction.table)} WHERE id = ?`,
      ).get(recordId);
      if (row) return { ...transaction, row };
    }
    return null;
  }

  async syncSharedTransaction(item, recordId) {
    const local = this.getLocalTransaction(recordId);
    let table = local?.table;
    let existing = null;
    if (table) {
      const { data, error } = await this.supabase
        .from(table)
        .select('*')
        .eq('id', recordId)
        .maybeSingle();
      if (error) throw error;
      existing = data;
    } else {
      for (const candidate of ['sales', 'purchases', 'sales_returns']) {
        const { data, error } = await this.supabase
          .from(candidate)
          .select('*')
          .eq('id', recordId)
          .maybeSingle();
        if (error) throw error;
        if (data) {
          table = candidate;
          existing = data;
          break;
        }
      }
    }
    if (!table || (!local && !existing)) return false;

    const localUpdatedAt = local?.row.updatedAt || item.updated_at || '';
    if (existing?.updated_at && localUpdatedAt &&
        timestampIsNewer(existing.updated_at, localUpdatedAt)) {
      return true;
    }

    const payload = {
      ...(local ? local.row : existing),
      id: recordId,
      updated_at: localUpdatedAt || existing?.updated_at || new Date().toISOString(),
      deleted: local
        ? Boolean(local.row.deleted) || item.op === 'delete'
        : true,
    };
    let items = null;
    if (local && !payload.deleted) {
      items = this.getDbInstance().prepare(
        `SELECT * FROM ${quoteIdentifier(local.itemsTable)} WHERE ${quoteIdentifier(local.foreignKey)} = ?`,
      ).all(recordId);
    }

    const { error } = await this.supabase.rpc('save_shared_transaction', {
      p_kind: local?.kind || this.kindForTransactionTable(table),
      p_payload: payload,
      p_items: items,
      p_expected_updated_at: existing?.updated_at || null,
      p_deleted: payload.deleted,
      p_sync_stock: false,
    });
    if (error) throw error;
    return true;
  }

  kindForTransactionTable(table) {
    if (table === 'sales') return 'sale';
    if (table === 'purchases') return 'purchase';
    return 'return';
  }

  getPullCursor(table) {
    const row = this.getDbInstance().prepare(
      'SELECT last_pulled_at FROM sync_state WHERE table_name = ?',
    ).get(table);
    return row?.last_pulled_at || '1970-01-01T00:00:00.000Z';
  }

  setPullCursor(table, timestamp) {
    this.getDbInstance().prepare(`
      INSERT INTO sync_state (table_name, last_pulled_at)
      VALUES (?, ?)
      ON CONFLICT(table_name) DO UPDATE SET last_pulled_at = excluded.last_pulled_at
    `).run(table, timestamp);
  }

  async pullAdminTable(table) {
    const cursor = this.getPullCursor(table);
    let offset = 0;
    let latest = cursor;
    const pageSize = 500;
    while (true) {
      const { data: rows, error } = await this.supabase
        .from(table)
        .select('*')
        .gt('updated_at', cursor)
        .order('updated_at')
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      for (const row of rows) {
        await this.applyRemoteAdminRow(table, row);
        if (row.updated_at > latest) latest = row.updated_at;
      }
      if (rows.length < pageSize) break;
      offset += rows.length;
    }
    if (latest !== cursor) this.setPullCursor(table, latest);
    return latest;
  }

  async applyRemoteAdminRow(table, row) {
    const db = this.getDbInstance();
    const updatedAt = row.updated_at || row.created_at || new Date().toISOString();
    if (table !== 'accounts') {
      return this.applyRemoteVoucherOrLedgerRow(table, row);
    }
    db.prepare(`
      INSERT INTO sync_state (table_name, last_pulled_at)
      VALUES ('__applying_remote', '1')
      ON CONFLICT(table_name) DO UPDATE SET last_pulled_at = '1'
    `).run();
    try {
      if (table === 'accounts') {
        const current = db.prepare('SELECT updatedAt FROM parties WHERE id = ?').get(row.id);
        if (current?.updatedAt && timestampIsNewer(current.updatedAt, updatedAt)) return;
        db.prepare(`
          INSERT INTO parties (
            id, name, partyTypeId, partyTypeName, contactPerson, phone, email,
            provinceId, provinceName, areaId, areaName, city, address, ntn,
            openingBalance, currentBalance, status, createdAt, updatedAt, deleted, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name, partyTypeId = excluded.partyTypeId,
            partyTypeName = excluded.partyTypeName, contactPerson = excluded.contactPerson,
            phone = excluded.phone, email = excluded.email, provinceId = excluded.provinceId,
            provinceName = excluded.provinceName, areaId = excluded.areaId,
            areaName = excluded.areaName, city = excluded.city, address = excluded.address,
            ntn = excluded.ntn, openingBalance = excluded.openingBalance,
            currentBalance = excluded.currentBalance, status = excluded.status,
            createdAt = excluded.createdAt, updatedAt = excluded.updatedAt,
            deleted = excluded.deleted, updated_by = excluded.updated_by
        `).run(
          row.id, row.name || '', row.party_type_id || '', row.party_type_name || '',
          row.contact_person || '', row.phone || '', row.email || '',
          row.province_id || '', row.province_name || '', row.area_id || '',
          row.area_name || '', row.city || '', row.address || '', row.ntn || '',
          Number(row.opening_balance) || 0, Number(row.current_balance) || 0,
          row.status || 'Active', row.created_at || updatedAt, updatedAt,
          row.deleted ? 1 : 0, row.updated_by || '',
        );
        this.clearAdminQueueEntry('accounts', row.id);
        return;
      }
    } finally {
      db.prepare("DELETE FROM sync_state WHERE table_name = '__applying_remote'").run();
    }
  }

  async applyRemoteTransactionRow(table, row) {
        const config = {
          sales: { itemsTable: 'sale_items', foreignKey: 'saleId' },
          purchases: { itemsTable: 'purchase_items', foreignKey: 'purchaseId' },
          sales_returns: { itemsTable: 'sale_return_items', foreignKey: 'returnId' },
        }[table];
        if (!config || !row?.id) return;

        const db = this.getDbInstance();
        const existing = db.prepare(
          `SELECT updatedAt FROM ${quoteIdentifier(table)} WHERE id = ?`,
        ).get(row.id);
        const updatedAt = row.updated_at || row.updatedAt || row.created_at || row.createdAt || '';
        if (existing?.updatedAt && timestampIsNewer(existing.updatedAt, updatedAt)) return;
        const queued = db.prepare(
          'SELECT updated_at FROM sync_queue WHERE product_id = ?',
        ).get(`@ledger:${row.id}`);
        if (queued?.updated_at && timestampIsNewer(queued.updated_at, updatedAt)) return;

        const { data: itemRows, error: itemError } = await this.supabase
          .from(config.itemsTable)
          .select('*')
          .eq(config.foreignKey, row.id);
        if (itemError) throw itemError;

        db.prepare(`
          INSERT INTO sync_state (table_name, last_pulled_at)
          VALUES ('__applying_remote', '1')
          ON CONFLICT(table_name) DO UPDATE SET last_pulled_at = '1'
        `).run();
        try {
          db.exec('BEGIN TRANSACTION;');
          try {
            const localHeader = this.mapRemoteRow(table, row);
            if (updatedAt) localHeader.updatedAt = updatedAt;
            if (!localHeader.createdAt) {
              localHeader.createdAt = updatedAt || new Date().toISOString();
            }
            localHeader.deleted = row.deleted ? 1 : 0;
            localHeader.itemsJson = JSON.stringify(itemRows || []);
            this.upsertLocalRow(table, localHeader);

            const localItemRows = (itemRows || []).map((item) => this.mapRemoteRow(
              config.itemsTable,
              item,
            ));
            this.replaceLocalItems(
              config.itemsTable,
              config.foreignKey,
              row.id,
              localItemRows,
            );
            this.clearAdminQueueEntry('ledger', row.id);
            db.exec('COMMIT;');
          } catch (error) {
            db.exec('ROLLBACK;');
            throw error;
          }
        } finally {
          db.prepare("DELETE FROM sync_state WHERE table_name = '__applying_remote'").run();
        }
      }

      mapRemoteRow(table, row) {
        const db = this.getDbInstance();
        const columns = db.prepare(
          `PRAGMA table_info(${quoteIdentifier(table)})`,
        ).all().map((column) => column.name);
        const mapped = {};
        for (const [key, value] of Object.entries(row)) {
          const camelKey = camelizeColumn(key);
          const localKey = columns.includes(key)
            ? key
            : columns.includes(camelKey)
              ? camelKey
              : null;
          if (localKey) mapped[localKey] = value;
          if (key === 'deleted' && columns.includes('deleted')) {
            mapped.deleted = value ? 1 : 0;
          }
        }
        return mapped;
      }

      upsertLocalRow(table, row) {
        const db = this.getDbInstance();
        const columns = db.prepare(
          `PRAGMA table_info(${quoteIdentifier(table)})`,
        ).all().map((column) => column.name);
        const usable = Object.keys(row).filter((key) => columns.includes(key));
        if (!usable.includes('id')) throw new Error(`Remote ${table} row has no local id column.`);
        const names = usable.map(quoteIdentifier).join(', ');
        const placeholders = usable.map(() => '?').join(', ');
        const updates = usable.filter((column) => column !== 'id');
        const conflict = updates.length
          ? `DO UPDATE SET ${updates.map((column) => `${quoteIdentifier(column)} = excluded.${quoteIdentifier(column)}`).join(', ')}`
          : 'DO NOTHING';
        db.prepare(`
          INSERT INTO ${quoteIdentifier(table)} (${names})
          VALUES (${placeholders})
          ON CONFLICT(id) ${conflict}
        `).run(...usable.map((column) => row[column]));
      }

      replaceLocalItems(table, foreignKey, transactionId, rows) {
        const db = this.getDbInstance();
        const localColumns = db.prepare(
          `PRAGMA table_info(${quoteIdentifier(table)})`,
        ).all().map((column) => column.name);
        db.prepare(`DELETE FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(foreignKey)} = ?`)
          .run(transactionId);
        for (const row of rows) {
          const values = { ...row, [foreignKey]: transactionId };
          const usable = Object.keys(values).filter((key) => localColumns.includes(key));
          if (!usable.includes('id')) continue;
          const names = usable.map(quoteIdentifier).join(', ');
          const placeholders = usable.map(() => '?').join(', ');
          const updates = usable.filter((column) => column !== 'id');
          const conflict = updates.length
            ? `DO UPDATE SET ${updates.map((column) => `${quoteIdentifier(column)} = excluded.${quoteIdentifier(column)}`).join(', ')}`
            : 'DO NOTHING';
          db.prepare(`
            INSERT INTO ${quoteIdentifier(table)} (${names})
            VALUES (${placeholders})
            ON CONFLICT(id) ${conflict}
          `).run(...usable.map((column) => values[column]));
        }
      }

      async pullTransactionTable(table) {
        if (!this.supabase || this.isJsonFallback()) return 0;
        const cursor = this.getPullCursor(table);
        let offset = 0;
        let latest = cursor;
        let applied = 0;
        const pageSize = 250;
        while (true) {
          const { data: rows, error } = await this.supabase
            .from(table)
            .select('*')
            .gt('updated_at', cursor)
            .order('updated_at')
            .order('id')
            .range(offset, offset + pageSize - 1);
          if (error) throw error;
          for (const row of rows || []) {
            await this.applyRemoteTransactionRow(table, row);
            if (row.updated_at && timestampIsNewer(row.updated_at, latest)) {
              latest = row.updated_at;
            }
            applied += 1;
          }
          if (!rows || rows.length < pageSize) break;
          offset += rows.length;
        }
        if (latest !== cursor) this.setPullCursor(table, latest);
        return applied;
      }

  async applyRemoteVoucherOrLedgerRow(table, row) {
    const db = this.getDbInstance();
    const updatedAt = row.updated_at || row.created_at || new Date().toISOString();
    db.prepare(`
      INSERT INTO sync_state (table_name, last_pulled_at)
      VALUES ('__applying_remote', '1')
      ON CONFLICT(table_name) DO UPDATE SET last_pulled_at = '1'
    `).run();
    try {
      if (table === 'cpv' || table === 'crv') {
        const current = db.prepare(
          'SELECT updatedAt FROM accounts_vouchers WHERE id = ?',
        ).get(row.id);
        if (current?.updatedAt && timestampIsNewer(current.updatedAt, updatedAt)) return;
        db.prepare(`
          INSERT INTO accounts_vouchers (
            id, voucherType, voucherNo, manualNo, entryDate, partyId, partyTitle,
            partyType, phone, areaName, city, previousBalance, amount, discount,
            netAmount, newBalance, paymentMode, accountTitle, chequeOrRefNo, remarks,
            createdAt, updatedAt, deleted, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            voucherType = excluded.voucherType, voucherNo = excluded.voucherNo,
            manualNo = excluded.manualNo, entryDate = excluded.entryDate,
            partyId = excluded.partyId, partyTitle = excluded.partyTitle,
            partyType = excluded.partyType, phone = excluded.phone,
            areaName = excluded.areaName, city = excluded.city,
            previousBalance = excluded.previousBalance, amount = excluded.amount,
            discount = excluded.discount, netAmount = excluded.netAmount,
            newBalance = excluded.newBalance, paymentMode = excluded.paymentMode,
            accountTitle = excluded.accountTitle, chequeOrRefNo = excluded.chequeOrRefNo,
            remarks = excluded.remarks, createdAt = excluded.createdAt,
            updatedAt = excluded.updatedAt, deleted = excluded.deleted,
            updated_by = excluded.updated_by
        `).run(
          row.id, table.toUpperCase(), row.voucher_no, row.manual_no || '',
          row.entry_date, row.party_id, row.party_title, row.party_type || '',
          row.phone || '', row.area_name || '', row.city || '',
          Number(row.previous_balance) || 0, Number(row.amount) || 0,
          Number(row.discount) || 0, Number(row.net_amount) || 0,
          Number(row.new_balance) || 0, row.payment_mode || 'Cash',
          row.account_title || 'Main Cash Account', row.cheque_or_ref_no || '',
          row.remarks || '', row.created_at || updatedAt, updatedAt,
          row.deleted ? 1 : 0, row.updated_by || '',
        );
        if (row.party_id) {
          const ledger = this.db.getPartyLedger(row.party_id);
          db.prepare('UPDATE parties SET currentBalance = ? WHERE id = ?')
            .run(ledger.closingBalance, row.party_id);
        }
        this.clearAdminQueueEntry(table, row.id);
        return;
      }

      if (table === 'ledger_entries') {
        const current = db.prepare(
          'SELECT updated_at FROM admin_ledger_entries WHERE id = ?',
        ).get(row.id);
        if (current?.updated_at && timestampIsNewer(current.updated_at, updatedAt)) return;
        db.prepare(`
          INSERT INTO admin_ledger_entries (
            id, account_id, entry_date, voucher_no, entry_type, description,
            debit, credit, balance, created_at, updated_at, deleted, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            account_id = excluded.account_id, entry_date = excluded.entry_date,
            voucher_no = excluded.voucher_no, entry_type = excluded.entry_type,
            description = excluded.description, debit = excluded.debit,
            credit = excluded.credit, balance = excluded.balance,
            created_at = excluded.created_at, updated_at = excluded.updated_at,
            deleted = excluded.deleted, updated_by = excluded.updated_by
        `).run(
          row.id, row.account_id, row.entry_date, row.voucher_no || '',
          row.entry_type || '', row.description || '', Number(row.debit) || 0,
          Number(row.credit) || 0, Number(row.balance) || 0,
          row.created_at || updatedAt, updatedAt, row.deleted ? 1 : 0,
          row.updated_by || '',
        );
      }
    } finally {
      db.prepare("DELETE FROM sync_state WHERE table_name = '__applying_remote'").run();
    }
  }

  clearAdminQueueEntry(resource, id) {
    this.getDbInstance().prepare(
      'DELETE FROM sync_queue WHERE product_id = ?',
    ).run(`@${resource}:${id}`);
  }

  async pullProductsFromSupabase() {
    if (!this.supabaseConfigured || this.isJsonFallback() || !this.supabase) return 0;
    const db = this.getDbInstance();
    const { data, error } = await this.supabase
      .from('products')
      .select('id, name, urdu_title, barcode, category, selling_price, wholesale_price, stock_qty, unit, min_stock, updated_at');
    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) return 0;

    let applied = 0;
    db.prepare("INSERT OR REPLACE INTO sync_state (table_name, last_pulled_at) VALUES ('__applying_remote', '1')").run();
    try {
      const findExisting = db.prepare('SELECT id, updatedAt FROM products WHERE id = ?');
      const insertStmt = db.prepare(`
        INSERT OR IGNORE INTO products (
          id, code, barcode, categoryName, titleEng, titleUrdu,
          unitName, retailPrice, wholesalePrice, minStock, stockQty,
          createdAt, updatedAt, synced
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      const updateStmt = db.prepare(`
        UPDATE products SET
          barcode = ?, categoryName = ?, titleEng = ?, titleUrdu = ?,
          unitName = ?, retailPrice = ?, wholesalePrice = ?, minStock = ?, stockQty = ?,
          updatedAt = ?, synced = 1
        WHERE id = ?
      `);

      const markSyncedStmt = db.prepare('UPDATE products SET synced = 1 WHERE id = ?');
      const clearQueueStmt = db.prepare('DELETE FROM sync_queue WHERE product_id = ?');

      for (const row of data) {
        if (!row?.id) continue;
        const updatedAt = row.updated_at || new Date().toISOString();
        const existing = findExisting.get(row.id);
        if (!existing) {
          const codeVal = String(row.barcode || row.id).slice(0, 32);
          insertStmt.run(
            row.id, codeVal, row.barcode || '', row.category || '',
            row.name || 'Untitled', row.urdu_title || '',
            row.unit || 'Piece', Number(row.selling_price) || 0,
            Number(row.wholesale_price) || 0, Number(row.min_stock) || 0,
            Number(row.stock_qty) || 0, updatedAt, updatedAt,
          );
          markSyncedStmt.run(row.id);
          clearQueueStmt.run(row.id);
          applied += 1;
        } else if (timestampIsNewer(updatedAt, existing.updatedAt)) {
          updateStmt.run(
            row.barcode || '', row.category || '',
            row.name || 'Untitled', row.urdu_title || '',
            row.unit || 'Piece', Number(row.selling_price) || 0,
            Number(row.wholesale_price) || 0, Number(row.min_stock) || 0,
            Number(row.stock_qty) || 0, updatedAt, row.id,
          );
          markSyncedStmt.run(row.id);
          clearQueueStmt.run(row.id);
          applied += 1;
        }
      }
    } finally {
      db.prepare("DELETE FROM sync_state WHERE table_name = '__applying_remote'").run();
    }
    return applied;
  }

  async pullSeedTablesFromSupabase() {
    if (!this.supabaseConfigured || this.isJsonFallback() || !this.supabase) return 0;
    const db = this.getDbInstance();
    const seedTables = [
      'company_info', 'units', 'product_types', 'product_categories', 'product_sub_categories',
      'provinces', 'areas', 'party_types', 'parties', 'chart_of_accounts',
      'purchases', 'purchase_items', 'sales', 'sale_items',
      'sales_returns', 'sale_return_items', 'estimates', 'estimate_items',
      'expenses', 'claims', 'day_end_closings', 'accounts_vouchers',
    ];
    let totalInserted = 0;

    db.prepare("INSERT OR REPLACE INTO sync_state (table_name, last_pulled_at) VALUES ('__applying_remote', '1')").run();
    try {
      for (const table of seedTables) {
        try {
          const localCols = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
          if (localCols.length === 0) continue;

          const { data, error } = await this.supabase.from(table).select('*');
          if (error || !Array.isArray(data) || data.length === 0) continue;

          const usableCols = localCols.filter((c) => Object.prototype.hasOwnProperty.call(data[0], c));
          if (usableCols.length === 0) continue;

          const colList = usableCols.map((c) => `"${c}"`).join(', ');
          const placeholders = usableCols.map(() => '?').join(', ');
          const stmt = db.prepare(`INSERT OR IGNORE INTO "${table}" (${colList}) VALUES (${placeholders})`);

          for (const row of data) {
            const vals = usableCols.map((c) => (row[c] === undefined ? null : row[c]));
            const info = stmt.run(...vals);
            totalInserted += Number(info?.changes || 0);
          }
        } catch (err) {
          console.warn(`[CloudSync] Seed pull skipped for ${table}:`, err.message);
        }
      }
    } finally {
      db.prepare("DELETE FROM sync_state WHERE table_name = '__applying_remote'").run();
    }
    return totalInserted;
  }

  async pullAdminChanges() {
    if (!this.supabaseConfigured || this.isJsonFallback()) return;
    if (!this.supabaseAuthenticated) {
      const connected = await this.initSupabase();
      if (!connected) return;
    }
    for (const table of ['accounts', 'cpv', 'crv', 'ledger_entries']) {
      await this.pullAdminTable(table);
    }
    for (const table of ['sales', 'purchases', 'sales_returns']) {
      await this.pullTransactionTable(table);
    }
    this.notifyRemoteChange([
      'accounts',
      'ledger_entries',
      'cpv',
      'crv',
      'sales',
      'purchases',
      'sales_returns',
    ]);
  }

  async syncNow() {
    if (this.isSyncing || this.isFullResyncing) {
      return { success: false, message: 'A sync is already in progress.' };
    }
    if (!await this.checkConnectivity()) {
      return { success: false, message: 'Offline. Changes remain queued for retry.' };
    }
    if (!this.supabaseAuthenticated && !await this.initSupabase()) {
      return {
        success: false,
        message: 'Check the Supabase URL, publishable key, and desktop admin credentials in Settings.',
      };
    }
    await this.processOutbox();
    await this.pullAdminChanges();
    await this.pullProductsFromSupabase();
    await this.pullSeedTablesFromSupabase();
    const pending = this.getPendingCount();
    return {
      success: pending === 0,
      message: pending === 0
        ? 'Sync complete.'
        : `Sync attempted; ${pending} changes remain queued for retry.`,
    };
  }

  async syncAllAdminData() {
    if (this.isJsonFallback()) return { successCount: 0, errorCount: 0 };
    const database = this.getDbInstance();
    const parties = database.prepare('SELECT * FROM parties').all();
    const vouchers = database.prepare('SELECT * FROM accounts_vouchers').all();
    let successCount = 0;
    let errorCount = 0;
    const syncOne = async (resource, id, updatedAt) => {
      try {
        await this.syncAdminRecord({
          product_id: `@${resource}:${id}`,
          op: 'upsert',
          updated_at: updatedAt || new Date().toISOString(),
        }, resource, String(id));
        successCount++;
      } catch (error) {
        errorCount++;
        this.addToOutbox(`@${resource}:${id}`, 'upsert', updatedAt);
        console.error(`[CloudSync] Initial ${resource} upload failed (${id}):`, error.message);
      }
    };

    for (const party of parties) {
      await syncOne('accounts', party.id, party.updatedAt || party.createdAt);
      const ledger = this.db.getPartyLedger(party.id);
      for (const entry of ledger.entries) {
        await syncOne('ledger', entry.id, entry.createdAt || entry.date);
      }
    }

    for (const voucher of vouchers) {
      const resource = voucher.voucherType.toLowerCase();
      await syncOne(resource, voucher.id, voucher.updatedAt || voucher.createdAt);
      if (voucher.deleted) {
        await syncOne('ledger', voucher.id, voucher.updatedAt || voucher.createdAt);
      }
    }
    return { successCount, errorCount };
  }

  async processOutbox() {
    if (
      this.isSyncing ||
      this.isFullResyncing ||
      !this.supabaseConfigured ||
      this.isJsonFallback()
    ) {
      return;
    }

    const online = await this.checkConnectivity();
    if (!online) {
      this.updateSyncStatus('sync_state', 'Offline');
      return;
    }

    this.isSyncing = true;
    this.updateSyncStatus('sync_state', 'Syncing');

    try {
      this.enqueueUnsyncedProducts();

      if (!this.supabaseAuthenticated) {
        const connected = await this.initSupabase();
        if (!connected) {
          this.updateSyncStatus('sync_state', 'Offline');
          this.updateSyncStatus('last_sync_success', 'false');
          return;
        }
      }

      const batch = this.getDbInstance().prepare(`
        SELECT id, product_id, op, updated_at, attempts
        FROM sync_queue
        WHERE next_retry_at IS NULL OR julianday(next_retry_at) <= julianday('now')
        ORDER BY updated_at ASC
        LIMIT ?
      `).all(this.batchSize);

      if (batch.length === 0) {
        this.updateSyncStatus('sync_state', 'Synced');
        this.updateSyncStatus('last_sync_time', new Date().toISOString());
        this.updateSyncStatus('last_sync_success', 'true');
        return;
      }

      let failures = 0;

      for (const item of batch) {
        try {
          const adminItem = String(item.product_id).match(
            /^@(accounts|cpv|crv|ledger):(.+)$/,
          );
          if (adminItem) {
            await this.syncAdminRecord(item, adminItem[1], adminItem[2]);
            if (adminItem[1] === 'cpv' || adminItem[1] === 'crv') {
              await this.syncAdminRecord(item, 'ledger', adminItem[2]);
            }
          } else if (item.op === 'upsert') {
            const payload = this.getProductPayload(item.product_id);
            if (!payload) {
              this.getDbInstance().prepare(`
                DELETE FROM sync_queue WHERE id = ?
              `).run(item.id);
              continue;
            }

            const { error } = await this.supabase
              .from('products')
              .upsert(payload, { onConflict: 'id' });
            if (error) throw error;
            console.log(
              `[CloudSync] UPSERT success: ${item.product_id} at ${payload.updated_at}`,
            );
          } else if (item.op === 'delete') {
            const { error } = await this.supabase
              .from('products')
              .delete()
              .eq('id', item.product_id)
              .lte('updated_at', item.updated_at);
            if (error) throw error;
            console.log(`[CloudSync] DELETE success: ${item.product_id}`);
          } else {
            throw new Error(`Unsupported sync operation: ${item.op}`);
          }

          this.getDbInstance().prepare(`
            DELETE FROM sync_queue WHERE id = ?
          `).run(item.id);

          if (!adminItem && item.op === 'upsert') {
            this.getDbInstance().prepare(`
              UPDATE products
              SET synced = 1
              WHERE id = ? AND updatedAt <= ?
            `).run(item.product_id, item.updated_at);
          }
        } catch (error) {
          failures += 1;
          const attempts = Number(item.attempts || 0) + 1;
          const delayMs = Math.min(
            this.maxRetryDelayMs,
            5000 * (2 ** Math.min(attempts - 1, 6)),
          );
          const nextRetryAt = new Date(Date.now() + delayMs).toISOString();

          this.getDbInstance().prepare(`
            UPDATE sync_queue
            SET attempts = ?, next_retry_at = ?, last_error = ?
            WHERE id = ?
          `).run(attempts, nextRetryAt, error.message || String(error), item.id);

          console.error(
            `[CloudSync] Change ${item.product_id} failed:`,
            error.message,
            JSON.stringify(error),
          );

          if (error.code === 'PGRST301' || error.status === 401 || error.status === 403) {
            this.supabase = null;
          }
        }
      }

      this.updatePendingCount();
      this.updateSyncStatus('last_sync_time', new Date().toISOString());
      this.updateSyncStatus('last_sync_success', failures === 0 ? 'true' : 'partial');
      this.updateSyncStatus('sync_state', failures === 0 ? 'Synced' : 'Pending');
    } catch (error) {
      console.error('[CloudSync] Background sync failed:', error.message);
      this.updateSyncStatus('sync_state', 'Pending');
      this.updateSyncStatus('last_sync_success', 'false');
    } finally {
      this.isSyncing = false;
    }
  }

  async fullResync() {
    if (!this.supabaseConfigured) {
      return {
        success: false,
        message: 'Open Settings to add Supabase URL and key',
        needsConfiguration: true,
      };
    }
    if (this.isFullResyncing || this.isSyncing) {
      return { success: false, message: 'Full resync already in progress' };
    }

    this.isFullResyncing = true;
    try {
      const online = await this.checkConnectivity();
      if (!online) {
        return { success: false, message: 'Offline' };
      }

      if (!this.supabaseAuthenticated) {
        const connected = await this.initSupabase();
        if (!connected) {
          return { success: false, message: 'Failed to connect to Supabase' };
        }
      }

      let adminPullError = null;
      try {
        await this.pullAdminChanges();
        await this.pullProductsFromSupabase();
        await this.pullSeedTablesFromSupabase();
      } catch (error) {
        adminPullError = error;
        console.error('[CloudSync] Initial pull failed:', error.message);
      }

      const products = this.isJsonFallback()
        ? (this.db.getJsonData ? this.db.getJsonData().products : this.db.jsonData?.products) || []
        : this.getDbInstance().prepare(`
            SELECT
              id,
              titleEng AS name,
              titleUrdu AS urdu_title,
              barcode,
              categoryName AS category,
              retailPrice AS selling_price,
              wholesalePrice AS wholesale_price,
              stockQty AS stock_qty,
              unitName AS unit,
              minStock AS min_stock,
              updatedAt AS updated_at
            FROM products
          `).all();

      let successCount = 0;
      let errorCount = 0;
      let productErrorCount = 0;
      const syncTimestamp = new Date().toISOString();

      for (let index = 0; index < products.length; index += this.batchSize) {
        const batch = products.slice(index, index + this.batchSize).map((product) => ({
          id: product.id,
          name: product.name || '',
          urdu_title: product.urdu_title || '',
          barcode: product.barcode || '',
          category: product.category || '',
          selling_price: Number(product.selling_price) || 0,
          wholesale_price: product.wholesale_price == null
            ? null
            : Number(product.wholesale_price) || 0,
          stock_qty: Number(product.stock_qty) || 0,
          unit: product.unit || 'Piece',
          min_stock: Number(product.min_stock) || 0,
          updated_at: product.updated_at || syncTimestamp,
        }));

        const { error } = await this.supabase
          .from('products')
          .upsert(batch, { onConflict: 'id' });
        if (error) {
          errorCount += batch.length;
          productErrorCount += batch.length;
          console.error('[CloudSync] Full resync batch failed:', error.message);
          if (!this.isJsonFallback()) {
            for (const product of batch) {
              this.addToOutbox(product.id, 'upsert', product.updated_at);
            }
          }
        } else {
          successCount += batch.length;
          console.log(
            `[CloudSync] UPSERT success: ${batch.length} products at ${new Date().toISOString()}`,
          );
        }
      }

      const adminStats = await this.syncAllAdminData();
      successCount += adminStats.successCount;
      const adminErrorCount = adminStats.errorCount + (adminPullError ? 1 : 0);
      errorCount += adminErrorCount;

      if (!this.isJsonFallback() && productErrorCount === 0) {
        this.getDbInstance().prepare(`
          UPDATE products SET synced = 1 WHERE updatedAt <= ?
        `).run(syncTimestamp);
        this.updatePendingCount();
      }

      if (productErrorCount === 0) {
        this.fullSyncCompleted = true;
        this.updateSyncStatus(
          'full_sync_url',
          getSupabaseConfig(this.envPath, this.settingsPath, this.defaultConfigPath).url,
        );
        this.updateSyncStatus('full_sync_completed', '1');
        if (adminErrorCount === 0) {
          this.updateSyncStatus('admin_full_sync_completed', '1');
        }
      }
      this.updateSyncStatus('last_sync_time', new Date().toISOString());
      this.updateSyncStatus('last_sync_success', errorCount === 0 ? 'true' : 'partial');
      this.updateSyncStatus('sync_state', errorCount === 0 ? 'Synced' : 'Pending');

      return {
        success: errorCount === 0,
        message: `Resync completed: ${adminStats.successCount} admin records and ${products.length} products uploaded, ${errorCount} failed`,
        stats: {
          successCount,
          errorCount,
          adminSuccessCount: adminStats.successCount,
          adminErrorCount,
        },
      };
    } catch (error) {
      console.error('[CloudSync] Full resync failed:', error.message);
      return { success: false, message: error.message };
    } finally {
      this.isFullResyncing = false;
    }
  }

  isInitialSyncComplete() {
    if (this.fullSyncCompleted) return true;
    if (this.isJsonFallback()) return false;

    try {
      const rows = this.getDbInstance().prepare(`
        SELECT key, value
        FROM sync_status
        WHERE key IN ('full_sync_completed', 'full_sync_url')
      `).all();
      const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
      this.fullSyncCompleted = values.full_sync_completed === '1'
        && values.full_sync_url === getSupabaseConfig(
          this.envPath,
          this.settingsPath,
          this.defaultConfigPath,
        ).url;
      return this.fullSyncCompleted;
    } catch (error) {
      console.error('[CloudSync] Failed to read initial sync status:', error.message);
      return false;
    }
  }

  async runScheduledSync() {
    if (!this.isInitialSyncComplete()) {
      await this.fullResync();
      return;
    }
    await this.processOutbox();
    try {
      await this.pullAdminChanges();
    } catch (error) {
      console.error('[CloudSync] Scheduled admin pull failed:', error.message);
      this.updateSyncStatus('last_sync_success', 'partial');
    }
  }

  async clearPending() {
    if (this.isJsonFallback()) {
      return { success: true, message: 'JSON fallback - no pending items' };
    }

    this.getDbInstance().prepare('DELETE FROM sync_queue').run();
    this.updatePendingCount();
    return { success: true, message: 'Pending sync items cleared' };
  }

  startSync(syncIntervalMs = 60 * 1000) {
    if (!this.supabaseConfigured) {
      this.updateSyncStatus('sync_state', 'Offline');
      return;
    }

    if (this.syncInterval) clearInterval(this.syncInterval);
    if (this.connectivityInterval) clearInterval(this.connectivityInterval);
    if (this.initialSyncTimer) clearTimeout(this.initialSyncTimer);
    if (this.changeSyncTimer) clearTimeout(this.changeSyncTimer);

    this.wasOnline = this.isOnline();
    this.updateSyncStatus(
      'sync_state',
      this.wasOnline ? 'Pending' : 'Offline',
    );
    this.initialSyncTimer = setTimeout(async () => {
      await this.runScheduledSync();
    }, 0);

    this.syncInterval = setInterval(async () => {
      await this.runScheduledSync();
    }, syncIntervalMs);

    this.connectivityInterval = setInterval(async () => {
      const online = await this.checkConnectivity();
      if (online !== this.wasOnline) {
        this.wasOnline = online;
        if (online) void this.runScheduledSync();
        else this.updateSyncStatus('sync_state', 'Offline');
      }
    }, 15 * 1000);
  }

  stopSync() {
    if (this.syncInterval) clearInterval(this.syncInterval);
    if (this.connectivityInterval) clearInterval(this.connectivityInterval);
    if (this.initialSyncTimer) clearTimeout(this.initialSyncTimer);
    this.syncInterval = null;
    this.connectivityInterval = null;
    this.initialSyncTimer = null;
    this.changeSyncTimer = null;
    this.stopRealtimeSubscriptions();
  }

  destroy() {
    this.stopSync();
    this.supabase = null;
  }
}

module.exports = CloudSync;
