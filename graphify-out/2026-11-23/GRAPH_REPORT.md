# Graph Report - shahzaib-traders-releases  (2026-11-23)

## Corpus Check
- 25 files · ~140,619 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 12 file(s) not represented in the graph (top: .css 10, .example 1, (none) 1)

## Summary
- 699 nodes · 1572 edges · 42 communities (35 shown, 7 thin omitted)
- Extraction: 81% EXTRACTED · 19% INFERRED · 0% AMBIGUOUS · INFERRED: 300 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2c06d621`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Database & SQLite Storage Layer
- general-info.js
- Inventory Price Adjustment Modal
- Reports Engine & Analytics Calculations
- sales.js
- Accounts UI & Ledger Management
- Trade Estimates & Claims Workflow
- general-info-db.js
- Reporting UI & Table Markup
- Product Lookup & Search Modal
- Shared Utilities & DOM Helpers
- Export & File System Operations
- Purchase Bill Calculation & Line Items
- Cart Item Pricing & Discounts
- Trade Features & Claims Database
- resetVoucher
- Electron Builder Configuration
- Sales History & Filter Controls
- Project Metadata & Core Dependencies
- Main Electron Process & Window Lifecycle
- initReturnModule
- Application Settings & Database Stats
- Renderer Root & Auto-Updater UI
- initPosCatalog
- renderReturnItemsTable
- Accounts & Financial Vouchers Database
- User Authentication & PIN Pad Login
- Category & Subcategory Management
- showAlert
- Purchase Product Search & Line Math
- Product Master Form & Info Loading
- Development & Build Tooling
- ERP Navigation & Tab Layout Views
- NPM Build & Execution Scripts
- Authentication & App Shell Views
- Circle Brand Logo Badge
- Full Brand Logo Badge
- Logo Brand Icon Graphic
- Logo Text Graphic
- Analytics & Reporting Dashboard View

## God Nodes (most connected - your core abstractions)
1. `bindEvents()` - 31 edges
2. `saveJsonData()` - 24 edges
3. `updateVoucherTotals()` - 24 edges
4. `initPosCatalog()` - 24 edges
5. `setupEventListeners()` - 23 edges
6. `renderItemsTable()` - 23 edges
7. `initReturnModule()` - 23 edges
8. `checkpoint()` - 22 edges
9. `toNum()` - 22 edges
10. `bindEvents()` - 19 edges

## Surprising Connections (you probably didn't know these)
- `Purchase Management UI View` --references--> `Find Product Lookup Modal Dialog`  [EXTRACTED]
  src/index.html → src/find-product/find-product.html
- `Sales Management UI View` --references--> `Find Product Lookup Modal Dialog`  [EXTRACTED]
  src/index.html → src/find-product/find-product.html
- `Login View & Authentication Form` --references--> `ERP Main Application Shell & Navbar`  [EXTRACTED]
  src/auth/login.html → src/index.html
- `ERP Main Application Shell & Navbar` --references--> `Startup Splash Screen`  [EXTRACTED]
  src/index.html → src/splash/splash.html

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Core ERP Business Transaction & Ledger Accounting Flow** — src_index_sales_section, src_index_purchase_section, src_index_inventory_section, src_index_accounts_section [INFERRED 0.95]

## Communities (42 total, 7 thin omitted)

### Community 0 - "Database & SQLite Storage Layer"
Cohesion: 0.07
Nodes (53): backupDatabase(), checkDuplicate(), checkpoint(), clearAllLedgers(), closeDatabase(), DEFAULT_APP_SETTINGS, deleteProduct(), deleteProductCategory() (+45 more)

### Community 1 - "general-info.js"
Cohesion: 0.13
Nodes (37): closeAreaModal(), closeEditCompanyModal(), closePartyModal(), closePartyTypeModal(), closeProvinceModal(), confirmDeleteArea(), confirmDeleteParty(), confirmDeletePartyType() (+29 more)

### Community 2 - "Inventory Price Adjustment Modal"
Cohesion: 0.07
Nodes (26): btnApplyChangePriceModal, btnCancelChangePriceModal, btnCloseChangePriceModal, btnOpenChangePriceModal, btnPurClearDate, btnPurF1, btnToggleAddItem, btnToggleVoucherList (+18 more)

### Community 3 - "Reports Engine & Analytics Calculations"
Cohesion: 0.19
Nodes (27): buildProductMaps(), generateBillWiseProfitReport(), generateBillWisePurchaseReport(), generateBillWiseSalesReport(), generateCashBookReport(), generateCategoryStockReport(), generateCPVReport(), generateCRVReport() (+19 more)

### Community 4 - "sales.js"
Cohesion: 0.16
Nodes (18): doPrintSaleBill(), filterAndRenderModalHistory(), formatThermalDate(), formatThermalPrintDateTime(), getSalePrintStudioValues(), onActivateReturn(), openReceiptModal(), openSaleHistoryPopupModal() (+10 more)

### Community 5 - "Accounts UI & Ledger Management"
Cohesion: 0.22
Nodes (28): bindEvents(), cacheDom(), closePartyHelpModal(), closePrintModal(), executeLedgerPrint(), filterAndRenderHelpParties(), handleDeleteVoucher(), handlePrintLedger() (+20 more)

### Community 6 - "Trade Estimates & Claims Workflow"
Cohesion: 0.15
Nodes (26): addEstimateItem(), closeModal(), convertEstimateToSale(), formatMoney(), init(), initClaimsModule(), initClosingModule(), calcDifference() (+18 more)

### Community 7 - "general-info-db.js"
Cohesion: 0.11
Nodes (12): getAllGeneralInfo(), getAreas(), getCompanyInfo(), getDefaultAreas(), getDefaultCompanyInfo(), getDefaultParties(), getDefaultPartyTypes(), getDefaultProvinces() (+4 more)

### Community 8 - "Reporting UI & Table Markup"
Cohesion: 0.19
Nodes (26): applyDatePreset(), bindEvents(), buildTableMarkup(), cacheDom(), generateActiveReport(), generateFullTableHtml(), getReportExportData(), handleExportExcel() (+18 more)

### Community 9 - "Product Lookup & Search Modal"
Cohesion: 0.12
Nodes (23): addedCounts, allProducts, applyFilters(), btnClearSearch, btnCloseWindow, btnResetFilters, escapeHtml(), f1CategoryFilter (+15 more)

### Community 10 - "Shared Utilities & DOM Helpers"
Cohesion: 0.12
Nodes (13): createTablePagination(), calculateSize(), ensureFooter(), getContainer(), getEmptyState(), getTbody(), render(), escapeHtml() (+5 more)

### Community 11 - "Export & File System Operations"
Cohesion: 0.16
Nodes (18): { app, BrowserWindow, dialog, shell }, cleanText(), escapeHtml(), ExcelJS, exportCatalogPDF(), exportCSV(), exportExcel(), exportGenericReportCSV() (+10 more)

### Community 12 - "Purchase Bill Calculation & Line Items"
Cohesion: 0.22
Nodes (18): addPurchaseLineItem(), applyChangeSubstancePrice(), autoSaveCurrentPurchase(), calculatePurchaseBill(), changePurchaseSlipPage(), closeAddPurchaseModal(), closeChangeSubstancePriceModal(), editPurchaseLineItem() (+10 more)

### Community 13 - "Cart Item Pricing & Discounts"
Cohesion: 0.21
Nodes (21): addCurrentItem(), adjustCartItemQty(), applyDiscountPercentToAll(), applySpecialDiscountToCart(), changeItemDisc(), changeItemDiscAmt(), changeItemQty(), changeItemRate() (+13 more)

### Community 14 - "Trade Features & Claims Database"
Cohesion: 0.12
Nodes (6): getNextClaimNo(), getNextEstimateNo(), getNextExpenseVoucherNo(), saveClaim(), saveEstimate(), saveExpense()

### Community 15 - "resetVoucher"
Cohesion: 0.17
Nodes (23): convertEstimateToPaid(), editSale(), getPartyEntityLabel(), initElements(), initSalesModule(), initSubTabs(), loadAllParties(), loadAndRenderSalesTable() (+15 more)

### Community 16 - "Electron Builder Configuration"
Cohesion: 0.11
Nodes (18): build, appId, copyright, directories, extraResources, files, nsis, productName (+10 more)

### Community 17 - "Sales History & Filter Controls"
Cohesion: 0.22
Nodes (16): applyRateChoice(), applySalesFilter(), bindEvents(), changeSalesHistoryPage(), closeAddSaleModal(), closeBillStatusModal(), executeSaveSale(), handleBillStatusKeydown() (+8 more)

### Community 18 - "Project Metadata & Core Dependencies"
Cohesion: 0.12
Nodes (19): author, dependencies, dotenv@^18.0.7, electron-log@^5.4.4, electron-updater@^6.8.11, exceljs@^4.4.0, description, keywords (+11 more)

### Community 19 - "Main Electron Process & Window Lifecycle"
Cohesion: 0.14
Nodes (13): { app, BrowserWindow, ipcMain, dialog, shell, screen }, { autoUpdater }, checkPinMatch(), createWindow(), crypto, dotenv, fs, getDbFilePath() (+5 more)

### Community 20 - "initReturnModule"
Cohesion: 0.16
Nodes (23): applyReturnsFilter(), cleanInvoiceEmoji(), closeAddReturnModal(), doPrintReturnBill(), getReturnPrintStudioValues(), initReturnElements(), initReturnModule(), loadAndRenderReturnsTable() (+15 more)

### Community 21 - "Application Settings & Database Stats"
Cohesion: 0.33
Nodes (14): init(), initElements(), loadAllSettings(), loadDatabaseStats(), loadSystemInfo(), onActivate(), setupActionButtons(), setupLivePreviewListeners() (+6 more)

### Community 22 - "Renderer Root & Auto-Updater UI"
Cohesion: 0.24
Nodes (7): appEl, init(), initAutoUpdaterUI(), mainTabs, reloadFromDatabase(), switchTab(), updateBadges()

### Community 23 - "initPosCatalog"
Cohesion: 0.24
Nodes (13): addProductToCart(), closeProductLookupModal(), closeRateChoiceModal(), confirmRateChoice(), filterF1ModalProducts(), initPosCatalog(), openProductLookupModal(), openRateChoiceModal() (+5 more)

### Community 24 - "renderReturnItemsTable"
Cohesion: 0.25
Nodes (18): addCurrentReturnItem(), addReturnProductToCart(), adjustReturnCartItemQty(), editReturn(), getFilteredReturnProducts(), initReturnPosCatalog(), removeReturnItem(), renderCatalogPagination() (+10 more)

### Community 25 - "Accounts & Financial Vouchers Database"
Cohesion: 0.33
Nodes (6): deleteVoucher(), getNextVoucherNo(), getPartyLedger(), getVoucherBalanceDelta(), isSupplierParty(), saveVoucher()

### Community 26 - "User Authentication & PIN Pad Login"
Cohesion: 0.42
Nodes (8): appendDigit(), clearError(), clearPin(), deleteDigit(), focusInput(), handlePinSubmit(), showError(), updatePinBoxes()

### Community 27 - "Category & Subcategory Management"
Cohesion: 0.21
Nodes (13): closeCategoryModal(), closeSubCategoryModal(), closeUnitModal(), confirmDeleteCategory(), confirmDeleteSubCategory(), confirmDeleteUnit(), handleSaveCategory(), handleSaveSubCategory() (+5 more)

### Community 28 - "showAlert"
Cohesion: 0.21
Nodes (12): applyPurchaseDateFilter(), closeAddProductModal(), confirmDeletePurchaseVoucher(), openAddSubCategory(), openChangeSubstancePriceModal(), openPurchaseReceiptModal(), renderPurchaseA4Bill(), resetPurchaseForm() (+4 more)

### Community 29 - "Purchase Product Search & Line Math"
Cohesion: 0.39
Nodes (8): closeProductSearchModal(), initPurPricingModeEvents(), openProductSearchModal(), recalculatePurLineListMath(), renderF1ProductSearch(), selectProductForPurchase(), setPurLinePricingMode(), updateLineNetPreview()

### Community 30 - "Product Master Form & Info Loading"
Cohesion: 0.25
Nodes (11): confirmDeleteProduct(), initProductInfoView(), loadProductRecord(), openAddProductModal(), openEditProductModal(), populateProductInfoDropdowns(), renderProductsTable(), resetProductInfoForm() (+3 more)

### Community 31 - "Development & Build Tooling"
Cohesion: 0.29
Nodes (6): devDependencies, electron@^44.7.0, electron-builder@^26.15.3, electron, electron-builder, { contextBridge, ipcRenderer, webFrame }

### Community 32 - "ERP Navigation & Tab Layout Views"
Cohesion: 0.60
Nodes (5): Find Product Lookup Modal Dialog, Ledger & Accounts Management UI View, Inventory & Stock Tracking UI View, Purchase Management UI View, Sales Management UI View

### Community 33 - "NPM Build & Execution Scripts"
Cohesion: 0.40
Nodes (5): scripts, dist, pack, start, test

### Community 35 - "Authentication & App Shell Views"
Cohesion: 0.67
Nodes (3): Login View & Authentication Form, ERP Main Application Shell & Navbar, Startup Splash Screen

## Knowledge Gaps
- **7 isolated node(s):** `Login View & Authentication Form`, `Startup Splash Screen`, `Visual Asset: circle-logo.png`, `Visual Asset: full-logo.png`, `Visual Asset: logo-mark.png` (+2 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 162 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `build` connect `Electron Builder Configuration` to `Project Metadata & Core Dependencies`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `bindEvents()` (e.g. with `addCurrentItem()` and `closeAddSaleModal()`) actually correct?**
  _`bindEvents()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Login View & Authentication Form`, `Startup Splash Screen`, `Visual Asset: circle-logo.png` to the rest of the system?**
  _7 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Database & SQLite Storage Layer` be split into smaller, more focused modules?**
  _Cohesion score 0.07242063492063493 - nodes in this community are weakly interconnected._
- **Why does `electron` connect `Development & Build Tooling` to `Main Electron Process & Window Lifecycle`, `Project Metadata & Core Dependencies`, `Export & File System Operations`?**
  _High betweenness centrality (0.010) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `initPosCatalog()` (e.g. with `closeProductLookupModal()` and `closeRateChoiceModal()`) actually correct?**
  _`initPosCatalog()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `general-info.js` be split into smaller, more focused modules?**
  _Cohesion score 0.13356562137049943 - nodes in this community are weakly interconnected._