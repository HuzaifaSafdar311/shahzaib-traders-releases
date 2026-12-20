const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
const envPath = app.isPackaged ? null : path.join(__dirname, '..', '.env');
const settingsPath = path.join(app.getPath('userData'), 'settings.json');
const defaultConfigPath = app.isPackaged
  ? path.join(process.resourcesPath, 'default-config.json')
  : path.join(__dirname, '..', 'default-config.json');
const dotenvResult = envPath ? dotenv.config({ path: envPath }) : null;

if (dotenvResult?.error) {
  console.warn(`[Main] Could not load .env at ${envPath}: ${dotenvResult.error.message}`);
}

const {
  getDefaultConfigVersion,
  getDesktopAdminCredentials,
  getSupabaseConfigStatus,
  getSupabaseValues,
  normalizeSupabaseSettings,
  resetSupabaseSettings,
  saveDesktopAdminCredentials,
  saveSupabaseSettings,
  seedSupabaseSettings,
} = require('./sync/supabase-client');
try {
  if (seedSupabaseSettings(settingsPath, defaultConfigPath)) {
    console.info('[Supabase] Local configuration seeded or updated.');
  }
} catch (error) {
  console.error('[Supabase] Could not seed local configuration:', error.message);
}

let supabaseConfigStatus;
try {
  supabaseConfigStatus = getSupabaseConfigStatus(envPath, settingsPath, defaultConfigPath);
} catch (error) {
  console.error('[Supabase] Configuration is invalid:', error.message);
  supabaseConfigStatus = { configured: false, message: 'Supabase configuration is invalid.' };
}
if (supabaseConfigStatus.configured) {
  console.info('[Supabase] Configured.');
} else {
  console.warn(`[Supabase] Not configured. ${supabaseConfigStatus.message}`);
}

const crypto = require('crypto');
const db = require('./database/db');
const exporter = require('./export/exporter');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');

// Cloud Sync module
let cloudSync = null;
try {
  const CloudSync = require('./sync/cloud-sync');
  cloudSync = new CloudSync(db, app, envPath, defaultConfigPath);
} catch (error) {
  console.warn('[Main] Failed to load CloudSync module:', error.message);
  cloudSync = null;
}

// ── electron-log: route all updater events to a dedicated log file ──────────
// Log path: %APPDATA%\inventory-management-system\logs\updater.log
log.transports.file.resolvePathFn = () =>
  path.join(app.getPath('appData'), 'inventory-management-system', 'logs', 'updater.log');
log.transports.file.level = 'info';
log.transports.console.level = false;
autoUpdater.logger = log;

// Global main-process crash guards so transient exceptions never kill the app silently
process.on('uncaughtException', (err) => {
  console.error('[Main] Uncaught Exception:', err);
  try { log.error('[Main] Uncaught Exception:', err); } catch (_) {}
});

process.on('unhandledRejection', (reason) => {
  console.error('[Main] Unhandled Rejection:', reason);
  try { log.error('[Main] Unhandled Rejection:', reason); } catch (_) {}
});

// Prevent GPU/disk cache collision errors on Windows
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

// Ensure only one instance of the app runs at a time
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// isQuitting flag: set to true before quitAndInstall so any window close or
// before-quit handler can let the app exit cleanly without preventDefault.
let isQuitting = false;

let mainWindow;
let findProductWindow = null;

