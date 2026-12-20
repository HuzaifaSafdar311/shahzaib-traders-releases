# Shahzaib Traders - Inventory Management System (v2.1.1)

## 📌 Introduction for AI Agents & Developers
This repository contains a **production-ready, enterprise-grade desktop Inventory and Business Management System** built with **Electron** for Shahzaib Traders (wholesale and retail trading enterprise in Pakistan).

This README provides complete architectural, database, security, and workflow context so you can immediately understand how the program works, how data flows, and how modules interact without needing to explore every file from scratch.

---

## 🏗️ 1. Architecture & Tech Stack

- **Framework:** Electron (`^44.7.0`) with Node.js in the main process.
- **Build Tool:** `electron-builder` (`^26.15.3`) targeting Windows (NSIS + Portable installers).
- **Database Layer:**
  - **Primary:** SQLite (`node:sqlite`) with Write-Ahead Logging (`WAL` mode).
  - **Fallback:** Automatic JSON file fallback (`inventory.json` in user data or project root) if native SQLite binary fails to load.
- **Frontend / UI:** Single-Page Application (SPA) built with pure Vanilla HTML5, CSS3, and JavaScript (no heavy frontend frameworks like React/Vue). Icons use inline SVG.
- **Key Dependencies:**
  - `exceljs` (`^4.4.0`) - Advanced styled spreadsheet exports (`.xlsx`).
  - `electron-updater` (`^6.8.11`) - GitHub releases auto-updater.
  - `electron-log` (`^5.4.4`) - Dedicated logging transport.
  - `dotenv` (`^18.0.7`) - Environment variable management.

---

## 📁 2. Directory Structure

```
shahzaib-traders-releases/
├── package.json                 # Electron app config & build settings
├── inventory.db                 # Primary SQLite database (with initial seed data)
├── .env                         # Environment variables (APP_PIN, etc.)
├── src/
│   ├── main.js                  # Electron Main Process (~930 lines): Window lifecycle, IPC handlers, auto-updater
│   ├── preload.js               # ContextBridge Security Bridge: Exposes secure APIs to renderer via window.*API
│   ├── index.html               # Main Renderer SPA UI (~5,500 lines) with Sidebar & Sub-tabs
│   ├── splash/                  # Animated startup splash screen
│   ├── auth/                    # PIN Login screen & keypad logic
│   ├── database/                # Core Data Access Layer
│   │   ├── db.js                # Master SQLite DB module (Units, Products, Purchases, Sales, Returns)
│   │   └── trade-features-db.js # Daily Expenses, Estimates (Kacha Bill), Warranty Claims, Day-End Closings
│   ├── sync/                    # Network Sync
│   │   └── lan-server.js        # Local HTTP Server (Port 3456) for local network/mobile price lookups
│   ├── export/                  # Export Engine
│   │   └── exporter.js          # Universal PDF & Excel (.xlsx) exporters using Electron printToPDF & ExcelJS
│   ├── general-info/            # Master Data Module (Company info, Provinces, Areas, Party Types, Parties)
│   ├── accounts/                # Accounting Module (CRV/CPV Vouchers & Party Ledgers)
│   ├── inventory/               # Inventory renderer scripts & styles
│   ├── sales/                   # Sales renderer scripts & styles
│   ├── reports/                 # Reporting module scripts & styles
│   ├── settings/                # Settings & Database maintenance scripts
│   └── shared/                  # Shared CSS styles & components
└── dist/                        # Build output directory
```

---

## 🔄 3. Data Flow & IPC Communication

