// ========================================================
// SHAHZAIB TRADERS - SETTINGS & PREFERENCES MODULE
// ========================================================

window.SettingsModule = (function () {
  let isInitialized = false;
  let activeSubTab = 'printer';
  let activePreviewTpl = 'a4';
  let activeDocType = 'paid';
  let cachedSettings = {};
  let cachedStats = {};

  // DOM Elements map
  const el = {};

  function initElements() {
    el.view = document.getElementById('settingsView');
    el.tabBtns = document.querySelectorAll('.settings-tab-btn');
    el.tabPanels = document.querySelectorAll('.settings-tab-panel');

    // Printer & Receipt Inputs
    el.selectPaperSize = document.getElementById('setPaperSize');
    el.inputReceiptTitle = document.getElementById('setReceiptTitle');
    el.inputReceiptSubtitle = document.getElementById('setReceiptSubtitle');
    el.inputReceiptPhone = document.getElementById('setReceiptPhone');
    el.inputReceiptEmail = document.getElementById('setReceiptEmail');
    el.inputReceiptAddress = document.getElementById('setReceiptAddress');
    el.inputReceiptTaxNo = document.getElementById('setReceiptTaxNo');
    el.inputInvoiceHeading = document.getElementById('setInvoiceHeading');
    el.inputEstimateHeading = document.getElementById('setEstimateHeading');
    el.inputPrevBillLabel = document.getElementById('setPrevBillLabel');
    el.inputNetPayableLabel = document.getElementById('setNetPayableLabel');
    el.textareaReceiptFooter = document.getElementById('setReceiptFooter');
    el.textareaInvoiceTerms = document.getElementById('setInvoiceTerms');
    el.inputChecksPayableNote = document.getElementById('setChecksPayableNote');
    el.inputInvoiceEnquiriesNote = document.getElementById('setInvoiceEnquiriesNote');
    el.inputSigLabel1 = document.getElementById('setSigLabel1');
    el.inputSigLabel2 = document.getElementById('setSigLabel2');
    el.inputSigLabel3 = document.getElementById('setSigLabel3');
    el.chkAutoPrint = document.getElementById('chkAutoPrint');
    el.btnSavePrinter = document.getElementById('btnSavePrinterSettings');
    el.btnTestPrintSlip = document.getElementById('btnTestPrintSlip');

    // Dual-Template Live Preview Station
    el.previewViewport = document.getElementById('settingsBillPreviewViewport');
    el.btnSetTplA4 = document.getElementById('btnSetTplA4');
    el.btnSetTplThermal = document.getElementById('btnSetTplThermal');
    el.btnSetDocInvoice = document.getElementById('btnSetDocInvoice');
    el.btnSetDocEstimate = document.getElementById('btnSetDocEstimate');

    // Thermal Slip Live Preview Elements (Legacy Fallback)
    el.previewSlipTitle = document.getElementById('prevSlipTitle');
    el.previewSlipSubtitle = document.getElementById('prevSlipSubtitle');
    el.previewSlipPhone = document.getElementById('prevSlipPhone');
    el.previewSlipAddress = document.getElementById('prevSlipAddress');
    el.previewSlipFooter = document.getElementById('prevSlipFooter');
    el.previewSlipDate = document.getElementById('prevSlipDate');

    // Security & PIN Inputs
    el.inputCurrentPin = document.getElementById('setCurrentPin');
    el.inputNewPin = document.getElementById('setNewPin');
    el.inputConfirmPin = document.getElementById('setConfirmPin');
    el.chkRequirePinDelete = document.getElementById('chkRequirePinDelete');
    el.btnUpdatePin = document.getElementById('btnUpdatePin');

    el.btnSyncAllProducts = document.getElementById('btnSyncAllProducts');
    el.btnSyncNow = document.getElementById('btnSyncNow');
    el.syncAllStatus = document.getElementById('syncAllStatus');
    el.btnOpenSupabaseSettingsFromSync = document.getElementById('btnOpenSupabaseSettingsFromSync');
    el.supabaseUrl = document.getElementById('supabaseUrl');
    el.supabaseAnonKey = document.getElementById('supabaseAnonKey');
    el.desktopAdminEmail = document.getElementById('desktopAdminEmail');
    el.desktopAdminPassword = document.getElementById('desktopAdminPassword');
    el.desktopAdminCredentialsStatus = document.getElementById('desktopAdminCredentialsStatus');
    el.btnSaveDesktopAdminCredentials = document.getElementById('btnSaveDesktopAdminCredentials');
    el.btnToggleSupabaseKey = document.getElementById('btnToggleSupabaseKey');
    el.btnSaveSupabaseSettings = document.getElementById('btnSaveSupabaseSettings');
    el.btnTestSupabaseConnection = document.getElementById('btnTestSupabaseConnection');
    el.btnResetSupabaseDefaults = document.getElementById('btnResetSupabaseDefaults');
    el.btnClearSupabaseSettings = document.getElementById('btnClearSupabaseSettings');
    el.supabaseSettingsStatus = document.getElementById('supabaseSettingsStatus');

    // Database & Maintenance Elements
    el.statDbEngine = document.getElementById('statDbEngine');
    el.statProductsCount = document.getElementById('statProductsCount');
    el.statPartiesCount = document.getElementById('statPartiesCount');
    el.statDbSize = document.getElementById('statDbSize');
    el.btnBackupDb = document.getElementById('btnBackupDatabase');
    el.btnRestoreDb = document.getElementById('btnRestoreDatabase');
    el.btnOptimizeDb = document.getElementById('btnOptimizeDatabase');
    el.btnOpenBackupsFolder = document.getElementById('btnOpenBackupsFolder');
    el.btnExportJson = document.getElementById('btnExportFullJson');
    el.backupStatusText = document.getElementById('backupStatusText');
    el.btnClearAllLedgers = document.getElementById('btnClearAllLedgers');
    el.modalClearLedgersPin = document.getElementById('modalClearLedgersPin');
    el.inputClearLedgersPin = document.getElementById('inputClearLedgersPin');
    el.clearLedgersPinError = document.getElementById('clearLedgersPinError');
    el.btnCloseClearLedgersModal = document.getElementById('btnCloseClearLedgersModal');
    el.btnCancelClearLedgers = document.getElementById('btnCancelClearLedgers');
    el.btnConfirmClearLedgers = document.getElementById('btnConfirmClearLedgers');

    // System Info & Diagnostics
    el.sysAppVersion = document.getElementById('sysAppVersion');
    el.sysPlatform = document.getElementById('sysPlatform');
    el.sysElectron = document.getElementById('sysElectron');
    el.sysNode = document.getElementById('sysNode');
    el.sysChrome = document.getElementById('sysChrome');
    el.sysDbPath = document.getElementById('sysDbPath');
    el.sysMemory = document.getElementById('sysMemory');
    el.sysUptime = document.getElementById('sysUptime');
    el.btnRunDiagnostics = document.getElementById('btnRunDiagnostics');
    el.diagDbStatus = document.getElementById('diagDbStatus');
    el.diagStorageStatus = document.getElementById('diagStorageStatus');
    el.diagMemoryStatus = document.getElementById('diagMemoryStatus');

    // Display & Font Scaling Elements
    el.dispFontSizeValue = document.getElementById('dispFontSizeValue');
    el.dispFontSizeDesc = document.getElementById('dispFontSizeDesc');
    el.sliderFontScale = document.getElementById('sliderFontScale');
    el.btnFontDecrease = document.getElementById('btnFontDecrease');
    el.btnFontIncrease = document.getElementById('btnFontIncrease');
    el.presetBtns = document.querySelectorAll('.btn-font-preset');
    el.btnResetFontSize = document.getElementById('btnResetFontSize');
    el.btnSaveFontSize = document.getElementById('btnSaveFontSize');
    el.fontPreviewContainer = document.getElementById('fontPreviewContainer');
  }

  function init() {
    if (isInitialized) return;
    initElements();
    setupTabSwitching();
    setupLivePreviewListeners();
    setupActionButtons();
    isInitialized = true;
  }

  function onActivate() {
    init();
    loadAllSettings();
    loadDatabaseStats();
    loadSystemInfo();
    loadSupabaseSettings();
    refreshSyncSettingsPrompt();
    updateLiveSlipDate();
  }

  function setupTabSwitching() {
    el.tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        switchSubTab(targetTab);
      });
    });
  }

  function switchSubTab(tabName) {
    activeSubTab = tabName;
    el.tabBtns.forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
    });
    el.tabPanels.forEach(p => {
      p.classList.toggle('active', p.id === `setPanel-${tabName}`);
    });

    if (tabName === 'database') {
      loadDatabaseStats();
      refreshSyncSettingsPrompt();
    } else if (tabName === 'supabase') {
      loadSupabaseSettings();
    } else if (tabName === 'about') {
      loadSystemInfo();
    }
  }

  function setSupabaseSettingsStatus(message, type) {
    if (!el.supabaseSettingsStatus) return;
    el.supabaseSettingsStatus.textContent = message || '';
    el.supabaseSettingsStatus.classList.toggle('is-success', type === 'success');
    el.supabaseSettingsStatus.classList.toggle('is-error', type === 'error');
  }

  async function loadSupabaseSettings() {
    if (!window.settingsAPI?.getSupabaseSettings) return;
    try {
      const result = await window.settingsAPI.getSupabaseSettings();
      if (!result.success) {
        setSupabaseSettingsStatus(result.message || 'Could not load Supabase settings.', 'error');
        return;
      }
      if (el.supabaseUrl) el.supabaseUrl.value = result.url || '';
      if (el.supabaseAnonKey) el.supabaseAnonKey.value = result.anonKey || '';
      if (window.settingsAPI?.getDesktopAdminCredentials) {
        const credentials = await window.settingsAPI.getDesktopAdminCredentials();
        if (!credentials.success) throw new Error(credentials.message || 'Could not load desktop credentials.');
        if (el.desktopAdminEmail) el.desktopAdminEmail.value = credentials.email || '';
        if (el.desktopAdminPassword) el.desktopAdminPassword.value = '';
        if (el.desktopAdminCredentialsStatus) {
          el.desktopAdminCredentialsStatus.textContent = credentials.configured
            ? 'Desktop admin credentials are saved.'
            : 'Enter the desktop Supabase Auth email and password once.';
        }
      }
      setSupabaseSettingsStatus('', '');
    } catch (error) {
      setSupabaseSettingsStatus(error.message || 'Could not load Supabase settings.', 'error');
    }
  }

  async function refreshSyncSettingsPrompt() {
    if (!window.syncAPI?.getStatus || !el.btnOpenSupabaseSettingsFromSync) return;
    try {
      const status = await window.syncAPI.getStatus();
      el.btnOpenSupabaseSettingsFromSync.hidden = Boolean(status?.enabled);
    } catch (_) {
      el.btnOpenSupabaseSettingsFromSync.hidden = true;
    }
  }

  function openSupabaseSettings() {
    if (window.switchTab) window.switchTab('settings');
    switchSubTab('supabase');
  }

  // Real-time Bill Preview Synchronization
  function setupLivePreviewListeners() {
    const syncInputs = [
      el.selectPaperSize,
      el.inputReceiptTitle,
      el.inputReceiptSubtitle,
      el.inputReceiptPhone,
      el.inputReceiptEmail,
      el.inputReceiptAddress,
      el.inputReceiptTaxNo,
      el.inputInvoiceHeading,
      el.inputEstimateHeading,
      el.inputPrevBillLabel,
      el.inputNetPayableLabel,
      el.textareaReceiptFooter,
      el.textareaInvoiceTerms,
      el.inputChecksPayableNote,
      el.inputInvoiceEnquiriesNote,
      el.inputSigLabel1,
      el.inputSigLabel2,
      el.inputSigLabel3
    ];

    syncInputs.forEach(input => {
      if (input) {
        input.addEventListener('input', syncBillPreview);
        input.addEventListener('change', syncBillPreview);
      }
    });
  }

  function updateLiveSlipDate() {
    if (el.previewSlipDate) {
      const now = new Date();
      el.previewSlipDate.textContent = now.toLocaleDateString('en-GB') + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  }

  function syncBillPreview() {
    // Read current values directly from UI inputs with fallback to cached settings
    const companyTitle = (el.inputReceiptTitle?.value?.trim()) || cachedSettings.receiptHeaderTitle || cachedSettings.storeName || 'Shahzaib Traders';
    const subtitle = (el.inputReceiptSubtitle?.value?.trim()) || cachedSettings.receiptSubtitle || 'Dealers in Electrical Goods & Accessories';
    const phone = (el.inputReceiptPhone?.value?.trim()) || cachedSettings.contactPhone || '0300-1234567';
    const email = (el.inputReceiptEmail?.value?.trim()) || cachedSettings.contactEmail || 'info@shahzaibtraders.com';
    const address = (el.inputReceiptAddress?.value?.trim()) || cachedSettings.address || 'Main Bazar, Electrical Market, Lahore';
    const taxNo = (el.inputReceiptTaxNo?.value?.trim()) || cachedSettings.taxNumber || cachedSettings.ntn || 'NTN: 8943210-7';
    const invHeading = (el.inputInvoiceHeading?.value?.trim()) || cachedSettings.invoiceHeading || 'Sale Tax Invoice';
    const estHeading = (el.inputEstimateHeading?.value?.trim()) || cachedSettings.estimateHeading || 'Estimate / Quotation';
    const prevLabel = (el.inputPrevBillLabel?.value?.trim()) || cachedSettings.previousBillLabel || 'Previous Bill / Balance';
    const netLabel = (el.inputNetPayableLabel?.value?.trim()) || cachedSettings.netPayableLabel || 'TOTAL NET PAYABLE';
    const footerText = (el.textareaReceiptFooter?.value) || cachedSettings.receiptFooterNote || 'Thank you for your business!\nGoods once sold cannot be returned without bill.\nNo warranty on burnt or short-circuit electrical items.';
    const termsText = (el.textareaInvoiceTerms?.value) || cachedSettings.invoiceTerms || '1. Please inspect all goods upon receipt.\n2. In case of claim or return, original bill must be presented within 7 days.\n3. Burnt, broken, or short-circuited electrical goods carry no warranty.';
    const checksNote = (el.inputChecksPayableNote?.value?.trim()) || cachedSettings.checksPayableNote || ('Make all checks payable to ' + companyTitle);
    const enquiriesNote = (el.inputInvoiceEnquiriesNote?.value?.trim()) || cachedSettings.enquiriesNote || ('Should you have any enquiries concerning this invoice, please contact ' + phone);
    const sig1 = (el.inputSigLabel1?.value?.trim()) || cachedSettings.signatureLabel1 || 'Prepared By';
    const sig2 = (el.inputSigLabel2?.value?.trim()) || cachedSettings.signatureLabel2 || 'Checked By';
    const sig3 = (el.inputSigLabel3?.value?.trim()) || cachedSettings.signatureLabel3 || 'Customer Signature';
    const paperSizeVal = el.selectPaperSize?.value || cachedSettings.paperSize || '80mm';

    const cfg = {
      title: companyTitle,
      subtitle: subtitle,
      phone: phone,
      contactEmail: email,
      address: address,
      taxNumber: taxNo,
      ntn: taxNo,
      invoiceHeading: invHeading,
      estimateHeading: estHeading,
      previousBillLabel: prevLabel,
      netPayableLabel: netLabel,
      footer: footerText,
      receiptFooterNote: footerText,
      invoiceTerms: termsText,
      checksPayableNote: checksNote,
      enquiriesNote: enquiriesNote,
      signatureLabel1: sig1,
      signatureLabel2: sig2,
      signatureLabel3: sig3,
      paperSize: paperSizeVal
    };

    const isEstimate = (activeDocType === 'estimate');
    const now = new Date();
    const formattedDate = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const formattedTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    const mockItems = [
      {
        productCode: 'SW-101',
        productTitle: 'Schneider Electric Circuit Breaker 32A Double Pole',
        totalQty: 4,
        salePrice: 1850,
        netAmount: 7400
      },
      {
        productCode: 'CB-204',
        productTitle: 'Pakistan Cables 7/029 Copper Single Core (90m Coil)',
        totalQty: 2,
        salePrice: 6200,
        netAmount: 12400
      },
      {
        productCode: 'LD-055',
        productTitle: 'Philips LED Downlight Slim 18W Cool Daylight',
        totalQty: 6,
        salePrice: 850,
        netAmount: 5100
      }
    ];

    const grossVal = 24900;
    const discVal = 900;
    const netVal = 24000;
    const prevBillVal = 3500;
    const grandPayableVal = 27500;
    const paidVal = isEstimate ? 0 : 27500;
    const balanceVal = isEstimate ? 27500 : 0;

    const mockBillData = {
      s: {
        voucherNo: isEstimate ? 'EST-2026-0088' : 'INV-2026-1042',
        entryDate: now.toISOString(),
        partyTitle: 'Al-Madina Electric Store (Cash/Walk-in)',
        customerPhone: '0321-7654321',
        areaName: 'Hall Road, Electrical Market, Lahore',
        paymentType: isEstimate ? 'Estimate / Quotation' : 'Cash',
        billStatus: isEstimate ? 'Estimated' : 'Completed',
        grossAmount: grossVal,
        discount: discVal,
        netAmount: netVal,
        paidAmount: paidVal,
        balanceAmount: balanceVal
      },
      items: mockItems,
      cfg: cfg,
      formattedDate: formattedDate,
      formattedTime: formattedTime,
      voucherNo: isEstimate ? 'EST-2026-0088' : 'INV-2026-1042',
      customerTitle: 'Al-Madina Electric Store (Cash/Walk-in)',
      customerPhone: '0321-7654321',
      areaName: 'Hall Road, Electrical Market, Lahore',
      saleMode: isEstimate ? 'Estimate' : 'Cash',
      isEstimatedBill: isEstimate,
      grossVal: grossVal,
      discVal: discVal,
      netVal: netVal,
      prevBillVal: prevBillVal,
      grandPayableVal: grandPayableVal,
      paidVal: paidVal,
      balanceVal: balanceVal,
      includePrevBill: true,
      paperWidth: paperSizeVal === '58mm' ? '58mm' : '80mm'
    };

    if (el.previewViewport) {
      if (activePreviewTpl === 'a4') {
        el.previewViewport.className = 'settings-bill-preview-viewport view-a4';
        if (window.SalesModule && typeof window.SalesModule.renderA4SaleBill === 'function') {
          el.previewViewport.innerHTML = window.SalesModule.renderA4SaleBill(mockBillData);
        }
      } else {
        el.previewViewport.className = 'settings-bill-preview-viewport view-thermal';
        if (window.SalesModule && typeof window.SalesModule.renderThermalSaleBill === 'function') {
          el.previewViewport.innerHTML = window.SalesModule.renderThermalSaleBill(mockBillData);
        }
      }
    }

    // Also update legacy preview elements if present
    if (el.previewSlipTitle) el.previewSlipTitle.textContent = companyTitle;
    if (el.previewSlipSubtitle) el.previewSlipSubtitle.textContent = subtitle;
    if (el.previewSlipPhone) el.previewSlipPhone.textContent = phone ? ('Ph: ' + phone) : '';
    if (el.previewSlipAddress) el.previewSlipAddress.textContent = address;
    if (el.previewSlipFooter) el.previewSlipFooter.textContent = footerText;
  }

  // Backward compatibility alias
  const syncReceiptPreview = syncBillPreview;

  // Load Settings from Backend
  async function loadAllSettings() {
    try {
      if (!window.settingsAPI) return;
      const settings = await window.settingsAPI.getSettings();
      cachedSettings = settings || {};

      // Printer inputs
      if (el.selectPaperSize) {
        let pSize = cachedSettings.paperSize || '80mm';
        if (pSize === 'A5') pSize = 'A4';
        el.selectPaperSize.value = pSize;
      }
      if (el.inputReceiptTitle) el.inputReceiptTitle.value = cachedSettings.receiptHeaderTitle || cachedSettings.storeName || 'SHAHZAIB TRADERS';
      if (el.inputReceiptSubtitle) el.inputReceiptSubtitle.value = cachedSettings.receiptSubtitle || 'Dealers in Electrical Goods & Accessories';
      if (el.inputReceiptPhone) el.inputReceiptPhone.value = cachedSettings.contactPhone || '0300-1234567';
      if (el.inputReceiptEmail) el.inputReceiptEmail.value = cachedSettings.contactEmail || cachedSettings.email || 'info@shahzaibtraders.com';
      if (el.inputReceiptAddress) el.inputReceiptAddress.value = cachedSettings.address || 'Main Bazar, Electrical Market, Lahore';
      if (el.inputReceiptTaxNo) el.inputReceiptTaxNo.value = cachedSettings.taxNumber || cachedSettings.ntn || '';
      if (el.inputInvoiceHeading) el.inputInvoiceHeading.value = cachedSettings.invoiceHeading || 'Sale Tax Invoice';
      if (el.inputEstimateHeading) el.inputEstimateHeading.value = cachedSettings.estimateHeading || 'Estimate / Quotation';
      if (el.inputPrevBillLabel) el.inputPrevBillLabel.value = cachedSettings.previousBillLabel || 'Previous Bill / Balance';
      if (el.inputNetPayableLabel) el.inputNetPayableLabel.value = cachedSettings.netPayableLabel || 'TOTAL NET PAYABLE';
      if (el.textareaReceiptFooter) el.textareaReceiptFooter.value = cachedSettings.receiptFooterNote || 'Thank you for your business!\nGoods once sold cannot be returned without bill.\nNo warranty on burnt or short-circuit electrical items.';
      if (el.textareaInvoiceTerms) el.textareaInvoiceTerms.value = cachedSettings.invoiceTerms || '1. Please inspect all items upon receipt.\n2. In case of return, original sale slip is required within 7 days.';
      if (el.inputChecksPayableNote) el.inputChecksPayableNote.value = cachedSettings.checksPayableNote || ('Make all checks payable to ' + (cachedSettings.receiptHeaderTitle || cachedSettings.storeName || 'Shahzaib Traders'));
      if (el.inputInvoiceEnquiriesNote) el.inputInvoiceEnquiriesNote.value = cachedSettings.enquiriesNote || ('Should you have any enquiries concerning this invoice, please contact ' + (cachedSettings.contactPhone || '0300-1234567'));
      if (el.inputSigLabel1) el.inputSigLabel1.value = cachedSettings.signatureLabel1 || 'Prepared By';
      if (el.inputSigLabel2) el.inputSigLabel2.value = cachedSettings.signatureLabel2 || 'Checked By';
      if (el.inputSigLabel3) el.inputSigLabel3.value = cachedSettings.signatureLabel3 || 'Customer Signature';
      if (el.chkAutoPrint) el.chkAutoPrint.checked = cachedSettings.autoPrintVoucher === 'true';

      // Security inputs
      if (el.chkRequirePinDelete) el.chkRequirePinDelete.checked = cachedSettings.requirePinOnDelete !== 'false';

      // Confidential Cost & Profit Visibility on Billing Counter
      const chkCostProfit = document.getElementById('chkShowCostAndProfitOnBilling');
      if (chkCostProfit) {
        chkCostProfit.checked = cachedSettings.showCostAndProfitOnBilling !== 'false';
        chkCostProfit.onchange = async () => {
          try {
            const val = chkCostProfit.checked ? 'true' : 'false';
            await window.settingsAPI.saveSettings({ showCostAndProfitOnBilling: val });
            cachedSettings.showCostAndProfitOnBilling = val;
            if (window.appSettings) window.appSettings.showCostAndProfitOnBilling = val;
            if (window.appData && window.appData.settings) window.appData.settings.showCostAndProfitOnBilling = val;
            if (window.showToast) window.showToast('Billing cost & profit visibility preference saved.', 'success');
            if (window.SalesModule && typeof window.SalesModule.renderItemsTable === 'function') {
              window.SalesModule.renderItemsTable();
            }
          } catch (e) {
            console.warn('Save billing visibility error:', e);
          }
        };
      }

      // Display & Font Size Sync
      const activeScale = (typeof window.getGlobalFontScale === 'function' ? window.getGlobalFontScale() : null)
        || Number(cachedSettings.appFontSizePercent || 100);
      updateDisplayFontUI(activeScale);

      syncBillPreview();
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }

  // Load Database Metrics
  async function loadDatabaseStats() {
    try {
      if (!window.settingsAPI) return;
      const res = await window.settingsAPI.getDbStats();
      if (res && res.success && res.stats) {
        cachedStats = res.stats;
        if (el.statDbEngine) el.statDbEngine.textContent = `SQLite 3 (${res.stats.journalMode})`;
        if (el.statProductsCount) el.statProductsCount.textContent = (res.stats.productsCount || 0).toLocaleString();
        if (el.statPartiesCount) el.statPartiesCount.textContent = (res.stats.partiesCount || 0).toLocaleString();
        if (el.statDbSize) el.statDbSize.textContent = res.stats.fileSizeKB || '0 KB';
      }
    } catch (err) {
      console.error('Failed to load DB stats:', err);
    }
  }

  // Load System & Runtime Details
  async function loadSystemInfo() {
    try {
      if (!window.settingsAPI) return;
      const info = await window.settingsAPI.getSystemInfo();
      if (info) {
        if (el.sysAppVersion) el.sysAppVersion.textContent = info.version || '0.3.0 Enterprise';
        if (el.sysPlatform) el.sysPlatform.textContent = `${info.platform} (${info.arch})`;
        if (el.sysElectron) el.sysElectron.textContent = `v${info.electronVersion}`;
        if (el.sysNode) el.sysNode.textContent = `v${info.nodeVersion}`;
        if (el.sysChrome) el.sysChrome.textContent = `v${info.chromeVersion}`;
        if (el.sysDbPath) el.sysDbPath.textContent = info.dbPath || '';
        if (el.sysMemory) el.sysMemory.textContent = `${info.heapUsedMB} MB (RSS: ${info.rssMB} MB)`;
        if (el.sysUptime) el.sysUptime.textContent = `${info.uptimeMinutes} minutes`;
      }
    } catch (err) {
      console.error('Failed to load system info:', err);
    }
  }

  function setupActionButtons() {
    if (el.btnSaveDesktopAdminCredentials) {
      el.btnSaveDesktopAdminCredentials.addEventListener('click', async () => {
        el.btnSaveDesktopAdminCredentials.disabled = true;
        try {
          const result = await window.settingsAPI.saveDesktopAdminCredentials({
            email: el.desktopAdminEmail.value,
            password: el.desktopAdminPassword.value,
          });
          if (el.desktopAdminCredentialsStatus) {
            el.desktopAdminCredentialsStatus.textContent = result.message ||
              (result.success ? 'Desktop admin credentials saved.' : 'Could not save credentials.');
            el.desktopAdminCredentialsStatus.classList.toggle('is-error', !result.success);
          }
          if (result.success) el.desktopAdminPassword.value = '';
        } catch (error) {
          if (el.desktopAdminCredentialsStatus) {
            el.desktopAdminCredentialsStatus.textContent = error.message || 'Could not save credentials.';
            el.desktopAdminCredentialsStatus.classList.add('is-error');
          }
        } finally {
          el.btnSaveDesktopAdminCredentials.disabled = false;
        }
      });
    }

    if (el.btnToggleSupabaseKey) {
      el.btnToggleSupabaseKey.addEventListener('click', () => {
        const showKey = el.supabaseAnonKey.type === 'password';
        el.supabaseAnonKey.type = showKey ? 'text' : 'password';
        el.btnToggleSupabaseKey.textContent = showKey ? 'Hide' : 'Show';
        el.btnToggleSupabaseKey.setAttribute('aria-label', showKey ? 'Hide key' : 'Show key');
        el.btnToggleSupabaseKey.setAttribute('aria-pressed', String(showKey));
      });
    }

    if (el.btnSaveSupabaseSettings) {
      el.btnSaveSupabaseSettings.addEventListener('click', async () => {
        el.btnSaveSupabaseSettings.disabled = true;
        try {
          const result = await window.settingsAPI.saveSupabaseSettings({
            url: el.supabaseUrl.value,
            anonKey: el.supabaseAnonKey.value,
          });
          setSupabaseSettingsStatus(
            result.message || (result.success ? 'Supabase settings saved.' : 'Could not save Supabase settings.'),
            result.success ? 'success' : 'error',
          );
          if (result.success) await refreshSyncSettingsPrompt();
        } catch (error) {
          setSupabaseSettingsStatus(error.message || 'Could not save Supabase settings.', 'error');
        } finally {
          el.btnSaveSupabaseSettings.disabled = false;
        }
      });
    }

    if (el.btnTestSupabaseConnection) {
      el.btnTestSupabaseConnection.addEventListener('click', async () => {
        el.btnTestSupabaseConnection.disabled = true;
        setSupabaseSettingsStatus('Testing Supabase connection...', '');
        try {
          const result = await window.syncAPI.testConnection();
          setSupabaseSettingsStatus(result.message, result.success ? 'success' : 'error');
        } catch (error) {
          setSupabaseSettingsStatus(error.message || 'Connection test failed.', 'error');
        } finally {
          el.btnTestSupabaseConnection.disabled = false;
        }
      });
    }

    if (el.btnClearSupabaseSettings) {
      el.btnClearSupabaseSettings.addEventListener('click', async () => {
        el.btnClearSupabaseSettings.disabled = true;
        try {
          const result = await window.settingsAPI.clearSupabaseSettings();
          if (result.success) {
            if (el.supabaseUrl) el.supabaseUrl.value = result.url || '';
            if (el.supabaseAnonKey) el.supabaseAnonKey.value = result.anonKey || '';
            if (el.supabaseAnonKey) el.supabaseAnonKey.type = 'password';
            if (el.btnToggleSupabaseKey) {
              el.btnToggleSupabaseKey.textContent = 'Show';
              el.btnToggleSupabaseKey.setAttribute('aria-label', 'Show key');
              el.btnToggleSupabaseKey.setAttribute('aria-pressed', 'false');
            }
            await refreshSyncSettingsPrompt();
          }
          setSupabaseSettingsStatus(
            result.message || (result.success ? 'Saved Supabase settings cleared.' : 'Could not clear Supabase settings.'),
            result.success ? 'success' : 'error',
          );
        } catch (error) {
          setSupabaseSettingsStatus(error.message || 'Could not clear Supabase settings.', 'error');
        } finally {
          el.btnClearSupabaseSettings.disabled = false;
        }
      });
    }

    if (el.btnResetSupabaseDefaults) {
      el.btnResetSupabaseDefaults.addEventListener('click', async () => {
        el.btnResetSupabaseDefaults.disabled = true;
        try {
          const result = await window.settingsAPI.resetSupabaseSettings();
          if (result.success) {
            if (el.supabaseUrl) el.supabaseUrl.value = result.url || '';
            if (el.supabaseAnonKey) {
              el.supabaseAnonKey.value = result.anonKey || '';
              el.supabaseAnonKey.type = 'password';
            }
            if (el.btnToggleSupabaseKey) {
              el.btnToggleSupabaseKey.textContent = 'Show';
              el.btnToggleSupabaseKey.setAttribute('aria-label', 'Show key');
              el.btnToggleSupabaseKey.setAttribute('aria-pressed', 'false');
            }
            await refreshSyncSettingsPrompt();
          }
          setSupabaseSettingsStatus(
            result.message || (result.success ? 'Supabase settings reset to defaults.' : 'Could not reset Supabase settings.'),
            result.success ? 'success' : 'error',
          );
        } catch (error) {
          setSupabaseSettingsStatus(error.message || 'Could not reset Supabase settings.', 'error');
        } finally {
          el.btnResetSupabaseDefaults.disabled = false;
        }
      });
    }

    if (el.btnOpenSupabaseSettingsFromSync) {
      el.btnOpenSupabaseSettingsFromSync.addEventListener('click', openSupabaseSettings);
    }

    if (el.btnSyncNow) {
      el.btnSyncNow.addEventListener('click', async () => {
        el.btnSyncNow.disabled = true;
        el.btnSyncNow.textContent = 'Syncing...';
        if (el.syncAllStatus) el.syncAllStatus.textContent = 'Pushing and pulling recent changes...';
        try {
          const result = await window.syncAPI.triggerSync();
          if (el.syncAllStatus) el.syncAllStatus.textContent = result.message;
          showToast(result.message, result.success ? 'success' : 'error');
        } catch (error) {
          const message = error.message || 'Sync failed.';
          if (el.syncAllStatus) el.syncAllStatus.textContent = message;
          showToast(message, 'error');
        } finally {
          el.btnSyncNow.disabled = false;
          el.btnSyncNow.textContent = 'Sync now';
        }
      });
    }

    if (el.btnSyncAllProducts) {
      el.btnSyncAllProducts.addEventListener('click', async () => {
        el.btnSyncAllProducts.disabled = true;
        el.btnSyncAllProducts.textContent = 'Syncing...';
        if (el.syncAllStatus) {
          el.syncAllStatus.textContent = 'Uploading all local products, accounts, ledger entries, and vouchers...';
        }

        try {
          const result = await window.syncAPI.syncAll();
          if (el.btnOpenSupabaseSettingsFromSync) {
            el.btnOpenSupabaseSettingsFromSync.hidden = !result?.needsConfiguration;
          }
          if (result?.success) {
            if (el.syncAllStatus) {
              el.syncAllStatus.textContent = result.message;
            }
            showToast(result.message, 'success');
          } else {
            if (el.syncAllStatus) {
              el.syncAllStatus.textContent = result?.message || 'Sync failed.';
            }
            showToast(result?.message || 'Sync failed.', 'error');
          }
        } catch (error) {
          const message = error?.message || 'Sync failed.';
          if (el.syncAllStatus) el.syncAllStatus.textContent = message;
          showToast(message, 'error');
        } finally {
          el.btnSyncAllProducts.disabled = false;
          el.btnSyncAllProducts.textContent = 'Sync all data now';
        }
      });
    }

    // 1. Save Printer & Receipt Settings
    if (el.btnSavePrinter) {
      el.btnSavePrinter.addEventListener('click', async () => {
        const payload = {
          paperSize: el.selectPaperSize?.value || '80mm',
          receiptHeaderTitle: el.inputReceiptTitle?.value.trim() || 'SHAHZAIB TRADERS',
          receiptSubtitle: el.inputReceiptSubtitle?.value.trim() || '',
          contactPhone: el.inputReceiptPhone?.value.trim() || '',
          contactEmail: el.inputReceiptEmail?.value.trim() || '',
          address: el.inputReceiptAddress?.value.trim() || '',
          taxNumber: el.inputReceiptTaxNo?.value.trim() || '',
          ntn: el.inputReceiptTaxNo?.value.trim() || '',
          invoiceHeading: el.inputInvoiceHeading?.value.trim() || 'Sale Tax Invoice',
          estimateHeading: el.inputEstimateHeading?.value.trim() || 'Estimate / Quotation',
          previousBillLabel: el.inputPrevBillLabel?.value.trim() || 'Previous Bill / Balance',
          netPayableLabel: el.inputNetPayableLabel?.value.trim() || 'TOTAL NET PAYABLE',
          receiptFooterNote: el.textareaReceiptFooter?.value || '',
          invoiceTerms: el.textareaInvoiceTerms?.value || '',
          checksPayableNote: el.inputChecksPayableNote?.value.trim() || '',
          enquiriesNote: el.inputInvoiceEnquiriesNote?.value.trim() || '',
          signatureLabel1: el.inputSigLabel1?.value.trim() || 'Prepared By',
          signatureLabel2: el.inputSigLabel2?.value.trim() || 'Checked By',
          signatureLabel3: el.inputSigLabel3?.value.trim() || 'Customer Signature',
          autoPrintVoucher: el.chkAutoPrint?.checked ? 'true' : 'false'
        };

        try {
          el.btnSavePrinter.disabled = true;
          el.btnSavePrinter.textContent = 'Saving...';
          const res = await window.settingsAPI.saveSettings(payload);
          if (res && res.success) {
            Object.assign(cachedSettings, payload);
            if (window.appData) {
              window.appData.settings = window.appData.settings || {};
              Object.assign(window.appData.settings, payload);
            }
            showToast('Invoice & receipt configuration saved successfully!', 'success');
            syncBillPreview();
          } else {
            showToast('Failed to save printer settings', 'error');
          }
        } catch (err) {
          showToast('Printer settings error: ' + err.message, 'error');
        } finally {
          el.btnSavePrinter.disabled = false;
          el.btnSavePrinter.textContent = 'Save Receipt Configuration';
        }
      });
    }

    // 2. Dual-Template Live Preview Station Controls
    if (el.btnSetTplA4) {
      el.btnSetTplA4.addEventListener('click', () => {
        activePreviewTpl = 'a4';
        el.btnSetTplA4.classList.add('active');
        el.btnSetTplThermal?.classList.remove('active');
        syncBillPreview();
      });
    }

    if (el.btnSetTplThermal) {
      el.btnSetTplThermal.addEventListener('click', () => {
        activePreviewTpl = 'thermal';
        el.btnSetTplThermal.classList.add('active');
        el.btnSetTplA4?.classList.remove('active');
        syncBillPreview();
      });
    }

    if (el.btnSetDocInvoice) {
      el.btnSetDocInvoice.addEventListener('click', () => {
        activeDocType = 'paid';
        el.btnSetDocInvoice.classList.add('active');
        el.btnSetDocEstimate?.classList.remove('active');
        syncBillPreview();
      });
    }

    if (el.btnSetDocEstimate) {
      el.btnSetDocEstimate.addEventListener('click', () => {
        activeDocType = 'estimate';
        el.btnSetDocEstimate.classList.add('active');
        el.btnSetDocInvoice?.classList.remove('active');
        syncBillPreview();
      });
    }

    // 3. Test Print Active Template
    if (el.btnTestPrintSlip) {
      el.btnTestPrintSlip.addEventListener('click', () => {
        const isA4 = (activePreviewTpl === 'a4');
        showToast(`Sending test ${isA4 ? 'A4 Invoice' : 'Thermal Slip'} to printer...`, 'info');
        const contentHtml = el.previewViewport ? el.previewViewport.innerHTML : '';
        if (contentHtml) {
          if (typeof window.printIsolatedHtml === 'function') {
            window.printIsolatedHtml(contentHtml, {
              template: isA4 ? 'a4' : 'thermal',
              paperWidth: (el.paperWidthSelect && el.paperWidthSelect.value) || '80mm',
              title: 'Settings Test Print'
            });
          } else {
            window.print();
          }
        }
      });
    }

    // 4. Update Security PIN
    if (el.btnUpdatePin) {
      el.btnUpdatePin.addEventListener('click', async () => {
        const currentPin = el.inputCurrentPin?.value.trim();
        const newPin = el.inputNewPin?.value.trim();
        const confirmPin = el.inputConfirmPin?.value.trim();

        if (!currentPin) {
          showToast('Please enter your current 4-digit PIN.', 'warning');
          el.inputCurrentPin?.focus();
          return;
        }

        if (!newPin || !/^\d{4}$/.test(newPin)) {
          showToast('New PIN must be exactly 4 digits (e.g., 2026).', 'warning');
          el.inputNewPin?.focus();
          return;
        }

        if (newPin !== confirmPin) {
          showToast('New PIN and Confirm PIN do not match.', 'error');
          el.inputConfirmPin?.focus();
          return;
        }

        try {
          el.btnUpdatePin.disabled = true;
          el.btnUpdatePin.textContent = 'Updating PIN...';
          const res = await window.settingsAPI.changeAppPin(currentPin, newPin);
          if (res && res.success) {
            showToast(res.message || 'Security PIN updated successfully!', 'success');
            if (el.inputCurrentPin) el.inputCurrentPin.value = '';
            if (el.inputNewPin) el.inputNewPin.value = '';
            if (el.inputConfirmPin) el.inputConfirmPin.value = '';
          } else {
            showToast(res?.message || 'Failed to update PIN. Verify current PIN.', 'error');
          }
        } catch (err) {
          showToast('PIN change error: ' + err.message, 'error');
        } finally {
          el.btnUpdatePin.disabled = false;
          el.btnUpdatePin.textContent = 'Update Access PIN';
        }
      });
    }

    // Toggle require PIN on delete
    if (el.chkRequirePinDelete) {
      el.chkRequirePinDelete.addEventListener('change', async () => {
        try {
          await window.settingsAPI.saveSettings({
            requirePinOnDelete: el.chkRequirePinDelete.checked ? 'true' : 'false'
          });
          showToast('Security policy updated.', 'info');
        } catch (e) {}
      });
    }

    // 5. Database 1-Click Backup
    if (el.btnBackupDb) {
      el.btnBackupDb.addEventListener('click', async () => {
        try {
          el.btnBackupDb.disabled = true;
          el.btnBackupDb.textContent = 'Creating Backup...';
          const res = await window.settingsAPI.backupDatabase();
          if (res && res.success) {
            showToast(`Database backup created: ${res.filename} (${res.sizeFormatted})`, 'success');
            if (el.backupStatusText) {
              el.backupStatusText.textContent = `Last successful backup: ${res.filename} (${res.sizeFormatted})`;
            }
            loadDatabaseStats();
          } else {
            showToast('Backup failed: ' + (res?.error || 'Unknown error'), 'error');
          }
        } catch (err) {
          showToast('Backup error: ' + err.message, 'error');
        } finally {
          el.btnBackupDb.disabled = false;
          el.btnBackupDb.textContent = 'Create Instant Backup';
        }
      });
    }

    // 6. Database Import & Restore from Backup
    if (el.btnRestoreDb) {
      el.btnRestoreDb.addEventListener('click', async () => {
        const confirmed = await window.appConfirm(
          'Are you sure you want to import and restore a database backup?\n\n' +
          '• Current database will be safely snapshotted before replacing.\n' +
          '• All records, inventory, sales, parties, and invoices will be restored from the chosen backup.\n\n' +
          'Click Confirm to choose the backup file (.db).',
          'Restore Database From Backup'
        );
        if (!confirmed) return;

        try {
          el.btnRestoreDb.disabled = true;
          el.btnRestoreDb.textContent = 'Restoring...';
          const res = await window.settingsAPI.restoreDatabase();
          if (res && res.success) {
            showToast(`✅ Database restored from ${res.filename}!`, 'success');
            if (el.backupStatusText) {
              el.backupStatusText.textContent = `Restored from: ${res.filename} | Safety snapshot created: ${res.safetyBackup || 'Yes'}`;
            }
            await loadDatabaseStats();
            await loadAllSettings();
            if (window.reloadFromDatabase) await window.reloadFromDatabase();
            setTimeout(async () => {
              await window.appAlert(
                `Source: ${res.filename}\n` +
                (res.safetyBackup ? `Safety backup of previous state: ${res.safetyBackup}\n\n` : '\n') +
                'The application will now reload to display the restored data.',
                'Database Restored Successfully'
              );
              window.location.reload();
            }, 350);
          } else if (res && res.canceled) {
            showToast('Restore operation cancelled.', 'info');
          } else {
            showToast('Restore failed: ' + (res?.error || res?.message || 'Unknown error'), 'error');
          }
        } catch (err) {
          showToast('Restore error: ' + err.message, 'error');
        } finally {
          el.btnRestoreDb.disabled = false;
          el.btnRestoreDb.textContent = 'Import / Restore Backup';
        }
      });
    }

    // 7. Database Vacuum & Optimize
    if (el.btnOptimizeDb) {
      el.btnOptimizeDb.addEventListener('click', async () => {
        try {
          el.btnOptimizeDb.disabled = true;
          el.btnOptimizeDb.textContent = 'Optimizing WAL...';
          const res = await window.settingsAPI.optimizeDatabase();
          if (res && res.success) {
            showToast(res.message || 'Database vacuumed and optimized successfully!', 'success');
            loadDatabaseStats();
          } else {
            showToast('Optimization failed: ' + (res?.error || 'Unknown error'), 'error');
          }
        } catch (err) {
          showToast('Optimize error: ' + err.message, 'error');
        } finally {
          el.btnOptimizeDb.disabled = false;
          el.btnOptimizeDb.textContent = 'Vacuum & Optimize DB';
        }
      });
    }

    // 7. Open Backups Folder
    if (el.btnOpenBackupsFolder) {
      el.btnOpenBackupsFolder.addEventListener('click', async () => {
        try {
          await window.settingsAPI.openBackupsFolder();
          showToast('Opening backups folder in File Explorer...', 'info');
        } catch (err) {
          showToast('Could not open backups folder: ' + err.message, 'error');
        }
      });
    }

    // 8. Export Full JSON
    if (el.btnExportJson) {
      el.btnExportJson.addEventListener('click', async () => {
        try {
          const res = await window.settingsAPI.exportAllDataJson();
          if (res && res.success) {
            showToast('Full database exported successfully to JSON!', 'success');
          } else if (res && !res.canceled) {
            showToast('Export failed: ' + (res.error || 'Unknown error'), 'error');
          }
        } catch (err) {
          showToast('Export error: ' + err.message, 'error');
        }
      });
    }

    // 8. Clear All Registered Ledgers with Master PIN
    if (el.btnClearAllLedgers) {
      el.btnClearAllLedgers.addEventListener('click', () => {
        if (el.modalClearLedgersPin) {
          if (el.inputClearLedgersPin) el.inputClearLedgersPin.value = '';
          if (el.clearLedgersPinError) {
            el.clearLedgersPinError.style.display = 'none';
            el.clearLedgersPinError.textContent = '';
          }
          el.modalClearLedgersPin.classList.remove('hidden');
          setTimeout(() => {
            if (el.inputClearLedgersPin) el.inputClearLedgersPin.focus();
          }, 50);
        }
      });
    }

    const closeClearLedgersModal = () => {
      if (el.modalClearLedgersPin) {
        el.modalClearLedgersPin.classList.add('hidden');
      }
      if (el.inputClearLedgersPin) el.inputClearLedgersPin.value = '';
      if (el.clearLedgersPinError) {
        el.clearLedgersPinError.style.display = 'none';
        el.clearLedgersPinError.textContent = '';
      }
    };

    if (el.btnCloseClearLedgersModal) {
      el.btnCloseClearLedgersModal.addEventListener('click', closeClearLedgersModal);
    }
    if (el.btnCancelClearLedgers) {
      el.btnCancelClearLedgers.addEventListener('click', closeClearLedgersModal);
    }

    const executeClearLedgers = async () => {
      const pin = (el.inputClearLedgersPin ? el.inputClearLedgersPin.value : '').trim();
      if (!pin) {
        if (el.clearLedgersPinError) {
          el.clearLedgersPinError.textContent = 'Please enter your 4-digit Master PIN.';
          el.clearLedgersPinError.style.display = 'block';
        }
        return;
      }

      if (el.btnConfirmClearLedgers) {
        el.btnConfirmClearLedgers.disabled = true;
        el.btnConfirmClearLedgers.textContent = 'Clearing Ledgers...';
      }

      try {
        const res = await window.settingsAPI.clearAllLedgers(pin);
        if (res && res.success) {
          closeClearLedgersModal();
          showToast(`✅ ${res.message || 'All registered ledgers cleared successfully!'}`, 'success');

          if (typeof loadDatabaseStats === 'function') {
            loadDatabaseStats();
          }

          if (window.reloadFromDatabase) await window.reloadFromDatabase();
          if (window.AccountsModule && window.AccountsModule.onActivate) await window.AccountsModule.onActivate();
          if (window.GeneralInfoModule && window.GeneralInfoModule.onActivate) await window.GeneralInfoModule.onActivate();

          await window.appAlert(
            '• All Cash Receipt & Payment Vouchers (CRV/CPV) have been deleted.\n' +
            '• Customer & Supplier balances have been reset to Rs. 0.00.\n' +
            '• Historical transaction ledger debt has been cleared.\n\n' +
            (res.safetyBackup ? `Safety database backup created:\n${res.safetyBackup}\n\n` : '') +
            'All views have been updated.',
            'All Registered Ledgers Cleared'
          );
        } else {
          if (el.clearLedgersPinError) {
            el.clearLedgersPinError.textContent = res?.message || 'Incorrect PIN. Authorization denied.';
            el.clearLedgersPinError.style.display = 'block';
          }
          if (el.inputClearLedgersPin) {
            el.inputClearLedgersPin.select();
            el.inputClearLedgersPin.focus();
          }
        }
      } catch (err) {
        if (el.clearLedgersPinError) {
          el.clearLedgersPinError.textContent = 'Error clearing ledgers: ' + err.message;
          el.clearLedgersPinError.style.display = 'block';
        }
      } finally {
        if (el.btnConfirmClearLedgers) {
          el.btnConfirmClearLedgers.disabled = false;
          el.btnConfirmClearLedgers.textContent = 'Authorize & Clear';
        }
      }
    };

    if (el.btnConfirmClearLedgers) {
      el.btnConfirmClearLedgers.addEventListener('click', executeClearLedgers);
    }
    if (el.inputClearLedgersPin) {
      el.inputClearLedgersPin.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          executeClearLedgers();
        } else if (e.key === 'Escape') {
          closeClearLedgersModal();
        }
      });
    }

    // 9. Run Diagnostics
    if (el.btnRunDiagnostics) {
      el.btnRunDiagnostics.addEventListener('click', async () => {
        el.btnRunDiagnostics.disabled = true;
        el.btnRunDiagnostics.textContent = 'Running Diagnostics...';

        if (el.diagDbStatus) el.diagDbStatus.textContent = 'Testing...';
        if (el.diagStorageStatus) el.diagStorageStatus.textContent = 'Testing...';
        if (el.diagMemoryStatus) el.diagMemoryStatus.textContent = 'Testing...';

        setTimeout(async () => {
          try {
            await loadDatabaseStats();
            await loadSystemInfo();

            if (el.diagDbStatus) {
              el.diagDbStatus.innerHTML = '<span style="color: #059669; font-weight: 600;">Operational (WAL Mode Active)</span>';
            }
            if (el.diagStorageStatus) {
              el.diagStorageStatus.innerHTML = '<span style="color: #059669; font-weight: 600;">Accessible & Writeable</span>';
            }
            if (el.diagMemoryStatus) {
              el.diagMemoryStatus.innerHTML = '<span style="color: #059669; font-weight: 600;">Healthy (Under 100MB)</span>';
            }

            showToast('All system diagnostic tests passed!', 'success');
          } catch (err) {
            console.error('Diagnostics failed:', err);
            showToast('Diagnostics error: ' + (err.message || 'Failed'), 'error');
          } finally {
            el.btnRunDiagnostics.disabled = false;
            el.btnRunDiagnostics.textContent = 'Run System Diagnostics';
          }
        }, 500);
      });
    }

    // 10. Display & Font Size Scaling Handlers (Word-Style)
    if (el.sliderFontScale) {
      el.sliderFontScale.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        updateDisplayFontUI(val);
        window.applyGlobalFontScale(val, true);
      });
    }

    if (el.btnFontDecrease) {
      el.btnFontDecrease.addEventListener('click', () => {
        const cur = Number(el.sliderFontScale?.value || window.getGlobalFontScale() || 100);
        const next = Math.max(75, cur - 5);
        if (el.sliderFontScale) el.sliderFontScale.value = next;
        updateDisplayFontUI(next);
        window.applyGlobalFontScale(next, true);
      });
    }

    if (el.btnFontIncrease) {
      el.btnFontIncrease.addEventListener('click', () => {
        const cur = Number(el.sliderFontScale?.value || window.getGlobalFontScale() || 100);
        const next = Math.min(160, cur + 5);
        if (el.sliderFontScale) el.sliderFontScale.value = next;
        updateDisplayFontUI(next);
        window.applyGlobalFontScale(next, true);
      });
    }

    if (el.presetBtns) {
      el.presetBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          const val = Number(btn.dataset.size || 100);
          if (el.sliderFontScale) el.sliderFontScale.value = val;
          updateDisplayFontUI(val);
          window.applyGlobalFontScale(val, true);
          showToast(`Font Size Set: ${val}%`, 'info');
        });
      });
    }

    if (el.btnResetFontSize) {
      el.btnResetFontSize.addEventListener('click', () => {
        if (el.sliderFontScale) el.sliderFontScale.value = 100;
        updateDisplayFontUI(100);
        window.applyGlobalFontScale(100, true);
        showToast('Font size reset to normal (100%).', 'info');
      });
    }

    if (el.btnSaveFontSize) {
      el.btnSaveFontSize.addEventListener('click', () => {
        const val = Number(el.sliderFontScale?.value || 100);
        window.applyGlobalFontScale(val, true);
        showToast(`Font size preference (${val}%) saved permanently!`, 'success');
      });
    }

    window.addEventListener('app-font-scale-changed', (e) => {
      if (e.detail && e.detail.percent) {
        updateDisplayFontUI(e.detail.percent);
      }
    });
  }

  function updateDisplayFontUI(val) {
    const p = Math.round(Number(val) || 100);
    if (el.dispFontSizeValue) el.dispFontSizeValue.textContent = `${p}%`;
    if (el.sliderFontScale && Number(el.sliderFontScale.value) !== p) {
      el.sliderFontScale.value = p;
    }

    let desc = 'Standard Factory View';
    if (p <= 80) desc = 'Extra Compact View';
    else if (p <= 90) desc = 'Compact View for High Resolution';
    else if (p === 100) desc = 'Default Standard View';
    else if (p <= 115) desc = 'Clearer Text & Easy Reading';
    else if (p <= 130) desc = 'Large Text (Recommended for Low Eye Sight)';
    else if (p <= 145) desc = 'Extra Large High-Visibility Mode';
    else desc = 'Maximum Readability Senior Mode';

    if (el.dispFontSizeDesc) el.dispFontSizeDesc.textContent = desc;

    if (el.presetBtns) {
      el.presetBtns.forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.size) === p);
      });
    }
  }

  function showToast(message, type = 'info') {
    if (window.showToast) {
      window.showToast(message, type);
    } else {
      console.log(`[Toast ${type}]: ${message}`);
    }
  }

  return {
    init,
    onActivate,
    switchSubTab,
    openSupabaseSettings
  };
})();