process.on('uncaughtException', (err) => {
  log.error('[Main] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason) => {
  log.error('[Main] Unhandled Rejection:', reason);
});

function openFindProductWindow(context) {
  if (findProductWindow && !findProductWindow.isDestroyed()) {
    if (findProductWindow.isMinimized()) findProductWindow.restore();
    findProductWindow.show();
    findProductWindow.focus();
    findProductWindow.webContents.send('refresh-products', context);
    return;
  }

  const iconPath = fs.existsSync(path.join(__dirname, 'assets', 'circle-logo.png'))
    ? path.join(__dirname, 'assets', 'circle-logo.png')
    : path.join(__dirname, 'circle-logo.png');

  let winWidth = 1240;
  let winHeight = 740;
  try {
    const primaryDisplay = screen.getPrimaryDisplay();
    if (primaryDisplay && primaryDisplay.workAreaSize) {
      const { width: workW, height: workH } = primaryDisplay.workAreaSize;
      winWidth = Math.min(1240, Math.max(860, Math.floor(workW * 0.94)));
      winHeight = Math.min(750, Math.max(520, Math.floor(workH * 0.90)));
    }
  } catch (_dispErr) {
    // Fallback to safe defaults if screen metrics cannot be fetched
  }

  findProductWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 840,
    minHeight: 500,
    center: true,
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : null,
    alwaysOnTop: false,
    backgroundColor: '#ffffff',
    title: 'Find Product (F1) - Shahzaib Traders',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  findProductWindow.removeMenu();

  findProductWindow.webContents.on('before-input-event', (event, input) => {
    if ((input.control && input.key.toLowerCase() === 'r') || input.key === 'F5') {
      findProductWindow.reload();
      event.preventDefault();
    }
    if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      if (!app.isPackaged || process.env.ENABLE_DEVTOOLS === 'true') {
        findProductWindow.webContents.toggleDevTools();
      }
      event.preventDefault();
    }
    if (input.key === 'Escape') {
      findProductWindow.close();
      event.preventDefault();
    }
  });

  findProductWindow.loadFile(path.join(__dirname, 'find-product', 'find-product.html'));

  findProductWindow.on('closed', () => {
    findProductWindow = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getDbFilePath() {
  if (app.isPackaged) {
    const userDataDir = app.getPath('userData');
    const targetDb = path.join(userDataDir, 'inventory.db');
    if (!fs.existsSync(targetDb)) {
      try {
        fs.mkdirSync(userDataDir, { recursive: true });
        const bundledDb = path.join(process.resourcesPath, 'inventory.db');
        const asarDb = path.join(__dirname, '..', 'inventory.db');
        if (fs.existsSync(bundledDb)) {
          fs.copyFileSync(bundledDb, targetDb);
        } else if (fs.existsSync(asarDb)) {
          fs.copyFileSync(asarDb, targetDb);
        }
      } catch (err) {
        console.warn('Initial database seed skipped/failed:', err);
      }
    }
    return targetDb;
  }
  // When running locally in development, use the project root database
  const localDb = path.join(__dirname, '..', 'inventory.db');
  return localDb;
}

let failedPinAttempts = 0;
let lockoutUntil = 0;

// Timing-safe PIN verification against persistent database setting
function checkPinMatch(inputPin) {
  if (typeof inputPin !== 'string' && typeof inputPin !== 'number') {
    return false;
  }
  const cleanInput = String(inputPin).trim();
  const configuredPin = (db && typeof db.getAppPin === 'function')
    ? db.getAppPin()
    : String(process.env.APP_PIN || '1996').trim();

  const expectedHash = crypto.createHash('sha256').update(configuredPin).digest();
  const inputHash = crypto.createHash('sha256').update(cleanInput).digest();

  try {
    return crypto.timingSafeEqual(expectedHash, inputHash);
  } catch (err) {
    return false;
  }
}

function verifyPin(inputPin) {
  const now = Date.now();
  if (now < lockoutUntil) {
    const remainingSeconds = Math.ceil((lockoutUntil - now) / 1000);
    return { success: false, locked: true, message: `Too many attempts. Wait ${remainingSeconds}s.` };
  }
  const isMatch = checkPinMatch(inputPin);
  if (isMatch) {
    failedPinAttempts = 0;
    lockoutUntil = 0;
    return { success: true };
  } else {
    failedPinAttempts++;
    if (failedPinAttempts >= 5) {
      lockoutUntil = Date.now() + 30000; // 30s lockout
      failedPinAttempts = 0;
      return { success: false, locked: true, message: 'Too many failed attempts. Locked out for 30s.' };
    }
    const left = 5 - failedPinAttempts;
    return { success: false, locked: false, message: `Wrong PIN (${left} attempt${left === 1 ? '' : 's'} left)` };
  }
}

// ============================================
// AUTO-UPDATER CONFIGURATION
// ============================================
// Guard: track which version we have already prompted about so the
// "Restart now / Later" dialog is shown exactly once per downloaded version.
let promptedUpdateVersion = null;

function setupAutoUpdate(targetWindow) {
  if (!app.isPackaged) {
    log.info('[AutoUpdater] Development mode (!app.isPackaged). Background update checks skipped.');
    return;
  }

  autoUpdater.autoDownload = true;
  // autoInstallOnAppQuit is the safety net for the "Later" path.
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('error', (err) => {
    // Log only – no error popups for network failures.
    log.error('[AutoUpdater] Error:', err ? (err.stack || err.message || err) : 'Unknown error');
  });

  autoUpdater.on('checking-for-update', () => {
    log.info('[AutoUpdater] Checking for updates...');
  });

  autoUpdater.on('update-available', (info) => {
    log.info('[AutoUpdater] Update available:', info && info.version);
    if (targetWindow && !targetWindow.isDestroyed()) {
      targetWindow.webContents.send('updater:status', {
        status: 'available',
        version: info && info.version
      });
    }
  });

  autoUpdater.on('update-not-available', () => {
    log.info('[AutoUpdater] Application is up to date (v' + app.getVersion() + ')');
    if (targetWindow && !targetWindow.isDestroyed()) {
      targetWindow.webContents.send('updater:status', {
        status: 'not-available',
        version: app.getVersion()
      });
    }
  });

  autoUpdater.on('download-progress', (progressObj) => {
    log.info('[AutoUpdater] Downloading: ' + Math.round(progressObj.percent) + '% (' + Math.round(progressObj.bytesPerSecond / 1024) + ' KB/s)');
    if (targetWindow && !targetWindow.isDestroyed()) {
      targetWindow.webContents.send('updater:status', {
        status: 'downloading',
        percent: progressObj.percent,
        bytesPerSecond: progressObj.bytesPerSecond,
        transferred: progressObj.transferred,
        total: progressObj.total
      });
    }
  });

  autoUpdater.on('update-downloaded', async (info) => {
    const newVersion = (info && info.version) || 'new version';
    log.info('[AutoUpdater] Update downloaded successfully:', newVersion);

    // Fix 4: Only prompt once per downloaded version — never re-prompt.
    if (promptedUpdateVersion === newVersion) {
      log.info('[AutoUpdater] Prompt already shown for v' + newVersion + '. Skipping re-prompt to prevent restart loop.');
      return;
    }
    promptedUpdateVersion = newVersion;

    // Backup the database before installing so data is safe.
    try {
      log.info('[AutoUpdater] Performing database snapshot prior to update installation...');
      const backupResult = await db.backupDatabase(getDbFilePath());
      log.info('[AutoUpdater] Database backup snapshot created:', backupResult && (backupResult.filename || backupResult));
    } catch (backupErr) {
      log.error('[AutoUpdater] Safety database backup failed prior to update installation:', backupErr);
    }

    if (targetWindow && !targetWindow.isDestroyed()) {
      targetWindow.webContents.send('updater:status', {
        status: 'downloaded',
        version: newVersion
      });
    }

    // Fix 4: Show the dialog exactly once (promptedUpdateVersion guards re-entry).
    try {
      const response = await dialog.showMessageBox(targetWindow, {
        type: 'info',
        buttons: ['Restart now', 'Later'],
        defaultId: 0,
        cancelId: 1,
        title: 'Update Ready - Shahzaib Traders',
        message: 'Version ' + newVersion + ' is ready.',
        detail: 'The update has been downloaded and verified. Restart now to apply it, or choose Later to apply it the next time the app closes.'
      });

      if (response.response === 0) {
        // Fix 1: quitAndInstall(isSilent=true, isForceRunAfter=true)
        //   - isSilent=true    → NSIS installs without showing the wizard UI
        //   - isForceRunAfter  → app relaunches automatically after install
        // Fix 2: set isQuitting=true so before-quit/window-close handlers
        //        do not call preventDefault and the DB is closed cleanly.
        setImmediate(() => {
          try {
            isQuitting = true;
            try { db.closeDatabase(); } catch (_dbErr) {}
            autoUpdater.quitAndInstall(true, true);
          } catch (installErr) {
            log.error('[AutoUpdater] quitAndInstall failed:', installErr);
            isQuitting = false; // revert so the app stays usable
          }
        });
      } else {
        log.info('[AutoUpdater] User chose Later. Update will apply on next app close.');
      }
    } catch (dialogErr) {
      log.error('[AutoUpdater] Failed to show update-downloaded dialog:', dialogErr);
    }
  });

  // Check for updates ~5 seconds after the main window is ready.
  // Wrapped in try/catch so a missing internet connection never crashes the app.
  setTimeout(() => {
    try {
      autoUpdater.checkForUpdates().catch((err) => {
        log.warn('[AutoUpdater] Background check failed (offline or network unreachable):', err.message || err);
      });
    } catch (err) {
      log.error('[AutoUpdater] Exception during background update check:', err.message || err);
    }
  }, 5000);
}

function createWindow() {
  const iconPath = fs.existsSync(path.join(__dirname, 'assets', 'circle-logo.png'))
    ? path.join(__dirname, 'assets', 'circle-logo.png')
    : path.join(__dirname, 'circle-logo.png');
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 980,
    minHeight: 620,
    center: true,
    backgroundColor: '#0d0d0d',
    title: 'Shahzaib Traders - Inventory Management System',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.removeMenu();

  // Hotkey support for quick reload (Ctrl+R / F5) and DevTools (Ctrl+Shift+I)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if ((input.control && input.key.toLowerCase() === 'r') || input.key === 'F5') {
      mainWindow.reload();
      event.preventDefault();
    }
    if (input.control && input.shift && input.key.toLowerCase() === 'i') {
      if (!app.isPackaged || process.env.ENABLE_DEVTOOLS === 'true') {
        mainWindow.webContents.toggleDevTools();
      }
      event.preventDefault();
    }
  });

  // 1. Play splash animation
  mainWindow.loadFile(path.join(__dirname, 'splash', 'splash.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // 2. Transition to login screen after splash finishes
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'auth', 'login.html'));
    }
  }, 1500);

  mainWindow.on('closed', () => {
    if (findProductWindow && !findProductWindow.isDestroyed()) {
      findProductWindow.close();
    }
    mainWindow = null;
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log.error('[Main] Renderer process gone:', details);
    if (mainWindow && !mainWindow.isDestroyed() && details.reason !== 'clean-exit') {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Window Recovered',
        message: 'The display process encountered an error and needs to reload.',
        buttons: ['Reload Now']
      }).then(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.reload();
      }).catch(() => {});
    }
  });

  mainWindow.on('unresponsive', () => {
    log.warn('[Main] Main window became unresponsive');
  });

  mainWindow.on('responsive', () => {
    log.info('[Main] Main window became responsive again');
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log.error('[MainWindow] Renderer process gone:', details);
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.reload();
    }
  });

  mainWindow.on('unresponsive', () => {
    log.warn('[MainWindow] Window became unresponsive.');
  });

  // Renderer crash / freeze recovery guards
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[Main] Renderer process gone:', details);
    try { log.error('[Main] Renderer process gone:', details); } catch (_) {}
    if (!isQuitting && details?.reason !== 'clean-exit' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.reload();
    }
  });

  mainWindow.on('unresponsive', () => {
    console.warn('[Main] Main window became unresponsive');
    try { log.warn('[Main] Main window became unresponsive'); } catch (_) {}
  });

  // Initialize auto-updater on main window right after creation
  setupAutoUpdate(mainWindow);
}