The application strictly adheres to Electron security best practices:
- **`contextIsolation: true`** and **`nodeIntegration: false`** are enforced on all `BrowserWindow` instances.
- **IPC Bridge (`src/preload.js`):** The renderer communicates with the main process exclusively through named `contextBridge` APIs:
  - `window.electronAPI` - Inventory, Products, Purchases, Sales, Returns, Exports.
  - `window.salesAPI` - Sales operations.
  - `window.salesReturnAPI` - Sales returns.
  - `window.accountsAPI` - Cash Receipt Vouchers (CRV), Cash Payment Vouchers (CPV), and Party Ledgers.
  - `window.tradeFeaturesAPI` - Expenses, Estimates, Warranty Claims, Day-End Closings.
  - `window.generalInfoAPI` - Company Profile, Provinces, Areas, Party Types, Parties.
  - `window.settingsAPI` - App settings, DB Backup/Restore/Optimize, PIN changes, Ledger clearing.
  - `window.authAPI` - PIN verification and login session management.

---

## 🗄️ 4. Database Schema & Migrations

- **Initialization (`src/database/db.js`):** Creates tables for `units`, `product_types`, `product_categories`, `product_sub_categories`, `products`, `purchases`, `purchase_items`, `sales`, `sale_items`, `sales_returns`, `sale_return_items`, `app_settings`, `company_info`, `provinces`, `areas`, `party_types`, `parties`, `accounts_vouchers`, `expenses`, `chart_of_accounts`, `estimates`, `estimate_items`, `claims`, and `day_end_closings`.
- **Additive Migrations (`runAdditiveMigrations`):** Managed via `PRAGMA user_version` (currently version `7`):
  - v1: `sales.billStatus` column.
  - v2: List Price minus Discount pricing features (`purchasePricingMode`, `purchaseDiscountPercent`, `purchase_items` & `sale_items` columns).
  - v3: `sale_return_items.purchasePrice` & `purchase_items.packSize`.
  - v4: Effective cost backfill and explicit discount percent columns.
  - v5: Sales `profitMethod` (`direct` | `list`).
  - v6: `products.listPrice` column.
  - v7: `purchases.paymentType` (`Credit` | `Cash`).

---

## 🔐 5. Security & Authentication

- **PIN Login:** Requires a 4-digit PIN (default is `1996`, configurable via `.env` or database settings).
- **Crypto Protection:** PIN validation uses `crypto.createHash('sha256')` with `crypto.timingSafeEqual()` to prevent timing attacks.
- **Brute-Force Lockout:** 5 consecutive failed PIN entries trigger a 30-second lockout timer.
- **Protected Actions:** Sensitive actions like "Clear All Ledgers" or "Change App PIN" require re-entering the Master PIN.

---

## 📊 6. Key Business Modules

1. **Inventory & Products:** Supports dual pricing modes (`direct` or `list_discount`), barcode search, stock quantity tracking, min stock / reorder levels, and Urdu titles. Includes an `F1` shortcut for a dedicated Product Lookup window (`find-product.html`).
2. **Purchases & Sales:** Full voucher creation supporting pack quantities, unit quantities, trade discounts, and multi-mode payments (Cash vs. Credit).
3. **Accounts & Ledgers:** Automatic balance tracking for customers and suppliers. Generates Cash Receipt Vouchers (CRV) and Cash Payment Vouchers (CPV) which instantly update party running balances.
4. **Day-End Cash Closing (Sham Ka Hisaab):** Reconciles cash drawer totals (opening cash + cash sales + CRV - CPV - expenses - cash refunds) against actual physical counted cash.
5. **Exports:** Generates professional A4 PDF reports (with company branding, KPI cards, and auto-repeating table headers) and Excel spreadsheets (`.xlsx` via ExcelJS with proper number/currency formatting).
6. **LAN Sync Server:** A built-in lightweight HTTP server (`src/sync/lan-server.js` on port `3456`) that exposes read-only sanitized product and price data to devices on the local shop network.
7. **Auto-Updater:** Uses `electron-updater` with GitHub releases. Automatically performs a pre-update safety backup snapshot of the SQLite database before installing updates.

---

## 🚀 7. Commands & Development

- **Run in Development:**
  ```bash
  npm start
  ```
- **Build Windows Installers (NSIS & Portable):**
  ```bash
  npm run dist
  ```
- **Pack Without Installer:**
  ```bash
  npm run pack
  ```