app.whenReady().then(() => {
  // Initialize SQLite Database
  const dbPath = getDbFilePath();
  console.log('SQLite Database Path:', dbPath);
  db.initDatabase(dbPath);

  // Make cloudSync available globally for database hooks
  if (cloudSync) {
    global.cloudSync = cloudSync;
    console.log('[Main] Cloud sync enabled and available globally');

    // Start periodic sync every 60 seconds.
    cloudSync.startSync(60000);
  } else {
    console.log('[Main] Cloud sync not available, sync hooks will be skipped');
  }

  createWindow();

  // ============================================
  // AUTO-UPDATER IPC HANDLERS
  // ============================================
  ipcMain.handle('updater:get-version', () => {
    return app.getVersion();
  });

  ipcMain.handle('updater:check', async () => {
    if (!app.isPackaged) {
      return {
        status: 'dev-mode',
        version: app.getVersion(),
        message: 'Running in development mode (!app.isPackaged). Auto-updates work in packaged builds.'
      };
    }
    try {
      const result = await autoUpdater.checkForUpdates();
      const currentVer = app.getVersion();
      const latestVer = result?.updateInfo?.version || currentVer;
      const isAvailable = latestVer !== currentVer;
      return {
        status: isAvailable ? 'available' : 'not-available',
        version: currentVer,
        latestVersion: latestVer,
        updateInfo: result?.updateInfo
      };
    } catch (err) {
      console.error('[AutoUpdater] Manual check error:', err.message || err);
      return {
        status: 'error',
        version: app.getVersion(),
        error: err.message || 'Could not connect to update server. Please check your internet connection.'
      };
    }
  });

  // ============================================
  // AUTHENTICATION IPC HANDLERS
  // ============================================
  ipcMain.handle('verify-pin', async (_event, pin) => {
    return verifyPin(pin);
  });

  ipcMain.on('login-success', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'index.html'));
    }
  });

  ipcMain.on('logout', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'auth', 'login.html'));
    }
  });

  // ============================================
  // ENTERPRISE DATA HANDLER
  // ============================================
  ipcMain.handle('get-data', async () => db.getAllData());

  // ============================================
  // UNITS IPC HANDLERS
  // ============================================
  ipcMain.handle('get-units', async () => db.getAllUnits());
  ipcMain.handle('save-unit', async (_event, unit) => db.saveUnit(unit));
  ipcMain.handle('delete-unit', async (_event, id) => db.deleteUnit(id));

  // ============================================
  // PRODUCT TYPES IPC HANDLERS
  // ============================================
  ipcMain.handle('get-product-types', async () => db.getAllProductTypes());
  ipcMain.handle('save-product-type', async (_event, pt) => db.saveProductType(pt));
  ipcMain.handle('delete-product-type', async (_event, id) => db.deleteProductType(id));

  // ============================================
  // GENERAL INFO IPC HANDLERS
  // ============================================
  ipcMain.handle('get-general-info', async () => {
    return db.getAllGeneralInfo();
  });

  ipcMain.handle('save-company-info', async (event, info) => {
    return db.saveCompanyInfo(info);
  });

  ipcMain.handle('add-province', async (event, province) => {
    return db.addProvince(province);
  });

  ipcMain.handle('update-province', async (event, province) => {
    return db.updateProvince(province);
  });

  ipcMain.handle('delete-province', async (event, id) => {
    return db.deleteProvince(id);
  });

  ipcMain.handle('add-area', async (event, area) => {
    return db.addArea(area);
  });

  ipcMain.handle('update-area', async (event, area) => {
    return db.updateArea(area);
  });

  ipcMain.handle('delete-area', async (event, id) => {
    return db.deleteArea(id);
  });

  ipcMain.handle('get-party-types', async () => {
    return db.getPartyTypes();
  });

  ipcMain.handle('add-party-type', async (event, partyType) => {
    return db.addPartyType(partyType);
  });

  ipcMain.handle('update-party-type', async (event, partyType) => {
    return db.updatePartyType(partyType);
  });

  ipcMain.handle('delete-party-type', async (event, id) => {
    return db.deletePartyType(id);
  });

  ipcMain.handle('get-parties', async () => {
    return db.getParties();
  });

  ipcMain.handle('add-party', async (event, party) => {
    return db.addParty(party);
  });

  ipcMain.handle('update-party', async (event, party) => {
    return db.updateParty(party);
  });

  ipcMain.handle('delete-party', async (event, id) => {
    return db.deleteParty(id);
  });

  // ============================================
  // PRODUCT CATEGORIES & SUB-CATEGORIES IPC HANDLERS
  // ============================================
  ipcMain.handle('get-product-categories', async () => db.getAllProductCategories());
  ipcMain.handle('save-product-category', async (_event, cat) => db.saveProductCategory(cat));
  ipcMain.handle('delete-product-category', async (_event, id) => db.deleteProductCategory(id));
  ipcMain.handle('get-product-sub-categories', async (_event, catId) => db.getSubCategoriesByCategory(catId));
  ipcMain.handle('save-product-sub-category', async (_event, sub) => db.saveProductSubCategory(sub));
  ipcMain.handle('delete-product-sub-category', async (_event, id) => db.deleteProductSubCategory(id));

  // ============================================
  // PRODUCTS (PRODUCT INFO) IPC HANDLERS
  // ============================================
  ipcMain.handle('get-products', async () => db.getAllProducts());
  ipcMain.handle('get-product', async (_event, id) => db.getProductById(id));
  ipcMain.handle('get-product-by-code', async (_event, code) => db.getProductByCode(code));
  ipcMain.handle('get-next-product-code', async () => db.getNextProductCode());
  ipcMain.handle('save-product', async (_event, prod) => db.saveProduct(prod));
  ipcMain.handle('delete-product', async (_event, id) => db.deleteProduct(id));
  ipcMain.handle('update-product-prices', async (_event, idOrCode, prices) => db.updateProductPrices(idOrCode, prices));

  // ============================================
  // PURCHASES IPC HANDLERS
  // ============================================
  ipcMain.handle('get-purchases', async () => db.getAllPurchases());
  ipcMain.handle('get-purchase', async (_event, id) => db.getPurchaseById(id));
  ipcMain.handle('get-next-purchase-voucher-no', async () => db.getNextPurchaseVoucherNo());
  ipcMain.handle('save-purchase', async (_event, purchaseData, items) => db.savePurchase(purchaseData, items));
  ipcMain.handle('delete-purchase', async (_event, id) => db.deletePurchase(id));

  // ============================================
  // SALES IPC HANDLERS
  // ============================================
  ipcMain.handle('get-sales', async () => db.getAllSales());
  ipcMain.handle('get-sale', async (_event, id) => db.getSaleById(id));
  ipcMain.handle('get-next-sale-voucher-no', async () => db.getNextSaleVoucherNo());
  ipcMain.handle('save-sale', async (_event, saleData, items) => db.saveSale(saleData, items));
  ipcMain.handle('delete-sale', async (_event, id) => db.deleteSale(id));

  // ============================================
  // SALES RETURNS IPC HANDLERS
  // ============================================
  ipcMain.handle('get-sale-returns', async () => db.getAllSaleReturns());
  ipcMain.handle('get-sale-return', async (_event, id) => db.getSaleReturnById(id));
  ipcMain.handle('get-next-sale-return-no', async () => db.getNextSaleReturnNo());
  ipcMain.handle('save-sale-return', async (_event, returnData, items) => db.saveSaleReturn(returnData, items));
  ipcMain.handle('delete-sale-return', async (_event, id) => db.deleteSaleReturn(id));

  // ============================================
  // ACCOUNTS MODULE IPC HANDLERS
  // ============================================
  ipcMain.handle('get-accounts-vouchers', async (_event, filter) => db.getAccountsVouchers(filter));
  ipcMain.handle('get-accounts-voucher', async (_event, id) => db.getAccountsVoucherById(id));
  ipcMain.handle('get-next-accounts-voucher-no', async (_event, type) => db.getAccountsNextVoucherNo(type));
  ipcMain.handle('save-accounts-voucher', async (_event, voucherData) => db.saveAccountsVoucher(voucherData));
  ipcMain.handle('delete-accounts-voucher', async (_event, id) => db.deleteAccountsVoucher(id));
  ipcMain.handle('get-party-ledger', async (_event, partyId, fromDate, toDate) => db.getPartyLedger(partyId, fromDate, toDate));

  // ============================================
  // DUPLICATE TRANSACTION DETECTION
  // ============================================
  ipcMain.handle('check-duplicate', async (_event, params) => db.checkDuplicate(params));

  // ============================================
  // DAILY EXPENSES IPC HANDLERS
  // ============================================
  ipcMain.handle('get-expenses', async (_event, filter) => db.getAllExpenses(filter));
  ipcMain.handle('get-next-expense-voucher-no', async () => db.getNextExpenseVoucherNo());
  ipcMain.handle('save-expense', async (_event, data) => db.saveExpense(data));
  ipcMain.handle('delete-expense', async (_event, id) => db.deleteExpense(id));
  ipcMain.handle('get-chart-of-accounts', async () => db.getChartOfAccounts());

  // ============================================
  // ESTIMATES / KACHA BILL IPC HANDLERS
  // ============================================
  ipcMain.handle('get-estimates', async () => db.getAllEstimates());
  ipcMain.handle('get-estimate', async (_event, id) => db.getEstimateById(id));
  ipcMain.handle('get-next-estimate-no', async () => db.getNextEstimateNo());
  ipcMain.handle('save-estimate', async (_event, data, items) => db.saveEstimate(data, items));
  ipcMain.handle('delete-estimate', async (_event, id) => db.deleteEstimate(id));

  // ============================================
  // WARRANTY CLAIMS IPC HANDLERS
  // ============================================
  ipcMain.handle('get-claims', async () => db.getAllClaims());
  ipcMain.handle('get-next-claim-no', async () => db.getNextClaimNo());
  ipcMain.handle('save-claim', async (_event, data) => db.saveClaim(data));
  ipcMain.handle('delete-claim', async (_event, id) => db.deleteClaim(id));

  // ============================================
  // DAY-END CASH CLOSING IPC HANDLERS
  // ============================================
  ipcMain.handle('get-daily-closing-summary', async (_event, date) => db.getDailyClosingSummary(date));
  ipcMain.handle('get-day-end-closings', async () => db.getAllDayEndClosings());
  ipcMain.handle('save-day-end-closing', async (_event, data) => db.saveDayEndClosing(data));

  // ============================================
  // REPORTS MODULE MASTER DATA IPC HANDLER
  // ============================================
  ipcMain.handle('get-reports-master-data', async () => {
    return db.getReportsMasterData();
  });

  // ============================================
  // EXPORT IPC HANDLERS
  // ============================================
  ipcMain.handle('export-pdf', async (event, data) => {
    return exporter.exportPDF(data, mainWindow);
  });

  ipcMain.handle('export-excel', async (event, data) => {
    return exporter.exportExcel(data, mainWindow);
  });

  ipcMain.handle('export-csv', async (event, data) => {
    return exporter.exportCSV(data, mainWindow);
  });

  ipcMain.handle('open-path', async (event, fullPath) => {
    if (!fullPath) return false;
    return shell.openPath(fullPath);
  });

  // ============================================
  // SETTINGS & MAINTENANCE IPC HANDLERS
  // ============================================
  ipcMain.handle('get-app-settings', async () => {
    return db.getAppSettings();
  });

  ipcMain.handle('save-app-settings', async (_event, settings) => {
    return db.saveAppSettings(settings);
  });

  ipcMain.handle('get-db-stats', async () => {
    return db.getDbStats(getDbFilePath());
  });

  ipcMain.handle('backup-database', async () => {
    return db.backupDatabase(getDbFilePath());
  });

  ipcMain.handle('restore-database', async (_event, customFilePath) => {
    try {
      let fileToRestore = customFilePath;
      if (!fileToRestore) {
        const backupDir = path.join(path.dirname(getDbFilePath()), 'backups');
        const openRes = await dialog.showOpenDialog(mainWindow, {
          title: 'Select Backup Database File to Restore',
          defaultPath: fs.existsSync(backupDir) ? backupDir : path.dirname(getDbFilePath()),
          filters: [
            { name: 'Database Backup (*.db, *.sqlite)', extensions: ['db', 'sqlite', 'sqlite3', 'json'] },
            { name: 'All Files', extensions: ['*'] }
          ],
          properties: ['openFile']
        });
        if (openRes.canceled || !openRes.filePaths || openRes.filePaths.length === 0) {
          return { success: false, canceled: true, message: 'Restore cancelled by user' };
        }
        fileToRestore = openRes.filePaths[0];
      }

      const res = db.restoreDatabase(fileToRestore, getDbFilePath());
      return res;
    } catch (err) {
      console.error('restore-database error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('optimize-database', async () => {
    return db.optimizeDatabase();
  });

  ipcMain.handle('open-backups-folder', async () => {
    const backupDir = path.join(path.dirname(getDbFilePath()), 'backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    return shell.openPath(backupDir);
  });

  ipcMain.handle('clear-all-ledgers', async (_event, inputPin) => {
    if (!checkPinMatch(inputPin)) {
      return { success: false, message: 'Invalid Master PIN. Authorization denied.' };
    }
    try {
      const safetyBackup = db.backupDatabase(getDbFilePath());
      const result = db.clearAllLedgers();
      return {
        success: true,
        message: 'All registered ledgers have been cleared successfully.',
        safetyBackup: safetyBackup?.filename || null,
        clearedVouchers: result.clearedVouchers || 0,
        resetParties: result.resetParties || 0
      };
    } catch (err) {
      console.error('Error clearing ledgers:', err);
      return { success: false, message: 'Failed to clear ledgers: ' + err.message };
    }
  });

  // ============================================
  // CLOUD SYNC IPC HANDLERS
  // ============================================
  ipcMain.handle('cloud-sync:get-status', async () => {
    try {
      if (!cloudSync) {
        return { enabled: false, message: 'Cloud sync module not loaded' };
      }
      return cloudSync.getSyncStatus();
    } catch (error) {
      console.error('[CloudSync] Error getting sync status:', error.message);
      return { enabled: false, error: error.message };
    }
  });

  ipcMain.handle('supabase-settings:get', async () => {
    try {
      return {
        success: true,
        ...getSupabaseValues(envPath, settingsPath, defaultConfigPath),
      };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('supabase-settings:save', async (_event, input) => {
    try {
      const { url, anonKey } = normalizeSupabaseSettings(input || {});
      saveSupabaseSettings(settingsPath, { url, anonKey }, getDefaultConfigVersion(defaultConfigPath));
      if (cloudSync) cloudSync.refreshSupabaseConfig();
      return { success: true, message: 'Supabase settings saved.' };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('supabase-settings:clear', async () => {
    try {
      resetSupabaseSettings(settingsPath, defaultConfigPath);
      if (cloudSync) cloudSync.refreshSupabaseConfig();
      return {
        success: true,
        message: 'Supabase settings reset to defaults.',
        ...getSupabaseValues(envPath, settingsPath, defaultConfigPath),
      };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('desktop-admin-credentials:get', async () => {
    try {
      const { email, password } = getDesktopAdminCredentials(settingsPath);
      return { success: true, email, configured: Boolean(email && password) };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('desktop-admin-credentials:save', async (_event, input) => {
    try {
      const credentials = saveDesktopAdminCredentials(
        settingsPath,
        input?.email,
        input?.password,
      );
      if (cloudSync) cloudSync.refreshSupabaseConfig();
      return { success: true, ...credentials, message: 'Desktop admin credentials saved.' };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('supabase-settings:reset-to-default', async () => {
    try {
      resetSupabaseSettings(settingsPath, defaultConfigPath);
      if (cloudSync) cloudSync.refreshSupabaseConfig();
      return {
        success: true,
        message: 'Supabase settings reset to defaults.',
        ...getSupabaseValues(envPath, settingsPath, defaultConfigPath),
      };
    } catch (error) {
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('cloud-sync:test-connection', async () => {
    if (!cloudSync) {
      return { success: false, message: 'Cloud sync module not loaded.' };
    }
    return cloudSync.testConnection();
  });

  ipcMain.handle('cloud-sync:full-resync', async () => {
    try {
      if (!cloudSync) {
        return { success: false, message: 'Cloud sync module not loaded' };
      }
      return await cloudSync.fullResync();
    } catch (error) {
      console.error('[CloudSync] Full resync error:', error.message);
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('cloud-sync:trigger-sync', async () => {
    try {
      if (!cloudSync) {
        return { success: false, message: 'Cloud sync module not loaded' };
      }
      return await cloudSync.syncNow();
    } catch (error) {
      console.error('[CloudSync] Trigger sync error:', error.message);
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('cloud-sync:clear-pending', async () => {
    try {
      if (!cloudSync) {
        return { success: false, message: 'Cloud sync module not loaded' };
      }

      return await cloudSync.clearPending();
    } catch (error) {
      console.error('[CloudSync] Clear pending error:', error.message);
      return { success: false, message: error.message };
    }
  });

  ipcMain.handle('change-app-pin', async (_event, { currentPin, newPin }) => {
    if (!checkPinMatch(currentPin)) {
      return { success: false, message: 'Current PIN is incorrect. Please re-enter current PIN.' };
    }

    const cleanNewPin = String(newPin || '').trim();
    if (!/^\d{4}$/.test(cleanNewPin)) {
      return { success: false, message: 'New PIN must be exactly 4 digits (0-9).' };
    }

    try {
      process.env.APP_PIN = cleanNewPin;
      db.setAppPin(cleanNewPin);
      try {
        if (!app.isPackaged && fs.existsSync(envPath)) {
          fs.writeFileSync(envPath, `APP_PIN=${cleanNewPin}\n`, 'utf8');
        }
      } catch (e) {
        // Safe to ignore in packaged environments where .env is read-only
      }
      return { success: true, message: 'Access PIN updated successfully to ' + cleanNewPin };
    } catch (err) {
      console.error('Failed to update PIN:', err);
      return { success: false, message: 'Failed to update PIN: ' + err.message };
    }
  });

  ipcMain.handle('get-system-info', async () => {
    const mem = process.memoryUsage();
    return {
      appName: 'Shahzaib Traders Management System',
      version: app.getVersion(),
      platform: process.platform === 'win32' ? 'Microsoft Windows' : process.platform,
      arch: process.arch,
      nodeVersion: process.versions.node,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      v8Version: process.versions.v8,
      dbPath: getDbFilePath(),
      uptimeMinutes: Math.floor(process.uptime() / 60),
      heapUsedMB: (mem.heapUsed / (1024 * 1024)).toFixed(1),
      rssMB: (mem.rss / (1024 * 1024)).toFixed(1)
    };
  });

  ipcMain.handle('export-all-data-json', async () => {
    try {
      const data = db.getAllData();
      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Full Database (JSON)',
        defaultPath: `shahzaib_traders_full_export_${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON Document', extensions: ['json'] }]
      });

      if (!saveRes.canceled && saveRes.filePath) {
        fs.writeFileSync(saveRes.filePath, JSON.stringify(data, null, 2), 'utf8');
        return { success: true, filePath: saveRes.filePath };
      }
      return { success: false, canceled: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ============================================
  // FIND PRODUCT DEDICATED WINDOW HANDLERS
  // ============================================
  ipcMain.on('open-find-product-window', (_event, context) => {
    openFindProductWindow(context);
  });

  ipcMain.on('close-find-product-window', () => {
    if (findProductWindow && !findProductWindow.isDestroyed()) {
      findProductWindow.close();
    }
  });

  ipcMain.on('select-find-product', (_event, product) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('product-selected-from-window', product);
    }
    // Keep Find Product window open and focused so user can add multiple items continuously
    if (findProductWindow && !findProductWindow.isDestroyed()) {
      findProductWindow.show();
      findProductWindow.focus();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  try {
    lanServer.stopLanServer();
    db.closeDatabase();
  } catch (err) {
    log.error('Error closing database on quit:', err);
  }
});

app.on('window-all-closed', () => {
  isQuitting = true;
  try {
    db.closeDatabase();
  } catch (err) { }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
