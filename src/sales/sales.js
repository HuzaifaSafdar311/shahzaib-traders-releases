// ========================================================
// Shahzaib Traders - Sale Module (Sales Information Voucher)
// Featuring Multi-Rate Visibility (Purchase, Wholesale, Retail)
// ========================================================

(function () {
  'use strict';

  // Sale Module State
  let saleState = {
    saleId: null,
    voucherNo: '',
    items: [],
    selectedProduct: null,
    selectedCustomer: null,
    rateMode: 'retail', // 'retail' | 'wholesale'
    profitMethod: (typeof localStorage !== 'undefined' && localStorage.getItem('pos_profit_method')) || 'direct', // 'direct' | 'list'
    pendingAddProduct: null,
    salesList: [],
    slipCurrentPage: 1,
    slipPageSize: 10
  };

  // DOM Elements Cache
  const el = {};

  // F1 Product Catalog Lookup Modal State
  let f1ModalState = {
    selectedIndex: 0,
    filteredProducts: [],
    searchQuery: '',
    selectedCategory: '',
    stockFilter: 'all'
  };

  // ========================================================
  // DUAL PRICING MODE MANAGEMENT (RETAIL vs WHOLESALE)
  // ========================================================
  function setBillPricingMode(mode, convertExisting = false) {
    saleState.rateMode = mode;
    const btnRetail = document.getElementById('btnModeRetail');
    const btnWholesale = document.getElementById('btnModeWholesale');
    const btnEntryRetail = document.getElementById('btnEntryRateRetail');
    const btnEntryWholesale = document.getElementById('btnEntryRateWholesale');
    const lblActive = document.getElementById('posActiveRateModeLabel');
    const posRateSelect = document.getElementById('posRateModeSelect');

    if (btnRetail) btnRetail.classList.toggle('active', mode === 'retail');
    if (btnWholesale) btnWholesale.classList.toggle('active', mode === 'wholesale');
    if (btnEntryRetail) btnEntryRetail.classList.toggle('active', mode === 'retail');
    if (btnEntryWholesale) btnEntryWholesale.classList.toggle('active', mode === 'wholesale');

    if (lblActive) {
      lblActive.textContent = mode === 'wholesale' ? 'Wholesale Rate' : 'Retail Rate';
      lblActive.className = mode === 'wholesale' ? 'text-purple font-bold' : 'text-accent font-bold';
    }
    if (posRateSelect) posRateSelect.value = mode;

    if (convertExisting && saleState.items.length > 0) {
      saleState.items.forEach(it => {
        const prod = (window.appData?.products || []).find(pr => String(pr.id) === String(it.productId) || String(pr.code) === String(it.productCode));
        if (prod) {
          const wp = Number(prod.wholesalePrice || 0);
          const rp = Number(prod.retailPrice || 0);
          const newRate = mode === 'wholesale' ? (wp || rp) : (rp || wp);
          it.rateType = mode;
          it.listPrice = newRate;
          const discPct = Number(it.discountPercent) || 0;
          if (discPct > 0) {
            const netRate = newRate - (newRate * (discPct / 100));
            it.salePrice = Math.max(0, Math.round(netRate * 100) / 100);
            it.discountAmount = Math.round(((newRate - it.salePrice) * it.totalQty) * 100) / 100;
          } else {
            it.salePrice = newRate;
            it.discountAmount = 0;
          }
          it.netAmount = Math.round((it.salePrice * it.totalQty) * 100) / 100;
        }
      });
      syncSpecialDiscountInputsFromCart();
      renderItemsTable();
      updateVoucherTotals();
      if (window.showToast) window.showToast(`Converted all items in bill to ${mode === 'wholesale' ? 'Wholesale' : 'Retail'} rates.`, 'info');
    }
  }

  // ========================================================
  // PROFIT CALCULATION METHOD MANAGEMENT (DIRECT vs LIST SPREAD)
  // ========================================================
  function setProfitMethod(method) {
    const m = (method === 'list') ? 'list' : 'direct';
    saleState.profitMethod = m;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('pos_profit_method', m);
      }
    } catch (_) {}

    const btnDirect = document.getElementById('btnProfitMethodDirect') || el.btnProfitMethodDirect;
    const btnList = document.getElementById('btnProfitMethodList') || el.btnProfitMethodList;
    const sel = document.getElementById('posProfitMethodSelect') || el.posProfitMethodSelect;

    if (btnDirect) btnDirect.classList.toggle('active', m === 'direct');
    if (btnList) btnList.classList.toggle('active', m === 'list');
    if (sel) sel.value = m;

    renderItemsTable();
    updateVoucherTotals();
  }

  // ========================================================
  // RATE SELECTION ON ITEM ADD (RETAILER vs WHOLESALE DIALOG)
  // ========================================================
  function openRateChoiceModal(product, quantity = 1) {
    if (!product) return;
    const fresh = (window.appData?.products || []).find(p => String(p.id) === String(product.id) || String(p.code) === String(product.code)) || product;
    saleState.pendingAddProduct = { product: fresh, quantity };

    const modal = document.getElementById('modalSelectRateOnAdd');
    if (!modal) return;

    const codeEl = document.getElementById('rateChoiceProductCode');
    const titleEl = document.getElementById('rateChoiceProductTitle');
    const urduEl = document.getElementById('rateChoiceProductUrdu');
    const stockEl = document.getElementById('rateChoiceStockBadge');
    const rpEl = document.getElementById('rateChoiceRetailPrice');
    const wpEl = document.getElementById('rateChoiceWholesalePrice');
    const qtyInp = document.getElementById('rateChoiceQtyInput');

    const stock = Number(fresh.stockQty || 0);
    const rp = Number(fresh.retailPrice || 0);
    const wp = Number(fresh.wholesalePrice || 0);

    if (codeEl) codeEl.textContent = fresh.code || '-';
    if (titleEl) titleEl.textContent = fresh.titleEng || 'Product';
    if (urduEl) urduEl.textContent = fresh.titleUrdu || '';
    if (stockEl) {
      stockEl.textContent = stock;
      stockEl.className = `pos-stock-badge ${stock <= 0 ? 'badge-out' : (stock <= 5 ? 'badge-low' : 'badge-in')} font-num font-bold`;
    }
    if (rpEl) rpEl.textContent = `Rs ${rp.toLocaleString()}`;
    if (wpEl) wpEl.textContent = `Rs ${wp.toLocaleString()}`;
    if (qtyInp) {
      qtyInp.value = Math.max(1, Number(quantity) || 1);
      qtyInp.max = stock > 0 ? stock : 999999;
    }

    modal.classList.remove('hidden');

    setTimeout(() => {
      const preferredCard = saleState.rateMode === 'wholesale' 
        ? document.getElementById('cardChoiceWholesale') 
        : document.getElementById('cardChoiceRetail');
      if (preferredCard) preferredCard.focus();
    }, 50);
  }

  function closeRateChoiceModal() {
    const modal = document.getElementById('modalSelectRateOnAdd');
    if (modal) modal.classList.add('hidden');
    saleState.pendingAddProduct = null;
    const barcodeInput = document.getElementById('posBarcodeInput');
    if (barcodeInput) barcodeInput.focus();
  }

  function confirmRateChoice(chosenMode) {
    if (!saleState.pendingAddProduct) {
      closeRateChoiceModal();
      return;
    }
    const { product } = saleState.pendingAddProduct;
    const qtyInp = document.getElementById('rateChoiceQtyInput');
    const qty = Math.max(1, Number(qtyInp?.value) || 1);

    const chkApplyEntire = document.getElementById('chkRateApplyToEntireBill');
    const shouldApplyEntire = chkApplyEntire ? chkApplyEntire.checked : true;

    if (shouldApplyEntire) {
      setBillPricingMode(chosenMode, saleState.items.length > 0);
    }

    // Add item with chosen mode (bypasses modal)
    addProductToCart(product.id, qty, chosenMode, true);
    closeRateChoiceModal();
  }

  // Row-level rate toggling (e.g. user wants wholesale rate on a specific line item)
  function toggleItemRate(idx, targetMode) {
    const it = saleState.items[idx];
    if (!it) return;
    const prod = (window.appData?.products || []).find(pr => String(pr.id) === String(it.productId) || String(pr.code) === String(it.productCode));
    if (!prod) return;

    const mode = targetMode || (it.rateType === 'wholesale' ? 'retail' : 'wholesale');
    it.rateType = mode;
    const wp = Number(prod.wholesalePrice || 0);
    const rp = Number(prod.retailPrice || 0);
    const baseRate = mode === 'wholesale' ? (wp || rp) : (rp || wp);
    it.listPrice = baseRate;

    const discPct = Number(it.discountPercent) || 0;
    if (discPct > 0) {
      const netRate = baseRate - (baseRate * (discPct / 100));
      it.salePrice = Math.max(0, Math.round(netRate * 100) / 100);
      it.discountAmount = Math.round(((baseRate - it.salePrice) * it.totalQty) * 100) / 100;
      it.pricingSource = 'discount';
    } else {
      it.salePrice = baseRate;
      it.discountAmount = 0;
      it.pricingSource = 'catalog';
    }
    it.netAmount = Math.round((it.salePrice * it.totalQty) * 100) / 100;

    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
  }

  function changeItemRate(idx, newRate) {
    const it = saleState.items[idx];
    if (!it) return;
    const rate = Math.max(0, Number(newRate) || 0);
    it.salePrice = Math.round(rate * 100) / 100;
    it.listPrice = it.salePrice;
    it.pricingSource = 'override';
    it.discountValue = 0;
    it.discountPercent = 0;
    it.discountAmount = 0;
    it.netAmount = Math.round((it.salePrice * (Number(it.totalQty) || 1)) * 100) / 100;

    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
  }

  function changeItemQty(idx, newQty) {
    const it = saleState.items[idx];
    if (!it) return;
    let qty = Number(newQty) || 1;
    if (qty <= 0) {
      removeSaleItem(idx);
      return;
    }

    it.totalQty = qty;
    const packSize = it.packSize || 1;
    it.packQty = Math.floor(qty / packSize);
    it.unitQty = qty % packSize;

    const isWp = it.rateType === 'wholesale';
    const listP = (it.listPrice !== undefined && it.listPrice !== null)
      ? Number(it.listPrice)
      : Number((isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
    if (listP > 0 && (Number(it.discountPercent) > 0 || Number(it.discountValue) > 0)) {
      if (it.discountType === 'flat') {
        it.discountAmount = Math.round((Number(it.discountValue || 0) * qty) * 100) / 100;
      } else {
        it.discountAmount = Math.round(((listP * (Number(it.discountPercent || 0) / 100)) * qty) * 100) / 100;
      }
    } else {
      it.discountAmount = 0;
    }
    it.netAmount = Math.round((Number(it.salePrice || 0) * qty) * 100) / 100;

    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
  }

  function syncSpecialDiscountInputsFromCart() {
    if (!saleState.items || saleState.items.length === 0) return;
    let catalogGross = 0;
    let totalDiscAmt = 0;
    saleState.items.forEach(it => {
      const isWp = it.rateType === 'wholesale';
      const listP = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
      const q = Number(it.totalQty || 0);
      catalogGross += (listP * q);
      totalDiscAmt += Number(it.discountAmount || 0);
    });
    const avgPct = catalogGross > 0 ? ((totalDiscAmt / catalogGross) * 100) : 0;
    const specPctInput = document.getElementById('saleSpecialDiscountPercent') || el.specialDiscountPercent;
    const specDiscAmtInput = document.getElementById('saleSpecialDiscount') || el.specialDiscount;
    if (specPctInput && document.activeElement !== specPctInput) {
      specPctInput.value = avgPct > 0 ? (Number.isInteger(avgPct) ? avgPct : Number(avgPct.toFixed(2))) : 0;
    }
    if (specDiscAmtInput && document.activeElement !== specDiscAmtInput) {
      specDiscAmtInput.value = Math.round(totalDiscAmt);
    }
  }

  function applySpecialDiscountToCart(pct, syncInput = true, origin = null) {
    const discountPct = Math.max(0, Math.min(100, Number(pct) || 0));
    let totalDiscAmt = 0;
    (saleState.items || []).forEach(it => {
      const isWp = it.rateType === 'wholesale';
      const baseRate = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
      it.discountType = 'percent';
      it.discountValue = discountPct;
      it.discountPercent = discountPct;
      const netRate = baseRate - (baseRate * (discountPct / 100));
      it.salePrice = Math.max(0, Math.round(netRate * 100) / 100);
      const lineDiscAmt = Math.round(((baseRate - it.salePrice) * (Number(it.totalQty) || 1)) * 100) / 100;
      it.discountAmount = lineDiscAmt;
      it.netAmount = Math.max(0, Math.round((it.salePrice * (Number(it.totalQty) || 1)) * 100) / 100);
      totalDiscAmt += lineDiscAmt;
    });

    const specPctInput = document.getElementById('saleSpecialDiscountPercent') || el.specialDiscountPercent;
    const specDiscAmtInput = document.getElementById('saleSpecialDiscount') || el.specialDiscount;

    if (origin !== 'percent' && specPctInput && document.activeElement !== specPctInput) {
      specPctInput.value = discountPct > 0 ? (Number.isInteger(discountPct) ? discountPct : Number(discountPct.toFixed(2))) : 0;
    }
    if (origin !== 'amount' && specDiscAmtInput && document.activeElement !== specDiscAmtInput) {
      specDiscAmtInput.value = Math.round(totalDiscAmt);
    }

    renderItemsTable();
    updateVoucherTotals();
  }

  function changeItemDisc(idx, discVal, discType) {
    const it = saleState.items[idx];
    if (!it) return;
    if (discType) it.discountType = discType;
    else if (!it.discountType) it.discountType = 'percent';
    it.pricingSource = 'discount';

    const isWp = it.rateType === 'wholesale';
    const listP = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
    const val = Math.max(0, Number(discVal) || 0);
    it.discountValue = val;

    if (it.discountType === 'percent') {
      const pct = Math.min(100, val);
      it.discountPercent = pct;
      const netRate = listP - (listP * (pct / 100));
      it.salePrice = Math.max(0, Math.round(netRate * 100) / 100);
      it.discountAmount = Math.round(((listP - it.salePrice) * (Number(it.totalQty) || 1)) * 100) / 100;
    } else {
      const flat = Math.min(listP, val);
      it.discountValue = flat;
      it.salePrice = Math.max(0, Math.round((listP - flat) * 100) / 100);
      it.discountAmount = Math.round((flat * (Number(it.totalQty) || 1)) * 100) / 100;
      it.discountPercent = listP > 0 ? Number((((listP - it.salePrice) / listP) * 100).toFixed(2)) : 0;
    }

    it.netAmount = Math.round((it.salePrice * (Number(it.totalQty) || 1)) * 100) / 100;
    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
  }

  function toggleItemDiscType(idx) {
    const it = saleState.items[idx];
    if (!it) return;
    const isWp = it.rateType === 'wholesale';
    const listP = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
    if (it.discountType === 'percent') {
      it.discountType = 'flat';
      const flat = listP > 0 ? (listP * ((Number(it.discountValue) || 0) / 100)) : 0;
      it.discountValue = Math.round(flat * 100) / 100;
    } else {
      it.discountType = 'percent';
      const pct = listP > 0 ? (((Number(it.discountValue) || 0) / listP) * 100) : 0;
      it.discountValue = Number(pct.toFixed(2));
    }
    changeItemDisc(idx, it.discountValue, it.discountType);
  }

  function changeItemDiscAmt(idx, discAmt) {
    const it = saleState.items[idx];
    if (!it) return;
    const isWp = it.rateType === 'wholesale';
    const listP = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
    const gross = listP * (Number(it.totalQty) || 1);
    const amt = Math.max(0, Math.min(gross, Number(discAmt) || 0));
    it.discountAmount = Math.round(amt * 100) / 100;
    it.discountPercent = gross > 0 ? Number(((amt / gross) * 100).toFixed(2)) : 0;
    const perUnitDisc = (Number(it.totalQty) || 1) > 0 ? (amt / (Number(it.totalQty) || 1)) : 0;
    it.salePrice = Math.max(0, Math.round((listP - perUnitDisc) * 100) / 100);
    it.netAmount = Math.max(0, Math.round((it.salePrice * (Number(it.totalQty) || 1)) * 100) / 100);

    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
  }

  function applyDiscountPercentToAll(percent) {
    const specPctInput = document.getElementById('saleSpecialDiscountPercent');
    const pct = Number(percent !== undefined ? percent : (specPctInput?.value || 0)) || 0;
    if (!saleState.items || saleState.items.length === 0) {
      if (window.showToast) window.showToast('Please add products to the bill first.', 'warning');
      return;
    }
    applySpecialDiscountToCart(pct, true);
    if (window.showToast) window.showToast(`Applied ${pct}% discount across all ${saleState.items.length} items!`, 'success');
  }

  async function editItemPurDisc(idx) {
    const it = saleState.items[idx];
    if (!it) return;
    const isWp = it.rateType === 'wholesale';
    const listP = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
    const currentDisc = Number(it.purchaseDiscountAtSale || 0);
    const input = await (window.appPrompt ? window.appPrompt(
      `Set Purchase Benchmark Discount % for:\n"${it.productTitle}"\n\nList Price: Rs ${listP.toFixed(2)}\nCurrent Purchase Discount: ${currentDisc}%\n\nEnter new Purchase Discount %:`,
      currentDisc > 0 ? String(currentDisc) : '',
      'Purchase Benchmark Discount %'
    ) : Promise.resolve(null));
    if (input === null || input.trim() === '') return;
    const newDisc = parseFloat(input.trim());
    if (isNaN(newDisc) || newDisc < 0 || newDisc > 100) {
      if (window.showToast) window.showToast('Please enter a valid discount percentage (0 to 100).', 'error');
      return;
    }
    const effectiveCost = Math.round((listP * (1 - (newDisc / 100))) * 100) / 100;
    it.purchaseDiscountAtSale = newDisc;
    it.effectiveCost = effectiveCost;
    it.costAtSale = effectiveCost;
    it.purchasePrice = effectiveCost;

    try {
      if (window.api?.updateProductPrices && it.productId) {
        await window.api.updateProductPrices(it.productId, {
          purchasePrice: effectiveCost,
          wholesalePrice: it.wholesalePrice || listP,
          retailPrice: it.retailPrice || listP,
          listPrice: listP,
          purchasePricingMode: 'list_discount',
          purchaseDiscountPercent: newDisc,
          companyDiscountPercent: newDisc,
          effectiveCost: effectiveCost
        });
      }
      const prod = (window.appData?.products || []).find(p => String(p.id) === String(it.productId) || String(p.code) === String(it.productCode));
      if (prod) {
        prod.purchasePrice = effectiveCost;
        prod.purchaseDiscountPercent = newDisc;
        prod.companyDiscountPercent = newDisc;
        prod.effectiveCost = effectiveCost;
        prod.listPrice = listP;
        prod.purchasePricingMode = 'list_discount';
      }
    } catch (err) {
      console.warn('Failed to update product price in DB:', err);
    }

    renderItemsTable();
    updateVoucherTotals();
    if (window.showToast) {
      window.showToast(`Updated "${it.productTitle}" purchase discount to ${newDisc}% (Pur Cost: Rs ${effectiveCost.toFixed(2)})`, 'success');
    }
  }

  // ========================================================
  // F1 PRODUCT LOOKUP MODAL (HIGH-SPEED DUAL-PRICE BROWSER)
  // ========================================================
  async function openProductLookupModal() {
    // Always open dedicated Find Product separate screen (never show in-page popup)
    if (window.findProductAPI?.openWindow) {
      const modal = document.getElementById('modalProductLookupF1');
      if (modal && !modal.classList.contains('hidden')) {
        modal.classList.add('hidden');
      }
      window.findProductAPI.openWindow(currentSaleSubTab === 'return' ? 'sale-return' : 'sale');
      return;
    }

    const modal = document.getElementById('modalProductLookupF1');
    if (!modal) return;
    modal.classList.remove('hidden');

    if ((!window.appData?.products || window.appData.products.length === 0) && (window.electronAPI?.getAllData || window.electronAPI?.getData)) {
      try {
        const fetchFn = window.electronAPI.getAllData || window.electronAPI.getData;
        window.appData = await fetchFn();
      } catch (err) {}
    }

    // Populate Category dropdown
    const catSelect = document.getElementById('f1ModalCategoryFilter');
    if (catSelect) {
      catSelect.innerHTML = '<option value="">All Categories</option>';
      (window.appData?.product_categories || []).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.categoryName || c.name;
        catSelect.appendChild(opt);
      });
    }

    f1ModalState.selectedIndex = 0;
    filterF1ModalProducts();

    const searchInp = document.getElementById('f1ModalSearchInput');
    if (searchInp) {
      setTimeout(() => {
        searchInp.focus();
        searchInp.select();
      }, 50);
    }
  }

  function closeProductLookupModal() {
    const modal = document.getElementById('modalProductLookupF1');
    if (modal) modal.classList.add('hidden');
    const itemCode = document.getElementById(currentSaleSubTab === 'return' ? 'returnItemCode' : 'saleItemCode');
    if (itemCode) itemCode.focus();
  }

  function filterF1ModalProducts() {
    const all = window.appData?.products || [];
    const q = (f1ModalState.searchQuery || '').trim().toLowerCase();
    const cat = f1ModalState.selectedCategory;
    const stockOnly = f1ModalState.stockFilter === 'instock';

    f1ModalState.filteredProducts = all.filter(p => {
      if (stockOnly && Number(p.stockQty || 0) <= 0) return false;
      if (cat && String(p.categoryId) !== String(cat)) return false;
      if (q) {
        const code = String(p.code || '').toLowerCase();
        const barcode = String(p.barcode || '').toLowerCase();
        const titleEng = String(p.titleEng || '').toLowerCase();
        const titleUrdu = String(p.titleUrdu || '').toLowerCase();
        const catName = String(p.categoryName || '').toLowerCase();
        const loc = String(p.location || '').toLowerCase();
        if (!code.includes(q) && !barcode.includes(q) && !titleEng.includes(q) && !titleUrdu.includes(q) && !catName.includes(q) && !loc.includes(q)) {
          return false;
        }
      }
      return true;
    });

    if (f1ModalState.selectedIndex >= f1ModalState.filteredProducts.length) {
      f1ModalState.selectedIndex = Math.max(0, f1ModalState.filteredProducts.length - 1);
    }

    renderF1ModalProducts();
  }

  function renderF1ModalProducts() {
    const tbody = document.getElementById('f1ModalTableBody');
    const emptyEl = document.getElementById('f1ModalEmptyState');
    const countBadge = document.getElementById('f1ModalProductCountBadge');
    if (!tbody) return;
    tbody.innerHTML = '';

    const list = f1ModalState.filteredProducts || [];
    const totalCount = (window.appData?.products || []).length;
    if (countBadge) {
      countBadge.textContent = `${list.length} of ${totalCount} Products`;
    }

    if (list.length === 0) {
      if (emptyEl) emptyEl.classList.remove('hidden');
      return;
    }
    if (emptyEl) emptyEl.classList.add('hidden');

    list.forEach((p, idx) => {
      const stock = Number(p.stockQty || 0);
      const isReturnMode = currentSaleSubTab === 'return';
      const isOut = !isReturnMode && stock <= 0;
      const isLow = stock > 0 && stock <= 5;
      const stockBadge = isOut 
        ? `<span class="pos-stock-pill stock-out">0 (Out)</span>`
        : (isLow ? `<span class="pos-stock-pill stock-low">${stock}</span>` : `<span class="pos-stock-pill stock-in">${stock}</span>`);

      const rp = Number(p.retailPrice || 0);
      const wp = Number(p.wholesalePrice || 0);

      const inBillItem = isReturnMode
        ? (returnState.items || []).find(it => String(it.productId) === String(p.id) || String(it.productCode) === String(p.code))
        : (saleState.items || []).find(it => String(it.productId) === String(p.id) || String(it.productCode) === String(p.code));
      const inBillQty = inBillItem ? Number(inBillItem.totalQty || 0) : 0;

      const isSelected = idx === f1ModalState.selectedIndex;

      const tr = document.createElement('tr');
      tr.className = `f1-m-row ${isSelected ? 'selected-row' : ''}`;
      tr.dataset.index = idx;
      tr.innerHTML = `
        <td class="col-f1-code font-num font-bold" style="text-align: center;">
          <span class="f1-code-badge">${window.escapeHtml(p.code || '')}</span>
        </td>
        <td class="col-f1-title" style="text-align: left; padding-left: 14px;">
          <div class="f1-prod-title" title="${window.escapeHtml(p.titleEng || 'Untitled')}">${window.escapeHtml(p.titleEng || 'Untitled')}</div>
          <div class="f1-prod-sub">
            ${p.packSize > 1 ? `<span class="pack-sub">Pack of ${p.packSize}</span>` : ''}
            ${inBillQty > 0 ? `<span class="in-bill-tag">${isReturnMode ? '✓ In Return' : '✓ In Bill'} (${inBillQty})</span>` : ''}
          </div>
        </td>
        <td class="col-f1-category" style="text-align: left; padding-left: 10px;">
          <span class="f1-cat-tag" title="${window.escapeHtml(p.categoryName || 'General')}">${window.escapeHtml(p.categoryName || 'General')}</span>
        </td>
        <td class="col-f1-stock" style="text-align: center;">
          ${stockBadge}
        </td>
        <td class="col-f1-retail font-num" style="text-align: center;">
          <div class="f1-price-cell f1-price-retail">
            <span class="price-val">Rs ${rp.toLocaleString()}</span>
            <span class="price-lbl">Retail</span>
          </div>
        </td>
        <td class="col-f1-wholesale font-num" style="text-align: center;">
          <div class="f1-price-cell f1-price-wholesale">
            <span class="price-val">Rs ${wp.toLocaleString()}</span>
            <span class="price-lbl">Wholesale</span>
          </div>
        </td>
        <td class="col-f1-actions" style="text-align: center;">
          <button type="button" class="btn-f1-add"
            onclick="event.stopPropagation(); window.SalesModule.selectF1Product(${idx})"
            title="${isReturnMode ? 'Add to Return Voucher' : 'Add to Bill'}">
            + Add
          </button>
        </td>
      `;

      tr.addEventListener('click', () => {
        setF1SelectedIndex(idx);
      });

      tr.addEventListener('dblclick', () => {
        selectF1Product(idx, saleState.rateMode || 'retail');
      });

      tbody.appendChild(tr);
    });

    scrollF1SelectedIntoView();
  }

  function setF1SelectedIndex(idx) {
    if (idx < 0 || idx >= f1ModalState.filteredProducts.length) return;
    f1ModalState.selectedIndex = idx;

    const rows = document.querySelectorAll('#f1ModalTableBody tr');
    rows.forEach((r, i) => {
      r.classList.toggle('selected-row', i === idx);
    });

    scrollF1SelectedIntoView();
  }

  function scrollF1SelectedIntoView() {
    const row = document.querySelector(`#f1ModalTableBody tr[data-index="${f1ModalState.selectedIndex}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  function selectF1Product(idx, forcedRateMode = null) {
    const p = f1ModalState.filteredProducts[idx];
    if (!p) return;

    const purView = document.getElementById('viewPurchase');
    const isPur = (window.currentSubTab === 'purchase') || (purView && (purView.classList.contains('active') || (purView.offsetParent !== null && getComputedStyle(purView).display !== 'none')));
    if (isPur && window.addPurchaseLineItem) {
      if (typeof window.togglePurchaseItemDrawer === 'function') {
        window.togglePurchaseItemDrawer(true);
      }
      if (window.selectProductForPurchase) window.selectProductForPurchase(p);
      window.addPurchaseLineItem(p);
      const modal = document.getElementById('modalProductLookupF1');
      if (modal) modal.classList.add('hidden');
      if (window.showToast) window.showToast(`Added: ${p.titleEng || p.code}`, 'success');
      return;
    }

    if (currentSaleSubTab === 'return') {
      addReturnProductToCart(p, 1);
      selectReturnProduct(p, false);
    } else {
      const mode = forcedRateMode || saleState.rateMode || 'retail';
      addProductToCart(p.id, 1, mode, true);
      selectProduct(p, false);
    }
    renderF1ModalProducts();
  }

  // ========================================================
  // ADD PRODUCT TO BILL / CART
  // ========================================================
  function isSameCartProduct(it, p) {
    if (!it || !p) return false;
    if (it.productId && p.id && String(it.productId) === String(p.id)) return true;
    const c1 = String(it.productCode || it.code || '').trim();
    const c2 = String(p.code || p.productCode || '').trim();
    if (c1 && c2 && c1 !== '-' && c1.toLowerCase() === c2.toLowerCase()) return true;
    const t1 = String(it.productTitle || it.title || '').trim().toLowerCase();
    const t2 = String(p.titleEng || p.title || p.productTitle || p.name || '').trim().toLowerCase();
    if (t1 && t2 && t1 === t2 && (!p.id || !it.productId)) return true;
    return false;
  }

  function addProductToCart(productId, quantity = 1, forcedRate = null, bypassModal = false) {
    let p = (typeof productId === 'object' && productId !== null)
      ? productId
      : (window.appData?.products || []).find(pr => String(pr.id) === String(productId) || String(pr.code) === String(productId) || String(pr.barcode) === String(productId));
    if (!p && typeof productId === 'object') p = productId;
    if (!p) {
      if (window.showToast) window.showToast('Product not found in inventory', 'warning');
      return;
    }

    // Prompt user to select Retailer or Wholesale rate if not bypassed and not explicitly forced
    const chkAsk = document.getElementById('chkRateModalAlwaysAsk');
    const alwaysAsk = chkAsk ? chkAsk.checked : true;
    if (!bypassModal && !forcedRate && alwaysAsk) {
      openRateChoiceModal(p, quantity);
      return;
    }

    const requestedQty = Math.max(1, Number(quantity) || 1);
    const existingIdx = saleState.items.findIndex(it => isSameCartProduct(it, p));
    const existingQty = existingIdx !== -1 ? Number(saleState.items[existingIdx].totalQty || 0) : 0;

    let qtyToAdd = requestedQty;

    const costPrice = Number(p.purchasePrice || p.averageCost || 0);
    const wholesalePrice = Number(p.wholesalePrice || 0);
    const retailPrice = Number(p.retailPrice || 0);

    let rateType = 'retail';
    let rate = 0;
    if (forcedRate === 'wholesale' || forcedRate === 'retail') {
      rateType = forcedRate;
      rate = forcedRate === 'wholesale' ? (wholesalePrice || retailPrice) : (retailPrice || wholesalePrice);
    } else if (typeof forcedRate === 'number' && forcedRate > 0) {
      rate = forcedRate;
      rateType = (rate === wholesalePrice) ? 'wholesale' : 'retail';
    } else {
      rateType = saleState.rateMode || 'retail';
      rate = rateType === 'wholesale' ? (wholesalePrice || retailPrice) : (retailPrice || wholesalePrice);
    }

    if (existingIdx !== -1) {
      const exIt = saleState.items[existingIdx];
      exIt.totalQty += qtyToAdd;
      const packSize = p.packSize || 1;
      exIt.packQty = Math.floor(exIt.totalQty / packSize);
      exIt.unitQty = exIt.totalQty % packSize;
      const isWp = exIt.rateType === 'wholesale';
      const listP = (exIt.listPrice !== undefined && exIt.listPrice !== null)
        ? Number(exIt.listPrice)
        : Number((isWp ? (exIt.wholesalePrice || exIt.retailPrice) : (exIt.retailPrice || exIt.wholesalePrice)) || exIt.salePrice || 0);
      if (listP > 0 && (Number(exIt.discountPercent) > 0 || Number(exIt.discountValue) > 0)) {
        if (exIt.discountType === 'flat') {
          exIt.discountAmount = Math.round((Number(exIt.discountValue || 0) * exIt.totalQty) * 100) / 100;
        } else {
          exIt.discountAmount = Math.round(((listP * (Number(exIt.discountPercent || 0) / 100)) * exIt.totalQty) * 100) / 100;
        }
      } else {
        exIt.discountAmount = 0;
      }
      exIt.netAmount = Math.round((Number(exIt.salePrice || 0) * exIt.totalQty) * 100) / 100;
      const pageSize = saleState.slipPageSize || 10;
      saleState.slipCurrentPage = Math.floor(existingIdx / pageSize) + 1;
    } else {
      const grossLine = qtyToAdd * rate;
      const listPrice = rateType === 'wholesale' ? (wholesalePrice || retailPrice) : (retailPrice || wholesalePrice);

      // Resolve Actual Cost Price:
      let actualCost = 0;
      let purDiscVal = Number(p.purchaseDiscountPercent !== undefined && p.purchaseDiscountPercent !== null ? p.purchaseDiscountPercent : p.companyDiscountPercent) || 0;
      if (purDiscVal > 0 && listPrice > 0) {
        actualCost = Math.round(listPrice * (1 - (purDiscVal / 100)) * 100) / 100;
      } else if (p.effectiveCost !== undefined && p.effectiveCost !== null && Number(p.effectiveCost) > 0 && Number(p.effectiveCost) < listPrice) {
        actualCost = Number(p.effectiveCost);
        purDiscVal = listPrice > 0 ? Number((((listPrice - actualCost) / listPrice) * 100).toFixed(2)) : 0;
      } else if (p.purchasePrice !== undefined && p.purchasePrice !== null && Number(p.purchasePrice) > 0 && Number(p.purchasePrice) < listPrice) {
        actualCost = Number(p.purchasePrice);
        purDiscVal = listPrice > 0 ? Number((((listPrice - actualCost) / listPrice) * 100).toFixed(2)) : 0;
      } else {
        actualCost = Number(p.effectiveCost || p.purchasePrice || p.averageCost || listPrice || 0);
      }

      const purDiscAtSale = purDiscVal > 0 ? purDiscVal : ((listPrice > 0 && actualCost > 0 && actualCost < listPrice) ? Number((((listPrice - actualCost) / listPrice) * 100).toFixed(2)) : 0);

      // Inherit active bill discount percentage if set:
      const activeBillDisc = Number(el.specialDiscountPercent?.value) || 0;
      let itemDiscPct = 0;
      let itemSalePrice = rate;
      let itemDiscAmt = 0;
      let itemNet = grossLine;
      if (activeBillDisc > 0) {
        itemDiscPct = activeBillDisc;
        const netRate = listPrice - (listPrice * (activeBillDisc / 100));
        itemSalePrice = Math.max(0, Math.round(netRate * 100) / 100);
        itemDiscAmt = Math.round(((listPrice - itemSalePrice) * qtyToAdd) * 100) / 100;
        itemNet = Math.max(0, Math.round((itemSalePrice * qtyToAdd) * 100) / 100);
      }

      saleState.items.push({
        id: `si-${Date.now()}-${saleState.items.length + 1}`,
        productId: p.id,
        productCode: p.code,
        productTitle: p.titleEng,
        titleUrdu: p.titleUrdu || '',
        packSize: p.packSize || 1,
        packQty: Math.floor(qtyToAdd / (p.packSize || 1)),
        unitQty: qtyToAdd % (p.packSize || 1),
        totalQty: qtyToAdd,
        purchasePrice: actualCost,
        costAtSale: actualCost,
        effectiveCost: actualCost,
        wholesalePrice: wholesalePrice,
        retailPrice: retailPrice,
        listPrice: listPrice,
        salePrice: itemSalePrice,
        rateType: rateType,
        pricingSource: itemDiscPct > 0 ? 'discount' : 'catalog',
        discountType: 'percent',
        discountValue: itemDiscPct,
        discountPercent: itemDiscPct,
        discountAmount: itemDiscAmt,
        purchaseDiscountAtSale: purDiscAtSale,
        netAmount: itemNet
      });
      const pageSize = saleState.slipPageSize || 10;
      saleState.slipCurrentPage = Math.ceil(saleState.items.length / pageSize);
    }

    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
    updateSlipMeta();

    if (window.showToast) {
      window.showToast(`Added: ${p.titleEng} (${rateType === 'wholesale' ? 'Wholesale' : 'Retail'} Rs ${rate})`, 'success');
    }
  }

  function adjustCartItemQty(idx, delta) {
    if (!saleState.items[idx]) return;
    const it = saleState.items[idx];
    const newQty = (Number(it.totalQty) || 1) + delta;
    if (newQty <= 0) {
      removeSaleItem(idx);
      return;
    }

    it.totalQty = newQty;
    const packSize = it.packSize || 1;
    it.packQty = Math.floor(newQty / packSize);
    it.unitQty = newQty % packSize;

    const isWp = it.rateType === 'wholesale';
    const listP = (it.listPrice !== undefined && it.listPrice !== null)
      ? Number(it.listPrice)
      : Number((isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
    if (listP > 0 && (Number(it.discountPercent) > 0 || Number(it.discountValue) > 0)) {
      if (it.discountType === 'flat') {
        it.discountAmount = Math.round((Number(it.discountValue || 0) * newQty) * 100) / 100;
      } else {
        it.discountAmount = Math.round(((listP * (Number(it.discountPercent || 0) / 100)) * newQty) * 100) / 100;
      }
    } else {
      it.discountAmount = 0;
    }
    it.netAmount = Math.round((Number(it.salePrice || 0) * newQty) * 100) / 100;

    syncSpecialDiscountInputsFromCart();
    renderItemsTable();
    updateVoucherTotals();
  }

  function updateSlipMeta() {
    const currentTypedName = el.customerName?.value?.trim();
    const chosenCustomer = saleState.selectedCustomer;
    const customerName = currentTypedName || (chosenCustomer ? (chosenCustomer.name || chosenCustomer.partyTitle) : 'Walk-in Cash Customer');
    
    const vNo = el.voucherNo?.value || saleState.voucherNo || '-';
    const vDisplay = document.getElementById('saleVoucherNoDisplay');
    if (vDisplay) vDisplay.textContent = vNo;

    const prevBalBox = document.getElementById('posPrevBalanceBox');
    const rawPrevBal = Number(el.customerPrevBalance?.dataset?.rawBalance || 0);
    if (prevBalBox && el.customerPrevBalance) {
      const formatted = window.formatPKR ? window.formatPKR(rawPrevBal) : `Rs ${rawPrevBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      el.customerPrevBalance.textContent = formatted;
      if (rawPrevBal > 0) {
        prevBalBox.style.borderColor = '#ef4444';
        prevBalBox.style.backgroundColor = '#fef2f2';
        el.customerPrevBalance.style.color = '#dc2626';
      } else if (rawPrevBal < 0) {
        prevBalBox.style.borderColor = '#86efac';
        prevBalBox.style.backgroundColor = '#f0fdf4';
        el.customerPrevBalance.style.color = '#16a34a';
      } else {
        prevBalBox.style.borderColor = '#cbd5e1';
        prevBalBox.style.backgroundColor = '#f8fafc';
        el.customerPrevBalance.style.color = '#0284c7';
      }
    }
  }

  function updateSlipCompanyHeader() {
    // Keep header data synchronized
  }

  function showPosRightView() {}
  function updateRightPanelVisibility() {}
  function renderPosSlipItems() {}
  function renderCatalogPagination() {}
  function renderPosProductCatalog() {
    const f1Modal = document.getElementById('modalProductLookupF1');
    if (f1Modal && !f1Modal.classList.contains('hidden')) {
      renderF1ModalProducts();
    }
  }

  // ========================================================
  // INITIALIZE POS CONTROLS & LISTENERS
  // ========================================================
  function initPosCatalog() {
    // 1. Dual Pricing Mode Segmented Controls (Header & Entry Bar)
    const btnRetail = document.getElementById('btnModeRetail');
    const btnWholesale = document.getElementById('btnModeWholesale');
    const btnEntryRetail = document.getElementById('btnEntryRateRetail');
    const btnEntryWholesale = document.getElementById('btnEntryRateWholesale');

    const handleRetailSwitch = async () => {
      const convert = saleState.items.length > 0 && (window.appConfirm
        ? await window.appConfirm('Convert existing items in bill to Retail Rates as well?', 'Switch Pricing Mode')
        : true);
      setBillPricingMode('retail', convert);
    };
    const handleWholesaleSwitch = async () => {
      const convert = saleState.items.length > 0 && (window.appConfirm
        ? await window.appConfirm('Convert existing items in bill to Wholesale Rates as well?', 'Switch Pricing Mode')
        : true);
      setBillPricingMode('wholesale', convert);
    };

    if (btnRetail) btnRetail.addEventListener('click', handleRetailSwitch);
    if (btnWholesale) btnWholesale.addEventListener('click', handleWholesaleSwitch);
    if (btnEntryRetail) btnEntryRetail.addEventListener('click', handleRetailSwitch);
    if (btnEntryWholesale) btnEntryWholesale.addEventListener('click', handleWholesaleSwitch);

    // Profit Calculation Method Segmented Control (Direct vs List Spread)
    const btnProfitDirect = document.getElementById('btnProfitMethodDirect') || el.btnProfitMethodDirect;
    const btnProfitList = document.getElementById('btnProfitMethodList') || el.btnProfitMethodList;
    const selProfitMethod = document.getElementById('posProfitMethodSelect') || el.posProfitMethodSelect;

    if (btnProfitDirect) btnProfitDirect.addEventListener('click', () => setProfitMethod('direct'));
    if (btnProfitList) btnProfitList.addEventListener('click', () => setProfitMethod('list'));
    if (selProfitMethod) selProfitMethod.addEventListener('change', (e) => setProfitMethod(e.target.value));

    // Toggle collapsible product entry drawer (matches Inventory #btnToggleAddItem)
    const btnToggleSale = document.getElementById('btnToggleAddItemSale');
    const drawerSale = document.getElementById('saleItemEntryDrawer');
    if (btnToggleSale && drawerSale) {
      btnToggleSale.addEventListener('click', () => {
        const isCollapsed = drawerSale.classList.toggle('collapsed');
        btnToggleSale.classList.toggle('active', !isCollapsed);
      });
    }

    // Rate Choice Modal on Item Add listeners
    const cardRetail = document.getElementById('cardChoiceRetail');
    const cardWholesale = document.getElementById('cardChoiceWholesale');
    const btnCloseRateChoice = document.getElementById('btnCloseRateChoiceModal');
    const btnQtyMinus = document.getElementById('btnRateChoiceQtyMinus');
    const btnQtyPlus = document.getElementById('btnRateChoiceQtyPlus');
    const inpQty = document.getElementById('rateChoiceQtyInput');

    if (cardRetail) cardRetail.addEventListener('click', () => confirmRateChoice('retail'));
    if (cardWholesale) cardWholesale.addEventListener('click', () => confirmRateChoice('wholesale'));
    if (btnCloseRateChoice) btnCloseRateChoice.addEventListener('click', closeRateChoiceModal);

    if (btnQtyMinus && inpQty) {
      btnQtyMinus.addEventListener('click', () => {
        const v = Math.max(1, (Number(inpQty.value) || 1) - 1);
        inpQty.value = v;
      });
    }
    if (btnQtyPlus && inpQty) {
      btnQtyPlus.addEventListener('click', () => {
        const v = (Number(inpQty.value) || 1) + 1;
        inpQty.value = v;
      });
    }

    // 2. F1 Product Catalog Modal Triggers
    const btnF1Main = document.getElementById('btnF1ProductLookup');
    const btnF1Browse = document.getElementById('btnPosOpenCatalogModal');
    const btnCloseF1 = document.getElementById('btnCloseProductLookupF1');
    const btnPopoutF1 = document.getElementById('btnF1PopoutWindow');

    if (btnF1Main) btnF1Main.addEventListener('click', openProductLookupModal);
    if (btnF1Browse) btnF1Browse.addEventListener('click', openProductLookupModal);
    if (btnCloseF1) btnCloseF1.addEventListener('click', closeProductLookupModal);
    if (btnPopoutF1) {
      btnPopoutF1.addEventListener('click', () => {
        if (window.findProductAPI?.openWindow) {
          window.findProductAPI.openWindow();
          closeProductLookupModal();
        }
      });
    }

    // 3. F1 Modal Search & Filter Listeners
    const f1Search = document.getElementById('f1ModalSearchInput');
    const f1Clear = document.getElementById('btnF1ModalClearSearch');
    const f1Cat = document.getElementById('f1ModalCategoryFilter');
    const f1Stock = document.getElementById('f1ModalStockFilter');
    const f1Reset = document.getElementById('btnF1ModalReset');

    if (f1Search) {
      f1Search.addEventListener('input', () => {
        f1ModalState.searchQuery = f1Search.value;
        if (f1Clear) f1Clear.classList.toggle('hidden', !f1Search.value);
        f1ModalState.selectedIndex = 0;
        filterF1ModalProducts();
      });

      f1Search.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (f1ModalState.selectedIndex < f1ModalState.filteredProducts.length - 1) {
            setF1SelectedIndex(f1ModalState.selectedIndex + 1);
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (f1ModalState.selectedIndex > 0) {
            setF1SelectedIndex(f1ModalState.selectedIndex - 1);
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (f1ModalState.filteredProducts[f1ModalState.selectedIndex]) {
            const mode = e.shiftKey ? 'wholesale' : (saleState.rateMode || 'retail');
            selectF1Product(f1ModalState.selectedIndex, mode);
            // Keep panel open so user can continuously add multiple items without closing
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeProductLookupModal();
        }
      });
    }

    if (f1Clear) {
      f1Clear.addEventListener('click', () => {
        if (f1Search) {
          f1Search.value = '';
          f1ModalState.searchQuery = '';
          f1Clear.classList.add('hidden');
          f1ModalState.selectedIndex = 0;
          filterF1ModalProducts();
          f1Search.focus();
        }
      });
    }

    if (f1Cat) {
      f1Cat.addEventListener('change', () => {
        f1ModalState.selectedCategory = f1Cat.value;
        f1ModalState.selectedIndex = 0;
        filterF1ModalProducts();
      });
    }

    if (f1Stock) {
      f1Stock.addEventListener('change', () => {
        f1ModalState.stockFilter = f1Stock.value;
        f1ModalState.selectedIndex = 0;
        filterF1ModalProducts();
      });
    }

    if (f1Reset) {
      f1Reset.addEventListener('click', () => {
        if (f1Search) f1Search.value = '';
        if (f1Cat) f1Cat.value = '';
        if (f1Stock) f1Stock.value = 'all';
        if (f1Clear) f1Clear.classList.add('hidden');
        f1ModalState.searchQuery = '';
        f1ModalState.selectedCategory = '';
        f1ModalState.stockFilter = 'all';
        f1ModalState.selectedIndex = 0;
        filterF1ModalProducts();
      });
    }

    // 4. Barcode / Fast Code Scanner Input
    const barcodeInput = document.getElementById('posBarcodeInput');
    if (barcodeInput) {
      barcodeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const codeVal = barcodeInput.value.trim().toLowerCase();
          if (!codeVal) return;

          const match = (window.appData?.products || []).find(p => 
            String(p.code || '').toLowerCase() === codeVal ||
            String(p.barcode || '').toLowerCase() === codeVal ||
            String(p.shortCode || '').toLowerCase() === codeVal ||
            String(p.additionalCode || '').toLowerCase() === codeVal
          );

          if (match) {
            const qtyInput = document.getElementById('posFastQty');
            const qty = Math.max(1, Number(qtyInput?.value) || 1);
            addProductToCart(match.id, qty, saleState.rateMode);
            barcodeInput.value = '';
            if (qtyInput) qtyInput.value = 1;
            barcodeInput.focus();
          } else {
            if (window.showToast) window.showToast(`No product found with code or barcode "${barcodeInput.value}"`, 'warning');
          }
        }
      });
    }

    // 5. Live Product Search Dropdown Autocomplete
    const liveSearchInput = document.getElementById('posProductSearch');
    const liveDropdown = document.getElementById('posLiveSearchDropdown');
    const liveClearBtn = document.getElementById('posClearSearch');

    if (liveSearchInput && liveDropdown) {
      liveSearchInput.addEventListener('input', () => {
        const q = liveSearchInput.value.trim().toLowerCase();
        if (liveClearBtn) liveClearBtn.classList.toggle('hidden', q.length === 0);

        if (!q) {
          liveDropdown.classList.add('hidden');
          liveDropdown.innerHTML = '';
          return;
        }

        const prods = (window.appData?.products || []).filter(p => {
          return String(p.code || '').toLowerCase().includes(q) ||
            String(p.titleEng || '').toLowerCase().includes(q) ||
            String(p.titleUrdu || '').toLowerCase().includes(q) ||
            String(p.categoryName || '').toLowerCase().includes(q);
        }).slice(0, 10);

        if (prods.length === 0) {
          liveDropdown.innerHTML = '<div class="pos-dropdown-empty">No matching products found</div>';
          liveDropdown.classList.remove('hidden');
          return;
        }

        let html = '';
        prods.forEach(p => {
          const rp = Number(p.retailPrice || 0);
          const wp = Number(p.wholesalePrice || 0);
          const stock = Number(p.stockQty || 0);
          html += `
            <div class="pos-dropdown-item" data-id="${p.id}">
              <div class="dd-left">
                <span class="dd-code">${window.escapeHtml(p.code)}</span>
                <span class="dd-title font-bold">${window.escapeHtml(p.titleEng)}</span>
                ${p.titleUrdu ? `<span class="dd-urdu font-urdu text-muted">(${window.escapeHtml(p.titleUrdu)})</span>` : ''}
                <span class="dd-stock font-num ${stock <= 0 ? 'text-danger' : 'text-success'}">Stock: ${stock}</span>
              </div>
              <div class="dd-actions" onclick="event.stopPropagation()">
                <button type="button" class="btn-dd-add-rate btn-dd-retail" data-id="${p.id}" data-mode="retail" title="Add as Retailer Price">
                  🏷️ + Retail Rs ${rp.toLocaleString()}
                </button>
                <button type="button" class="btn-dd-add-rate btn-dd-wholesale" data-id="${p.id}" data-mode="wholesale" title="Add as Wholesale Price">
                  📦 + Wholesale Rs ${wp.toLocaleString()}
                </button>
              </div>
            </div>
          `;
        });

        liveDropdown.innerHTML = html;
        liveDropdown.classList.remove('hidden');

        // Direct action button clicks
        liveDropdown.querySelectorAll('.btn-dd-add-rate').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const pId = btn.getAttribute('data-id');
            const mode = btn.getAttribute('data-mode');
            const qtyInput = document.getElementById('posFastQty');
            const qty = Math.max(1, Number(qtyInput?.value) || 1);
            addProductToCart(pId, qty, mode, true);
            liveSearchInput.value = '';
            liveDropdown.classList.add('hidden');
            if (qtyInput) qtyInput.value = 1;
            liveSearchInput.focus();
          });
        });

        // Row clicks
        liveDropdown.querySelectorAll('.pos-dropdown-item').forEach(itemEl => {
          itemEl.addEventListener('click', () => {
            const pId = itemEl.getAttribute('data-id');
            const qtyInput = document.getElementById('posFastQty');
            const qty = Math.max(1, Number(qtyInput?.value) || 1);
            addProductToCart(pId, qty);
            liveSearchInput.value = '';
            liveDropdown.classList.add('hidden');
            if (qtyInput) qtyInput.value = 1;
            liveSearchInput.focus();
          });
        });
      });

      if (liveClearBtn) {
        liveClearBtn.addEventListener('click', () => {
          liveSearchInput.value = '';
          liveDropdown.classList.add('hidden');
          liveClearBtn.classList.add('hidden');
          liveSearchInput.focus();
        });
      }

      document.addEventListener('click', (e) => {
        if (!liveSearchInput.contains(e.target) && !liveDropdown.contains(e.target)) {
          liveDropdown.classList.add('hidden');
        }
      });
    }

    // 6. Quick Walk-In Button
    const btnQuickWalkIn = document.getElementById('btnQuickWalkIn');
    if (btnQuickWalkIn) {
      btnQuickWalkIn.addEventListener('click', () => {
        if (el.customerSelect) el.customerSelect.value = '';
        if (el.customerName) el.customerName.value = 'Walk-in Cash Customer';
        if (el.customerPhone) el.customerPhone.value = '';
        if (el.paymentType) el.paymentType.value = 'Cash';
        if (el.paidAmount) {
          el.paidAmount.value = 0;
          delete el.paidAmount.dataset.userEdited;
        }
        if (el.customerPrevBalance) {
          el.customerPrevBalance.textContent = 'Rs 0.00';
          el.customerPrevBalance.dataset.rawBalance = 0;
        }
        saleState.selectedCustomer = null;
        updateSlipMeta();
        updateVoucherTotals();
      });
    }

    // 7. Clear Bill Button
    const btnClearCart = document.getElementById('btnPosClearCart');
    if (btnClearCart) {
      btnClearCart.addEventListener('click', async () => {
        if (saleState.items.length === 0) return;
        if (await (window.appConfirm ? window.appConfirm('Are you sure you want to clear all items from the current bill?', 'Clear Bill') : Promise.resolve(true))) {
          saleState.items = [];
          renderItemsTable();
          updateVoucherTotals();
        }
      });
    }

    // 8. Global Keyboard Shortcuts
    window.addEventListener('keydown', async (e) => {
      const purView = document.getElementById('viewPurchase');
      const isPur = (window.currentSubTab === 'purchase') || (purView && (purView.classList.contains('active') || (purView.offsetParent !== null && getComputedStyle(purView).display !== 'none')));
      if (isPur) return; // Do not intercept shortcuts if Purchase is active!

      const salesView = document.getElementById('salesView');
      const isSaleActive = (salesView && salesView.classList.contains('active')) || (window.currentTab === 'sale');
      if (!isSaleActive) return;

      const rateModal = document.getElementById('modalSelectRateOnAdd');
      const isRateModalOpen = rateModal && !rateModal.classList.contains('hidden');

      if (isRateModalOpen) {
        if (e.key === '1' || e.key.toLowerCase() === 'r') {
          e.preventDefault();
          confirmRateChoice('retail');
          return;
        }
        if (e.key === '2' || e.key.toLowerCase() === 'w') {
          e.preventDefault();
          confirmRateChoice('wholesale');
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          closeRateChoiceModal();
          return;
        }
      }

      // Quick Bill Mode Switchers
      if (e.altKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        const convert = saleState.items.length > 0 && (window.appConfirm
          ? await window.appConfirm('Convert all items in bill to Retail Rates?', 'Switch Pricing Mode')
          : true);
        setBillPricingMode('retail', convert);
        return;
      }
      if (e.altKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        const convert = saleState.items.length > 0 && (window.appConfirm
          ? await window.appConfirm('Convert all items in bill to Wholesale Rates?', 'Switch Pricing Mode')
          : true);
        setBillPricingMode('wholesale', convert);
        return;
      }

      if (e.key === 'F1') {
        e.preventDefault();
        e.stopPropagation();
        openProductLookupModal();
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (currentSaleSubTab === 'return') {
          resetReturnForm();
        } else {
          resetVoucher();
        }
      }
      if ((e.ctrlKey && e.key.toLowerCase() === 's') || e.key === 'F10') {
        e.preventDefault();
        if (currentSaleSubTab === 'return') {
          saveSaleReturn();
        } else {
          saveSaleVoucher();
        }
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (el.modalReceipt && !el.modalReceipt.classList.contains('hidden')) {
          doPrintSaleBill();
        } else if (retEl.modalReceipt && !retEl.modalReceipt.classList.contains('hidden')) {
          doPrintReturnBill();
        } else if (currentSaleSubTab === 'return') {
          if (retEl.btnPrint) retEl.btnPrint.click();
        } else {
          openReceiptModal();
        }
      }
      if (e.key === 'Escape') {
        closeProductLookupModal();
        closeRateChoiceModal();
        closeBillStatusModal();
        if (el.modalReceipt) el.modalReceipt.classList.add('hidden');
        if (el.modalHistory) el.modalHistory.classList.add('hidden');
        if (retEl.modalReceipt) retEl.modalReceipt.classList.add('hidden');
        if (retEl.modalHistory) retEl.modalHistory.classList.add('hidden');
        if (retEl.modalAddReturn) retEl.modalAddReturn.classList.add('hidden');
      }
    });

    if (el.customerName) {
      el.customerName.addEventListener('input', () => {
        const val = el.customerName.value.trim().toLowerCase();
        if (val && val !== 'walk-in cash customer' && val !== 'walk-in customer') {
          const matched = (sharedAllParties || []).find(p => (p.name || '').trim().toLowerCase() === val);
          if (matched && (!saleState.selectedCustomer || String(saleState.selectedCustomer.id) !== String(matched.id))) {
            if (el.customerSelect) el.customerSelect.value = matched.id;
            selectCustomerEntity(matched.id);
            return;
          }
        }
        updateSlipMeta();
      });
    }
    if (el.customerSelect) el.customerSelect.addEventListener('change', updateSlipMeta);
    if (el.paymentType) {
      el.paymentType.addEventListener('change', () => {
        const mode = el.paymentType.value;
        if (el.paidAmount) {
          delete el.paidAmount.dataset.userEdited;
          if (mode === 'Credit') {
            el.paidAmount.value = 0;
          } else {
            const gross = (saleState.items || []).reduce((s, it) => s + Number(it.netAmount || 0), 0);
            const disc = Number(el.specialDiscount?.value) || 0;
            const net = Math.max(0, gross - disc);
            el.paidAmount.value = net > 0 ? net : 0;
          }
        }
        updateSlipMeta();
        updateVoucherTotals();
      });
    }
    if (el.entryDate) el.entryDate.addEventListener('change', updateSlipMeta);

    renderItemsTable();
    updateSlipMeta();
  }

  function initElements() {
    el.view = document.getElementById('salesView');
    if (!el.view) return;

    // Header buttons
    el.btnNew = document.getElementById('btnSaleNew');
    el.btnSave = document.getElementById('btnSaleSave');
    el.btnPrint = document.getElementById('btnSalePrint');
    el.btnHistory = document.getElementById('btnSaleHistory');
    el.btnDelete = document.getElementById('btnSaleDelete');

    // Meta inputs
    el.entryDate = document.getElementById('saleEntryDate');
    el.voucherNo = document.getElementById('saleVoucherNo');
    el.manualNo = document.getElementById('saleManualNo');
    el.partyTypeSelect = document.getElementById('salePartyTypeSelect');
    el.paymentType = document.getElementById('salePaymentType');

    // Secondary bar (Dynamic Customer / Party selection)
    el.partySelectLabel = document.getElementById('salePartySelectLabel');
    el.customerSelect = document.getElementById('saleCustomerSelect');
    el.customerNameLabel = document.getElementById('saleCustomerNameLabel');
    el.customerName = document.getElementById('saleCustomerName');
    el.customerPhone = document.getElementById('saleCustomerPhone');
    el.customerArea = document.getElementById('saleCustomerArea');
    el.customerPrevBalance = document.getElementById('saleCustomerPrevBalance');
    el.storeTitle = document.getElementById('saleStoreTitle');
    el.description = document.getElementById('saleDescription');
    el.remarksInput = document.getElementById('saleRemarksInput');

    // Item Entry Row
    el.itemCode = document.getElementById('saleItemCode');
    el.btnFindProduct = document.getElementById('btnSaleFindProduct');
    el.productSelect = document.getElementById('saleProductSelect');
    el.productSearchInput = document.getElementById('saleProductSearchInput');
    el.productDropdownList = document.getElementById('saleProductDropdownList');
    el.packSize = document.getElementById('salePackSize');
    el.packQty = document.getElementById('salePackQty');
    el.unitQty = document.getElementById('saleUnitQty');
    el.totalQty = document.getElementById('saleTotalQty');
    el.availableStock = document.getElementById('saleAvailableStock');

    // Multi-Rate Visibility Elements (CORE FEATURE)
    el.costPill = document.getElementById('salePurchasePricePill');
    el.wholesalePill = document.getElementById('saleWholesalePricePill');
    el.retailPill = document.getElementById('saleRetailPricePill');
    el.salePrice = document.getElementById('saleSalePriceInput');
    el.discountPercent = document.getElementById('saleDiscountPercent');
    el.lineAmount = document.getElementById('saleLineAmount');
    el.btnAddItem = document.getElementById('btnSaleAddItem');
    el.btnProfitMethodDirect = document.getElementById('btnProfitMethodDirect');
    el.btnProfitMethodList = document.getElementById('btnProfitMethodList');
    el.posProfitMethodSelect = document.getElementById('posProfitMethodSelect');
    el.saleProfitPillLabel = document.getElementById('saleProfitPillLabel');

    // Items Table
    el.itemsTableBody = document.getElementById('saleItemsTableBody');
    el.emptyTableState = document.getElementById('saleItemsEmptyState');

    // Totals & Footer
    el.totalItemsCount = document.getElementById('saleTotalItemsCount');
    el.totalPiecesCount = document.getElementById('saleTotalPiecesCount');
    el.totalProfitPreview = document.getElementById('saleTotalProfitPreview');
    el.totalProfitMarginBadge = document.getElementById('saleTotalProfitMarginBadge');
    el.grossTotal = document.getElementById('saleGrossTotal');
    el.specialDiscount = document.getElementById('saleSpecialDiscount');
    el.specialDiscountPercent = document.getElementById('saleSpecialDiscountPercent');
    el.netTotal = document.getElementById('saleNetTotal');
    el.paidAmount = document.getElementById('salePaidAmount');
    el.balanceDue = document.getElementById('saleBalanceDue');
    el.returnChange = document.getElementById('saleReturnChange');
    el.finalCustomerBalance = document.getElementById('saleFinalCustomerBalance');

    // Receipt Modal & Print Studio
    el.modalReceipt = document.getElementById('modalSaleReceipt');
    el.receiptArea = document.getElementById('thermalReceiptPrintArea');
    el.btnCloseReceipt = document.getElementById('btnCloseSaleReceipt');
    el.btnDoPrintReceipt = document.getElementById('btnDoPrintSaleReceipt');
    el.printStudioBadge = document.getElementById('printStudioVoucherBadge');
    el.tplButtons = document.querySelectorAll('.sale-tpl-btn');
    el.thermalWidthBox = document.getElementById('saleThermalWidthBox');
    el.thermalWidthSelect = document.getElementById('saleThermalWidthSelect');
    el.chkIncludePrevBill = document.getElementById('chkSaleIncludePrevBill');
    el.prevBillInputWrap = document.getElementById('salePrevBillInputWrap');
    el.chkIncludeNote = document.getElementById('chkSaleIncludeNote');
    el.printNoteInputWrap = document.getElementById('salePrintNoteInputWrap');
    el.inpPrintNote = document.getElementById('inpSalePrintNote');
    el.inpPrevBillAmount = document.getElementById('inpSalePrevBillAmount');

    // History Modal
    el.modalHistory = document.getElementById('modalSaleHistory');
    el.historyTableBody = document.getElementById('saleHistoryTableBody');
    el.btnCloseHistory = document.getElementById('btnCloseSaleHistory');
    el.historySearchInput = document.getElementById('saleHistorySearchInput');

    // Modal: Add Sale Voucher (Clean Form Popup)
    el.modalAddSale = document.getElementById('modalAddSale');
    el.btnOpenAddSaleModal = document.getElementById('btnOpenAddSaleModal');
    el.btnCloseAddSaleModal = document.getElementById('btnCloseAddSaleModal');
    el.btnCancelAddSaleModal = document.getElementById('btnCancelAddSaleModal');
    el.modalSaleVoucherNoDisplay = document.getElementById('modalSaleVoucherNoDisplay');
    el.chkSalePrintReceipt = document.getElementById('chkSalePrintReceipt');

    // Sales Master Table & Filter Elements
    el.saleFilterSearch = document.getElementById('saleFilterSearch');
    el.saleFilterDate = document.getElementById('saleFilterDate');
    el.btnSaleFilterToday = document.getElementById('btnSaleFilterToday');
    el.btnSaleFilterAll = document.getElementById('btnSaleFilterAll');
    el.saleFilterMode = document.getElementById('saleFilterMode');
    el.btnSaleResetFilters = document.getElementById('btnSaleResetFilters');
    el.saleResultsCounter = document.getElementById('saleResultsCounter');
    el.salesMasterTableBody = document.getElementById('salesMasterTableBody');
    el.salesEmptyState = document.getElementById('salesEmptyState');

    // Sales History Pagination Controls
    el.btnSalesHistoryPrev = document.getElementById('btnSalesHistoryPrev');
    el.btnSalesHistoryNext = document.getElementById('btnSalesHistoryNext');
    el.salesHistoryPaginationNumbers = document.getElementById('salesHistoryPaginationNumbers');
    el.salesHistoryPaginationInfo = document.getElementById('salesHistoryPaginationInfo');
    el.salesHistoryPageSize = document.getElementById('salesHistoryPageSize');
    el.btnSalesTopPrev = document.getElementById('btnSalesTopPrev');
    el.btnSalesTopNext = document.getElementById('btnSalesTopNext');
    el.salesTopPageIndicator = document.getElementById('salesTopPageIndicator');
    el.salesHistoryPaginationBar = document.getElementById('salesHistoryPaginationBar');

    // Quick Status Switcher Tabs (All, Paid, Estimated)
    el.btnSaleTabFilterAll = document.getElementById('btnSaleTabFilterAll');
    el.btnSaleTabFilterPaid = document.getElementById('btnSaleTabFilterPaid');
    el.btnSaleTabFilterEstimated = document.getElementById('btnSaleTabFilterEstimated');
    el.badgeCountAllSales = document.getElementById('badgeCountAllSales');
    el.badgeCountPaidSales = document.getElementById('badgeCountPaidSales');
    el.badgeCountEstimatedSales = document.getElementById('badgeCountEstimatedSales');

    // Modal History Quick Filters
    el.btnModalHistFilterAll = document.getElementById('btnModalHistFilterAll');
    el.btnModalHistFilterPaid = document.getElementById('btnModalHistFilterPaid');
    el.btnModalHistFilterEstimated = document.getElementById('btnModalHistFilterEstimated');

    // Bill Status Elements (Paid Bill vs Estimated Bill)
    el.saleBillStatus = document.getElementById('saleBillStatus');
    el.modalBillStatusChoice = document.getElementById('modalSaleBillStatusChoice');
    el.btnChoosePaidBill = document.getElementById('btnChoosePaidBill');
    el.btnChooseEstimatedBill = document.getElementById('btnChooseEstimatedBill');
    el.btnCloseSaleBillStatusModal = document.getElementById('btnCloseSaleBillStatusModal');
    el.btnCancelSaleBillStatusModal = document.getElementById('btnCancelSaleBillStatusModal');
    el.saleFilterStatus = document.getElementById('saleFilterStatus');
  }

  // ========================================================
  // INITIALIZATION & CUSTOMER POPULATION
  // ========================================================
  async function initSalesModule() {
    initElements();
    if (!el.view) return;

    if (window.setupSearchableProductDropdown && el.productSearchInput && el.productDropdownList) {
      window.setupSearchableProductDropdown({
        inputEl: el.productSearchInput,
        dropdownEl: el.productDropdownList,
        codeEl: el.itemCode,
        selectEl: el.productSelect,
        onSelect: (prod) => selectProduct(prod),
        nextFocusEl: () => el.packQty
      });
    }

    bindEvents();
    setProfitMethod(saleState.profitMethod || (typeof localStorage !== 'undefined' && localStorage.getItem('pos_profit_method')) || 'direct');
    await loadNextVoucherNo();
    await loadPartyTypes();
    populateProductDropdown();
    resetVoucher();
    await loadAndRenderSalesTable();
    initPosCatalog();
  }

  async function loadNextVoucherNo() {
    try {
      if (window.salesAPI?.getNextVoucherNo) {
        saleState.voucherNo = await window.salesAPI.getNextVoucherNo();
      } else {
        saleState.voucherNo = 'SV-' + String(Date.now()).slice(-4);
      }
      if (el.voucherNo) el.voucherNo.value = saleState.voucherNo;
      if (el.modalSaleVoucherNoDisplay) el.modalSaleVoucherNoDisplay.textContent = saleState.voucherNo;
    } catch (e) {
      console.error('Failed to get next voucher no:', e);
    }
  }

  // ========================================================
  // ========================================================
  // PARTY TYPES INTEGRATION (DYNAMIC FROM GENERAL INFO)
  // ========================================================
  let sharedPartyTypes = [];
  let sharedAllParties = [];
  let sharedCompanyInfo = null;

  function getPartyEntityLabel(typeName) {
    if (!typeName) return 'Customer Name';
    const lower = typeName.toLowerCase().trim();
    if (lower.includes('vendor') || lower.includes('supplier')) return 'Vendor Name';
    if (lower.includes('wholesaler')) return 'Wholesaler Name';
    if (lower.includes('retailer')) return 'Retailer Name';
    if (lower.includes('distributor')) return 'Distributor Name';
    if (lower.includes('customer')) return 'Customer Name';
    return `${typeName} Name`;
  }

  async function loadCompanyInfo() {
    try {
      if (window.generalInfoAPI?.getGeneralInfo) {
        const gi = await window.generalInfoAPI.getGeneralInfo();
        if (gi?.companyInfo) sharedCompanyInfo = gi.companyInfo;
      }
    } catch (e) {
      console.warn('Could not load company info for sales receipts:', e);
    }
  }

  async function loadAllParties() {
    try {
      if (window.generalInfoAPI?.getParties) {
        sharedAllParties = (await window.generalInfoAPI.getParties()) || [];
      }
    } catch (e) {
      console.warn('Could not load parties from generalInfoAPI:', e);
      sharedAllParties = [];
    }
  }

  async function loadPartyTypes() {
    await loadCompanyInfo();
    await loadAllParties();
    try {
      if (window.generalInfoAPI?.getPartyTypes) {
        sharedPartyTypes = await window.generalInfoAPI.getPartyTypes();
      }
    } catch (e) {
      console.warn('Could not load party types from generalInfoAPI:', e);
    }

    if (!sharedPartyTypes || sharedPartyTypes.length === 0) {
      sharedPartyTypes = [
        { id: 'pt-1', name: 'Customer', code: 'CUST', description: 'Standard purchasing client or buyer' },
        { id: 'pt-2', name: 'Vendor / Supplier', code: 'VEND', description: 'Goods supplier and manufacturer' },
        { id: 'pt-3', name: 'Wholesaler', code: 'WHL', description: 'Bulk quantity trade partner' },
        { id: 'pt-4', name: 'Retailer', code: 'RET', description: 'Small to mid volume store merchant' },
        { id: 'pt-5', name: 'Distributor', code: 'DIST', description: 'Regional authorized distributor' }
      ];
    }

    populatePartyTypeDropdowns();
    populateCustomerDropdown();
  }

  function populatePartyTypeDropdowns() {
    const list = sharedPartyTypes || [];
    [el.partyTypeSelect, retEl.partyTypeSelect].forEach(selectEl => {
      if (!selectEl || selectEl.tagName !== 'SELECT') return;
      const currentVal = selectEl.value;
      selectEl.innerHTML = '<option value="">Select Party Type</option>';
      list.forEach(pt => {
        const opt = document.createElement('option');
        opt.value = pt.id;
        opt.textContent = `${pt.name}${pt.code ? ` (${pt.code})` : ''}`;
        opt.dataset.partyType = JSON.stringify(pt);
        selectEl.appendChild(opt);
      });
      if (currentVal) selectEl.value = currentVal;
    });
  }

  function populateCustomerDropdown(pt) {
    if (!el.customerSelect) return;
    const preservedVal = String(el.customerSelect.value || saleState.selectedCustomer?.id || '');
    el.customerSelect.innerHTML = `<option value="">Select Staff / Customer</option>`;

    let list = sharedAllParties || [];
    if (pt) {
      const ptIdStr = String(pt.id || '').toLowerCase();
      const ptNameLower = (pt.name || '').toLowerCase().trim();
      const filtered = list.filter(p => {
        if (p.partyTypeId && String(p.partyTypeId).toLowerCase() === ptIdStr) return true;
        const pType = (p.partyTypeName || p.partyType || '').toLowerCase().trim();
        return pType && (pType === ptNameLower || ptNameLower.includes(pType) || pType.includes(ptNameLower));
      });
      if (filtered.length > 0) {
        list = filtered;
      }
    }

    list.forEach(p => {
      const pName = p.name || p.partyTitle || 'Party';
      const pDetail = [p.city || p.areaName, p.phone].filter(Boolean).join(' • ');
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = pDetail ? `${pName} — ${pDetail}` : pName;
      opt.dataset.party = JSON.stringify(p);
      el.customerSelect.appendChild(opt);
    });

    if (preservedVal) {
      let optExists = Array.from(el.customerSelect.options).some(o => String(o.value) === preservedVal);
      if (!optExists && saleState.selectedCustomer && String(saleState.selectedCustomer.id) === preservedVal) {
        const sc = saleState.selectedCustomer;
        const pName = sc.name || sc.partyTitle || 'Party';
        const pDetail = [sc.city || sc.areaName, sc.phone].filter(Boolean).join(' • ');
        const opt = document.createElement('option');
        opt.value = sc.id;
        opt.textContent = pDetail ? `${pName} — ${pDetail}` : pName;
        opt.dataset.party = JSON.stringify(sc);
        el.customerSelect.appendChild(opt);
        optExists = true;
      }
      if (optExists) {
        el.customerSelect.value = preservedVal;
      }
    }
  }

  function populateCustomers() {
    populateCustomerDropdown(saleState.selectedPartyType);
  }

  function selectSalePartyType(partyTypeId) {
    if (!partyTypeId) {
      saleState.selectedPartyType = null;
      saleState.selectedCustomer = null;
      if (el.partySelectLabel) el.partySelectLabel.textContent = 'Registered Staff';
      if (el.customerNameLabel) el.customerNameLabel.textContent = 'Customer Name';
      populateCustomerDropdown(null);
      if (el.customerPhone) el.customerPhone.value = '';
      if (el.customerArea) el.customerArea.value = '';
      if (el.customerPrevBalance) {
        if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = 'Rs 0.00';
        el.customerPrevBalance.textContent = 'Rs 0.00';
        el.customerPrevBalance.dataset.rawBalance = 0;
        el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
      }
      updateVoucherTotals();
      return;
    }

    const pt = sharedPartyTypes.find(t => String(t.id) === String(partyTypeId) || t.name === partyTypeId);
    if (pt) {
      saleState.selectedPartyType = pt;
      const currentCust = saleState.selectedCustomer;
      const custMatchesPt = currentCust && (String(currentCust.partyTypeId) === String(pt.id) || currentCust.partyTypeName === pt.name);

      if (!custMatchesPt) {
        saleState.selectedCustomer = null;
        if (el.customerName) el.customerName.value = '';
        if (el.customerPhone) el.customerPhone.value = '';
        if (el.customerArea) el.customerArea.value = '';
        if (el.customerPrevBalance) {
          if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = 'Rs 0.00';
          el.customerPrevBalance.textContent = 'Rs 0.00';
          el.customerPrevBalance.dataset.rawBalance = 0;
          el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
        }
      }

      // Dynamically update the labels
      if (el.partySelectLabel) {
        el.partySelectLabel.textContent = `${pt.name} Account`;
      }
      if (el.customerNameLabel) {
        el.customerNameLabel.textContent = getPartyEntityLabel(pt.name);
      }

      // Repopulate customer dropdown matching this Party Type
      populateCustomerDropdown(pt);

      const ptLower = (pt.name || '').toLowerCase();
      const ptCodeLower = (pt.code || '').toLowerCase();
      if (ptLower.includes('wholesale') || ptLower.includes('distributor') || ptCodeLower.includes('whl') || ptCodeLower.includes('dist')) {
        saleState.rateMode = 'wholesale';
      } else {
        saleState.rateMode = 'retail';
      }
      if (saleState.selectedProduct) {
        applyRateChoice(saleState.rateMode);
      }

      if (!custMatchesPt) {
        if (el.customerPhone) el.customerPhone.value = '';
        if (el.customerArea) el.customerArea.value = '';
      }
    }
    updateVoucherTotals();
  }

  async function selectCustomerEntity(partyId) {
    if (!partyId) {
      // Walk-in / Cash Customer fallback
      saleState.selectedCustomer = null;
      if (el.customerSelect) el.customerSelect.value = '';
      if (el.customerPhone) el.customerPhone.value = '';
      if (el.customerArea) el.customerArea.value = '';
      if (el.customerPrevBalance) {
        if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = 'Rs 0.00';
        el.customerPrevBalance.textContent = 'Rs 0.00';
        el.customerPrevBalance.dataset.rawBalance = 0;
        el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
      }
      updateSlipMeta();
      updateVoucherTotals();
      return;
    }

    const party = (sharedAllParties || []).find(p => String(p.id) === String(partyId));
    if (!party) return;

    saleState.selectedCustomer = party;
    if (el.customerSelect) {
      const optExists = Array.from(el.customerSelect.options).some(o => String(o.value) === String(party.id));
      if (!optExists) {
        const pName = party.name || party.partyTitle || 'Party';
        const pDetail = [party.city || party.areaName, party.phone].filter(Boolean).join(' • ');
        const opt = document.createElement('option');
        opt.value = party.id;
        opt.textContent = pDetail ? `${pName} — ${pDetail}` : pName;
        opt.dataset.party = JSON.stringify(party);
        el.customerSelect.appendChild(opt);
      }
      el.customerSelect.value = party.id;
    }
    const pName = party.name || party.partyTitle || '';
    if (el.customerName) el.customerName.value = pName;
    if (el.customerPhone) el.customerPhone.value = party.phone || party.altPhone || '';
    if (el.customerArea) el.customerArea.value = party.areaName || party.city || party.provinceName || party.address || '';

    // Always fetch fresh, exact ledger closing balance directly from accountsAPI
    let balance = Number(party.currentBalance !== undefined ? party.currentBalance : (party.openingBalance || 0));
    try {
      if (window.accountsAPI?.getPartyLedger) {
        const ledger = await window.accountsAPI.getPartyLedger(party.id);
        if (ledger && typeof ledger.closingBalance === 'number') {
          balance = ledger.closingBalance;
          party.currentBalance = balance;
        }
      }
    } catch (e) {
      console.warn('Could not fetch ledger closing balance, using party currentBalance:', e);
    }

    // When editing an existing saved sale, exclude this invoice's own saved balanceDue
    // from the customer's closing balance so it is not double-counted as Previous Balance.
    if (saleState.saleId) {
      const editingSale = (saleState.salesList || []).find(x => String(x.id) === String(saleState.saleId));
      if (editingSale && editingSale.billStatus !== 'Estimated' && String(editingSale.partyId) === String(party.id)) {
        const savedDue = Number(editingSale.balanceDue !== undefined ? editingSale.balanceDue : ((Number(editingSale.netAmount) || 0) - (Number(editingSale.paidAmount) || 0))) || 0;
        balance = balance - savedDue;
      }
    }

    if (el.customerPrevBalance) {
      const formatted = window.formatPKR ? window.formatPKR(balance) : `Rs ${balance.toFixed(2)}`;
      if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = formatted;
      el.customerPrevBalance.textContent = formatted;
      el.customerPrevBalance.dataset.rawBalance = balance;
      if (balance > 0) {
        el.customerPrevBalance.className = 'pos-bal-val font-num text-danger font-bold';
      } else if (balance < 0) {
        el.customerPrevBalance.className = 'pos-bal-val font-num text-success font-bold';
      } else {
        el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
      }
    }

    updateSlipMeta();
    updateVoucherTotals();
  }

  function selectReturnPartyType(partyTypeId) {
    if (!partyTypeId) {
      returnState.selectedPartyType = null;
      returnState.selectedCustomer = null;
      if (retEl.customerPhone) retEl.customerPhone.value = '';
      if (retEl.customerArea) retEl.customerArea.value = '';
      if (retEl.customerPrevBalance) {
        if ('value' in retEl.customerPrevBalance) retEl.customerPrevBalance.value = 'Rs 0.00';
        retEl.customerPrevBalance.textContent = 'Rs 0.00';
        retEl.customerPrevBalance.dataset.rawBalance = 0;
      }
      updateReturnTotals();
      return;
    }

    const pt = sharedPartyTypes.find(t => t.id === partyTypeId || t.name === partyTypeId);
    if (pt) {
      returnState.selectedPartyType = pt;
      returnState.selectedCustomer = {
        id: pt.id,
        partyTypeId: pt.id,
        partyTypeName: pt.name,
        partyTitle: pt.name,
        title: pt.name,
        name: pt.name,
        code: pt.code || ''
      };
      if (retEl.customerPhone) retEl.customerPhone.value = pt.code || pt.name;
      if (retEl.customerArea) retEl.customerArea.value = pt.description || pt.name;
    }
    updateReturnTotals();
  }

  function populateProductDropdown() {
    if (!el.productSelect) return;
    const currentVal = el.productSelect.value;
    el.productSelect.innerHTML = '<option value="">Select Product Title</option>';
    const prods = window.appData?.products || [];
    prods.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.code} - ${p.titleEng} (Stock: ${p.stockQty || 0} ${p.unitName || ''})`;
      el.productSelect.appendChild(opt);
    });
    if (currentVal) el.productSelect.value = currentVal;
  }

  // ========================================================
  // PRODUCT SELECTION & LIVE RATES COMPARISON (CORE FEATURE)
  // ========================================================
  function selectProduct(p, shouldFocus = true) {
    if (!p) return;
    // Always resolve against fresh window.appData.products for live stock and rates
    const fresh = (window.appData?.products || []).find(pr => String(pr.id) === String(p.id) || String(pr.code) === String(p.code)) || p;
    saleState.selectedProduct = fresh;

    if (el.itemCode) el.itemCode.value = fresh.code || '';
    if (el.productSelect) el.productSelect.value = fresh.id || '';
    if (el.productSearchInput) el.productSearchInput.value = fresh.titleEng || '';
    if (el.packSize) el.packSize.value = Number(fresh.packSize) || 1;
    if (el.availableStock) {
      el.availableStock.textContent = `${fresh.stockQty || 0} ${fresh.unitName || ''}`;
      el.availableStock.className = (Number(fresh.stockQty) > 0) ? 'badge-price-pill bg-green-pill font-num' : 'badge-price-pill bg-danger-pill font-num';
    }

    // Populate the three distinct rates
    const cost = Number(fresh.purchasePrice || fresh.averageCost || 0);
    const wholesale = Number(fresh.wholesalePrice || 0);
    const retail = Number(fresh.retailPrice || 0);

    // 1. Purchase Price (Cost baseline for staff reference)
    if (el.costPill) {
      el.costPill.textContent = `Rs ${cost.toFixed(2)}`;
      el.costPill.title = 'Purchase Cost Rate (Internal reference)';
    }

    // 2. Wholesale Price (Selectable rate button)
    if (el.wholesalePill) {
      el.wholesalePill.textContent = `Rs ${wholesale.toFixed(2)}`;
      el.wholesalePill.title = 'Click to apply Wholesale Price';
    }

    // 3. Retail Sale Price (Selectable rate button)
    if (el.retailPill) {
      el.retailPill.textContent = `Rs ${retail.toFixed(2)}`;
      el.retailPill.title = 'Click to apply Retail Price';
    }

    // Dynamic rate choice according to selected Party Type
    const ptLower = (saleState.selectedPartyType?.name || '').toLowerCase();
    const ptCodeLower = (saleState.selectedPartyType?.code || '').toLowerCase();
    const isWholesaleParty = ptLower.includes('wholesale') || ptLower.includes('distributor') || ptCodeLower.includes('whl') || ptCodeLower.includes('dist');
    const autoMode = isWholesaleParty ? 'wholesale' : (saleState.rateMode || 'retail');
    applyRateChoice(autoMode);

    // Default quantities
    if (el.packQty) el.packQty.value = 1;
    if (el.unitQty) el.unitQty.value = 0;
    updateLineCalculations();

    // Focus pack quantity for rapid POS operation (only when manual selection, not from F1 catalog)
    if (shouldFocus && el.packQty) el.packQty.focus();
  }

  function applyRateChoice(mode) {
    if (!saleState.selectedProduct) return;
    saleState.rateMode = mode;
    const p = saleState.selectedProduct;

    if (mode === 'wholesale') {
      const wp = Number(p.wholesalePrice || 0);
      const rateToUse = wp > 0 ? wp : Number(p.retailPrice || 0);
      if (el.salePrice) el.salePrice.value = rateToUse.toFixed(2);
      if (el.wholesalePill) el.wholesalePill.classList.add('active-choice');
      if (el.retailPill) el.retailPill.classList.remove('active-choice');
    } else if (mode === 'retail') {
      const rp = Number(p.retailPrice || 0);
      const rateToUse = rp > 0 ? rp : Number(p.wholesalePrice || 0);
      if (el.salePrice) el.salePrice.value = rateToUse.toFixed(2);
      if (el.retailPill) el.retailPill.classList.add('active-choice');
      if (el.wholesalePill) el.wholesalePill.classList.remove('active-choice');
    }

    updateLineCalculations();
  }

  function updateLineCalculations() {
    const packSize = Number(el.packSize?.value) || 1;
    const pQty = Number(el.packQty?.value) || 0;
    const uQty = Number(el.unitQty?.value) || 0;
    const totalQty = (pQty * packSize) + uQty;

    if (el.totalQty) el.totalQty.value = totalQty;

    const rate = Number(el.salePrice?.value) || 0;
    const discPct = Number(el.discountPercent?.value) || 0;
    const grossLine = totalQty * rate;
    const discAmt = grossLine * (discPct / 100);
    const netLine = Math.max(0, grossLine - discAmt);

    if (el.lineAmount) el.lineAmount.value = netLine.toFixed(2);
  }

  // ========================================================
  // LINE ITEM ADD & REMOVE
  // ========================================================
  async function addCurrentItem() {
    const p = saleState.selectedProduct;
    if (!p) {
      if (window.showToast) window.showToast('Please select a product first', 'warning');
      return;
    }

    const packSize = Number(el.packSize?.value) || 1;
    const pQty = Number(el.packQty?.value) || 0;
    const uQty = Number(el.unitQty?.value) || 0;
    const totalQty = (pQty * packSize) + uQty;

    if (totalQty <= 0) {
      if (window.showToast) window.showToast('Quantity must be greater than 0', 'warning');
      return;
    }

    const rate = Number(el.salePrice?.value) || 0;
    if (rate <= 0) {
      if (window.showToast) window.showToast('Please enter a valid sale price', 'warning');
      return;
    }

    const wholesalePrice = Number(p.wholesalePrice || 0);
    const retailPrice = Number(p.retailPrice || 0);
    const rateType = (rate === wholesalePrice) ? 'wholesale' : (rate === retailPrice ? 'retail' : (saleState.rateMode || 'retail'));
    const listPrice = rateType === 'wholesale' ? (wholesalePrice || retailPrice) : (retailPrice || wholesalePrice);

    // Resolve Actual Cost Price:
    let actualCost = 0;
    let purDiscVal = Number(p.purchaseDiscountPercent !== undefined && p.purchaseDiscountPercent !== null ? p.purchaseDiscountPercent : p.companyDiscountPercent) || 0;
    if (purDiscVal > 0 && listPrice > 0) {
      actualCost = Math.round(listPrice * (1 - (purDiscVal / 100)) * 100) / 100;
    } else if (p.effectiveCost !== undefined && p.effectiveCost !== null && Number(p.effectiveCost) > 0 && Number(p.effectiveCost) < listPrice) {
      actualCost = Number(p.effectiveCost);
      purDiscVal = listPrice > 0 ? Number((((listPrice - actualCost) / listPrice) * 100).toFixed(2)) : 0;
    } else if (p.purchasePrice !== undefined && p.purchasePrice !== null && Number(p.purchasePrice) > 0 && Number(p.purchasePrice) < listPrice) {
      actualCost = Number(p.purchasePrice);
      purDiscVal = listPrice > 0 ? Number((((listPrice - actualCost) / listPrice) * 100).toFixed(2)) : 0;
    } else {
      actualCost = Number(p.effectiveCost || p.purchasePrice || p.averageCost || listPrice || 0);
    }
    const purDiscAtSale = purDiscVal > 0 ? purDiscVal : ((listPrice > 0 && actualCost > 0 && actualCost < listPrice) ? Number((((listPrice - actualCost) / listPrice) * 100).toFixed(2)) : 0);
    const costPrice = actualCost;
    const discPct = Number(el.discountPercent?.value) || 0;
    const effectiveListPrice = (discPct === 0 && rate > 0) ? rate : listPrice;
    const grossLine = totalQty * rate;
    const discAmt = grossLine * (discPct / 100);
    const netLine = Math.max(0, grossLine - discAmt);

    const existingIdx = saleState.items.findIndex(it => isSameCartProduct(it, p));

    // Warning if selling below purchase cost!
    if (costPrice > 0 && rate < costPrice) {
      const confirmBelowCost = window.appConfirm
        ? await window.appConfirm(`Warning: Sale rate (Rs ${rate}) is lower than purchase cost (Rs ${costPrice})!\nDo you still want to add this item?`, 'Below Cost Warning')
        : true;
      if (!confirmBelowCost) return;
    }

    // If item already exists in voucher, update it; otherwise push new line item
    if (existingIdx !== -1) {
      const exIt = saleState.items[existingIdx];
      exIt.totalQty += totalQty;
      exIt.packQty = Math.floor(exIt.totalQty / packSize);
      exIt.unitQty = exIt.totalQty % packSize;
      exIt.salePrice = rate;
      exIt.discountPercent = discPct;
      exIt.discountAmount += discAmt;
      exIt.netAmount += netLine;
      if (!exIt.effectiveCost) exIt.effectiveCost = actualCost;
      if (!exIt.costAtSale) exIt.costAtSale = actualCost;
      if (!exIt.purchaseDiscountAtSale) exIt.purchaseDiscountAtSale = purDiscAtSale;
      exIt.listPrice = effectiveListPrice;
      if (!exIt.rateType) exIt.rateType = rateType;
    } else {
      saleState.items.push({
        id: `si-${Date.now()}-${saleState.items.length + 1}`,
        productId: p.id,
        productCode: p.code,
        productTitle: p.titleEng,
        titleUrdu: p.titleUrdu || '',
        packSize,
        packQty: pQty,
        unitQty: uQty,
        totalQty,
        purchasePrice: actualCost,
        costAtSale: actualCost,
        effectiveCost: actualCost,
        wholesalePrice,
        retailPrice,
        listPrice: effectiveListPrice,
        salePrice: rate,
        rateType,
        pricingSource: discPct > 0 ? 'discount' : (rate !== effectiveListPrice ? 'override' : 'catalog'),
        discountType: 'percent',
        discountValue: discPct,
        discountPercent: discPct,
        discountAmount: discAmt,
        purchaseDiscountAtSale: purDiscAtSale,
        netAmount: netLine
      });
    }

    const pageSize = saleState.slipPageSize || 10;
    saleState.slipCurrentPage = Math.ceil(saleState.items.length / pageSize) || 1;

    clearEntryFields();
    renderItemsTable();
    updateVoucherTotals();
    renderPosProductCatalog();

    // Re-focus Code for rapid next entry
    if (el.itemCode) el.itemCode.focus();
  }

  function clearEntryFields() {
    saleState.selectedProduct = null;
    if (el.itemCode) el.itemCode.value = '';
    if (el.productSelect) el.productSelect.value = '';
    if (el.productSearchInput) el.productSearchInput.value = '';
    if (el.packSize) el.packSize.value = 1;
    if (el.packQty) el.packQty.value = 1;
    if (el.unitQty) el.unitQty.value = 0;
    if (el.totalQty) el.totalQty.value = 0;
    if (el.availableStock) el.availableStock.textContent = '-';
    if (el.costPill) el.costPill.textContent = '0.00';
    if (el.wholesalePill) el.wholesalePill.textContent = '0.00';
    if (el.retailPill) el.retailPill.textContent = '0.00';
    if (el.salePrice) el.salePrice.value = '0.00';
    if (el.discountPercent) el.discountPercent.value = '0.0';
    if (el.lineAmount) el.lineAmount.value = '0.00';
  }

  function removeSaleItem(idx) {
    if (idx >= 0 && idx < saleState.items.length) {
      saleState.items.splice(idx, 1);
      const pageSize = saleState.slipPageSize || 10;
      const totalPages = Math.ceil(saleState.items.length / pageSize) || 1;
      if (saleState.slipCurrentPage > totalPages) {
        saleState.slipCurrentPage = totalPages;
      }
      if (saleState.items.length === 0) {
        const specPctInput = document.getElementById('saleSpecialDiscountPercent') || el.specialDiscountPercent;
        const specDiscAmtInput = document.getElementById('saleSpecialDiscount') || el.specialDiscount;
        if (specPctInput) specPctInput.value = 0;
        if (specDiscAmtInput) specDiscAmtInput.value = 0;
      } else {
        syncSpecialDiscountInputsFromCart();
      }
      renderItemsTable();
      updateVoucherTotals();
      renderPosProductCatalog();
    }
  }

  // ========================================================
  // RENDER LINE ITEMS & TOTALS (Fixed-Height Paginated Slip)
  // ========================================================
  function renderItemsTable() {
    updateRightPanelVisibility();
    const countBadge = document.getElementById('posCartCountBadge');
    if (countBadge) countBadge.textContent = saleState.items.length;
    if (el.totalItemsCount) el.totalItemsCount.textContent = saleState.items.length;
    const billBadge = document.getElementById('posBillItemCountBadge');
    if (billBadge) billBadge.textContent = `${saleState.items.length} ${saleState.items.length === 1 ? 'Item' : 'Items'}`;
    const srNoEl = document.getElementById('pieSaleSrNo');
    if (srNoEl) srNoEl.value = saleState.items.length + 1;

    const modeLabel = document.getElementById('posActiveRateModeLabel');
    if (modeLabel) {
      if (saleState.rateMode === 'wholesale') {
        modeLabel.textContent = 'Wholesale Rate';
        modeLabel.style.color = '#7c3aed';
      } else {
        modeLabel.textContent = 'Retail Rate';
        modeLabel.style.color = '#0284c7';
      }
    }

    if (!el.itemsTableBody) {
      el.itemsTableBody = document.getElementById('saleItemsTableBody');
    }
    if (!el.itemsTableBody) return;
    el.itemsTableBody.innerHTML = '';

    const emptyState = document.getElementById('saleItemsEmptyState');
    const paginationBar = document.getElementById('posSlipPaginationBar');
    const btnSell = document.getElementById('btnSaleSave');

    if (saleState.items.length === 0) {
      if (emptyState) emptyState.style.display = 'flex';
      if (paginationBar) paginationBar.style.display = 'none';
      const headerPag = document.getElementById('posHeaderPaginationBar');
      if (headerPag) headerPag.style.display = 'none';
      if (btnSell) {
        btnSell.disabled = false;
        btnSell.style.opacity = '0.7';
        btnSell.style.cursor = 'pointer';
      }
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (btnSell) {
      btnSell.disabled = false;
      btnSell.style.opacity = '1';
      btnSell.style.cursor = 'pointer';
    }

    const pageSize = saleState.slipPageSize || 10;
    const totalPages = Math.ceil(saleState.items.length / pageSize) || 1;
    if (!saleState.slipCurrentPage || saleState.slipCurrentPage < 1) saleState.slipCurrentPage = 1;
    if (saleState.slipCurrentPage > totalPages) saleState.slipCurrentPage = totalPages;

    const currentPage = saleState.slipCurrentPage;
    const startIdx = (currentPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, saleState.items.length);
    const visibleItems = saleState.items.slice(startIdx, endIdx);

    const isShowConfidential = window.appSettings ? (window.appSettings.showCostAndProfitOnBilling !== 'false' && window.appSettings.showCostAndProfitOnBilling !== false) : true;

    visibleItems.forEach((item, relIdx) => {
      const idx = startIdx + relIdx;
      const isListMethod = (saleState.profitMethod === 'list');
      const prod = (window.appData?.products || []).find(pr => String(pr.id) === String(item.productId) || String(pr.code) === String(item.productCode));
      const availStock = prod ? Number(prod.stockQty || 0) : 999999;
      const isWholesale = item.rateType === 'wholesale';
      const rp = Number(item.retailPrice || (prod ? prod.retailPrice : 0) || 0);
      const wp = Number(item.wholesalePrice || (prod ? prod.wholesalePrice : 0) || 0);
      const listP = Number(item.listPrice || (isWholesale ? (wp || rp) : (rp || wp)) || item.salePrice || 0);
      const cp = Number(
        (item.effectiveCost !== undefined && item.effectiveCost !== null && Number(item.effectiveCost) > 0)
          ? item.effectiveCost
          : ((item.costAtSale !== undefined && item.costAtSale !== null && Number(item.costAtSale) > 0)
              ? item.costAtSale
              : ((item.purchasePrice !== undefined && item.purchasePrice !== null && Number(item.purchasePrice) > 0)
                  ? item.purchasePrice
                  : (prod ? (prod.effectiveCost || prod.purchasePrice || prod.averageCost || 0) : 0)))
      );

      const purDiscAtSale = (listP > 0 && cp > 0) ? Number((((listP - cp) / listP) * 100).toFixed(2)) : (item.purchaseDiscountAtSale ? Number(item.purchaseDiscountAtSale) : null);
      const purDiscText = purDiscAtSale !== null ? (purDiscAtSale.toFixed(2) + '%') : '-';
      const purCostText = cp > 0 ? ('Rs ' + cp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) : '-';

      const itemCostBadge = isShowConfidential ? `
        <div class="pos-pur-bench-line" style="font-size: 11px; color: #64748b; margin-top: 2px;">
          ${isListMethod
            ? `List: <span class="font-num font-bold" style="color: #475569;">Rs ${listP > 0 ? listP.toFixed(2) : '-'}</span> | Pur Disc: <strong style="color: #7c3aed; cursor: pointer; text-decoration: underline;" onclick="window.SalesModule.editItemPurDisc(${idx})" title="Click to edit purchase benchmark discount % for this product">${purDiscText} ✏️</strong>`
            : `Pur Cost: <span class="font-num font-bold" style="color: #475569;">${purCostText}</span> | Pur Disc: <strong style="color: #7c3aed; cursor: pointer; text-decoration: underline;" onclick="window.SalesModule.editItemPurDisc(${idx})" title="Click to edit purchase benchmark discount % for this product">${purDiscText} ✏️</strong>`
          }
        </div>
      ` : '';

      // Live profit calculations per row
      const sp = Number(item.salePrice || 0);
      const profitPerUnit = sp - cp;
      const lineProfit = profitPerUnit * Number(item.totalQty || 0);

      // Sale discount % from list
      const saleDiscPct = listP > 0 ? Number((((listP - sp) / listP) * 100).toFixed(2)) : 0;
      const spreadPts = purDiscAtSale !== null ? (purDiscAtSale - saleDiscPct) : null;
      const marginOnSale = sp > 0 ? ((profitPerUnit / sp) * 100) : 0;

      // Color coding: green when profit > 0, amber when ~0, red when negative
      let profitColor = '#15803d';
      if (Math.abs(profitPerUnit) <= 0.005) {
        profitColor = '#b45309';
      } else if (profitPerUnit < -0.005) {
        profitColor = '#dc2626';
      }

      const qtyVal = Number(item.totalQty || 1);
      let profitText = '';
      let marginText = '';

      if (isListMethod) {
        // Method 2: List Method (Purchase Discount - Sale Discount)
        profitText = `Spread: Rs ${lineProfit.toFixed(2)}`;
        marginText = (spreadPts !== null && !isNaN(spreadPts))
          ? `Spread: ${(spreadPts >= 0 ? '+' : '') + spreadPts.toFixed(1)}%`
          : 'Spread: -';
      } else {
        // Method 1: Direct Method (Sale Price - Cost Price)
        profitText = qtyVal > 1 
          ? `Profit: Rs ${lineProfit.toFixed(2)} (${profitPerUnit.toFixed(2)}/u)`
          : `Profit: Rs ${lineProfit.toFixed(2)}`;
        marginText = `Margin: ${marginOnSale.toFixed(1)}%`;
      }

      const rowProfitPill = isShowConfidential ? `
        <div class="pos-row-profit-deck" style="display: flex; flex-direction: column; align-items: flex-end; justify-content: center; margin-top: 2px; font-size: 10px; font-weight: 600; color: ${profitColor}; line-height: 1.25; text-align: right; max-width: 100%; overflow: hidden;">
          <span style="display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right;">${profitText}</span>
          <span style="display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right;">${marginText}</span>
          ${profitPerUnit < -0.005 ? '<span style="color: #dc2626; font-size: 9px; font-weight: 800; background: #fee2e2; border: 1px solid #fecaca; padding: 1px 5px; border-radius: 3px; margin-top: 1px; white-space: nowrap;">Selling below cost</span>' : ''}
        </div>
      ` : '';

      const rateToggleBtn = `
        <div class="pos-row-rate-group" role="group" aria-label="Rate Selection">
          <button type="button" class="btn-rate-seg btn-seg-retail ${!isWholesale ? 'active' : ''}" 
            onclick="window.SalesModule.toggleItemRate(${idx}, 'retail')" title="Retail Price: Rs ${rp.toLocaleString()}">
            Retail
          </button>
          <button type="button" class="btn-rate-seg btn-seg-wholesale ${isWholesale ? 'active' : ''}" 
            onclick="window.SalesModule.toggleItemRate(${idx}, 'wholesale')" title="Wholesale Price: Rs ${wp.toLocaleString()}">
            Wholesale
          </button>
        </div>
      `;

      const discValDisplay = Number(item.discountValue !== undefined ? item.discountValue : (item.discountPercent || 0));
      const isFlatDisc = (item.discountType === 'flat');

      const tr = document.createElement('tr');
      tr.className = 'pos-bill-row';
      tr.style.height = '50px';
      tr.innerHTML = `
        <td class="pos-cell-sr text-center font-num" style="text-align: center; vertical-align: middle; font-weight: 700; font-size: 12px; color: #64748b;">${idx + 1}</td>
        <td class="pos-cell-code font-num font-bold text-center" style="text-align: center; vertical-align: middle; font-size: 12px; color: #0284c7;">${window.escapeHtml(item.productCode || '-')}</td>
        <td class="pos-cell-title" style="text-align: left; padding-left: 14px; vertical-align: middle;" title="${window.escapeHtml(item.productTitle || '')}">
          <div class="pos-bill-title font-bold" style="color: #0f172a; font-size: 13.5px; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${window.escapeHtml(item.productTitle || '')}</div>
          ${itemCostBadge}
        </td>
        <td class="pos-cell-stock text-center" style="text-align: center; vertical-align: middle;">
          <span class="pos-stock-badge font-num font-bold" style="padding: 2px 7px; border-radius: 4px; font-size: 12px; ${availStock <= 0 ? 'background: #fee2e2; color: #dc2626;' : (availStock <= 5 ? 'background: #fef3c7; color: #d97706;' : 'background: #dcfce7; color: #15803d;')}">
            ${availStock}
          </span>
        </td>
        <td class="pos-cell-ratetype text-center" style="text-align: center; vertical-align: middle;">
          ${rateToggleBtn}
        </td>
        <td class="pos-cell-rate text-center" style="text-align: center; vertical-align: middle;">
          <div class="pos-inline-input-wrap rate-input-wrap" style="display: inline-flex; align-items: center; justify-content: center; gap: 4px; margin: 0 auto;">
            <span class="cur-sym" style="font-size: 11px; font-weight: 700; color: #64748b;">Rs</span>
            <input type="number" class="pos-inline-inp font-num font-bold text-center" 
              style="width: 78px; height: 30px; padding: 2px 6px; border: 1.5px solid #cbd5e1; border-radius: 6px; text-align: center; font-size: 13px; color: #0f172a;" 
              value="${Number(item.salePrice || 0)}" min="0" step="0.01" 
              onchange="window.SalesModule.changeItemRate(${idx}, this.value)" 
              onfocus="this.select()" 
              title="Edit unit sale rate">
          </div>
        </td>
        <td class="pos-cell-qty text-center" style="text-align: center; vertical-align: middle;">
          <div class="pos-row-qty-stepper" style="display: inline-flex; align-items: center; justify-content: center; margin: 0 auto; border: 1.5px solid #cbd5e1; border-radius: 6px; background: #ffffff; overflow: hidden;">
            <button type="button" class="pos-qty-btn-step" onclick="window.SalesModule.adjustCartItemQty(${idx}, -1)" title="Decrease quantity" style="width: 26px; height: 28px; border: none; background: #f8fafc; color: #475569; font-weight: 700; font-size: 14px; cursor: pointer; transition: all 0.15s ease;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='#f8fafc'">−</button>
            <input type="number" class="pos-qty-input-step font-num font-bold text-center" 
              style="width: 44px; height: 28px; border: none; border-left: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0; background: transparent; text-align: center; font-size: 13px; color: #0f172a;" 
              value="${item.totalQty}" min="1" 
              onchange="window.SalesModule.changeItemQty(${idx}, this.value)" 
              onfocus="this.select()" 
              title="Quantity">
            <button type="button" class="pos-qty-btn-step" onclick="window.SalesModule.adjustCartItemQty(${idx}, 1)" title="Increase quantity" style="width: 26px; height: 28px; border: none; background: #f8fafc; color: #475569; font-weight: 700; font-size: 14px; cursor: pointer; transition: all 0.15s ease;" onmouseover="this.style.background='#e2e8f0'" onmouseout="this.style.background='#f8fafc'">+</button>
          </div>
        </td>
        <td class="pos-cell-disc text-center" style="text-align: center; vertical-align: middle;">
          <div class="disc-dual-wrap" style="display: inline-flex; align-items: center; justify-content: center; gap: 4px; margin: 0 auto;">
            <button type="button" class="btn-xs font-bold" onclick="window.SalesModule.toggleItemDiscType(${idx})" 
              style="padding: 3px 6px; font-size: 10.5px; border-radius: 5px; border: 1px solid #c4b5fd; background: ${isFlatDisc ? '#f3e8ff' : '#e0e7ff'}; color: #6d28d9; cursor: pointer;" 
              title="Click to toggle between Percent (%) and Flat Rupee (Rs) discount">
              ${isFlatDisc ? 'Rs' : '%'}
            </button>
            <div class="disc-sub-wrap" style="position: relative; display: inline-flex; align-items: center;">
              <input type="number" class="pos-inline-inp disc-val-input font-num text-center font-bold" 
                style="width: 58px; height: 30px; padding: 2px 14px 2px 4px; border: 1.5px solid #cbd5e1; border-radius: 6px; text-align: center; font-size: 12.5px; font-weight: 700; color: #0f172a;" 
                value="${discValDisplay}" 
                min="0" ${isFlatDisc ? ('max="' + listP + '"') : 'max="100"'} step="0.5" 
                onchange="window.SalesModule.changeItemDisc(${idx}, this.value, '${item.discountType || 'percent'}')" 
                onfocus="this.select()" 
                title="Discount ${isFlatDisc ? 'Amount in Rs' : 'Percentage (%)'}">
              <span style="position: absolute; right: 4px; font-size: 9.5px; font-weight: 700; color: #64748b; pointer-events: none;">${isFlatDisc ? 'Rs' : '%'}</span>
            </div>
          </div>
        </td>
        <td class="pos-cell-total font-num" style="text-align: right; padding-right: 14px; vertical-align: middle;">
          <div class="font-bold text-success" style="font-size: 13.5px; line-height: 1.2; white-space: nowrap;">
            Rs ${Number(item.netAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          ${rowProfitPill}
        </td>
        <td class="pos-cell-del text-center" style="text-align: center; vertical-align: middle;">
          <button type="button" class="btn-icon-danger pos-item-del-btn" onclick="window.SalesModule.removeItem(${idx})" title="Remove item from bill" style="width: 28px; height: 28px; border-radius: 6px; border: 1px solid #fecaca; background: #fef2f2; color: #dc2626; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; margin: 0 auto; transition: all 0.15s ease;" onmouseover="this.style.background='#fee2e2'; this.style.borderColor='#f87171'" onmouseout="this.style.background='#fef2f2'; this.style.borderColor='#fecaca'">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              <line x1="10" y1="11" x2="10" y2="17"></line>
              <line x1="14" y1="11" x2="14" y2="17"></line>
            </svg>
          </button>
        </td>
      `;
      el.itemsTableBody.appendChild(tr);
    });

    const headerPag = document.getElementById('posHeaderPaginationBar');
    if (headerPag) {
      if (totalPages > 1) {
        headerPag.style.display = 'flex';
        const hInfo = document.getElementById('posHeaderPaginationInfo');
        const hPrev = document.getElementById('btnPosHeaderPrev');
        const hNext = document.getElementById('btnPosHeaderNext');
        if (hInfo) hInfo.textContent = `Page ${currentPage} of ${totalPages} (${saleState.items.length} items)`;
        if (hPrev) hPrev.disabled = currentPage <= 1;
        if (hNext) hNext.disabled = currentPage >= totalPages;
      } else {
        headerPag.style.display = 'none';
      }
    }

    if (paginationBar) {
      if (saleState.items.length > 0) {
        paginationBar.style.display = 'flex';
        const pagInfo = document.getElementById('posSlipPaginationInfo');
        const pagNumbers = document.getElementById('posSlipPaginationNumbers');
        const btnPrev = document.getElementById('btnPosSlipPrev');
        const btnNext = document.getElementById('btnPosSlipNext');
        if (pagInfo) pagInfo.textContent = totalPages > 1 ? `Showing ${startIdx + 1} to ${endIdx} of ${saleState.items.length} entries (Page ${currentPage} of ${totalPages})` : `Showing ${startIdx + 1} to ${endIdx} of ${saleState.items.length} entries`;
        if (btnPrev) btnPrev.disabled = currentPage <= 1;
        if (btnNext) btnNext.disabled = currentPage >= totalPages;
        if (pagNumbers && window.renderPaginationNumbers) {
          window.renderPaginationNumbers(pagNumbers, currentPage, totalPages, (newPage) => {
            saleState.slipCurrentPage = newPage;
            renderItemsTable();
          });
        }
      } else {
        paginationBar.style.display = 'none';
      }
    }
  }

  async function clearBillCart() {
    if (saleState.items.length === 0) return;
    if (await (window.appConfirm ? window.appConfirm('Are you sure you want to clear all items from the current bill?', 'Clear Bill') : Promise.resolve(true))) {
      saleState.items = [];
      renderItemsTable();
      updateVoucherTotals();
      if (window.showToast) window.showToast('Bill cleared', 'info');
    }
  }

  function updateVoucherTotals() {
    let catalogGross = 0;
    let netTotal = 0;
    let totalPieces = 0;
    let totalCost = 0;
    let totalPurDiscAmt = 0;

    saleState.items.forEach(it => {
      const q = Number(it.totalQty || 0);
      totalPieces += q;
      const isWp = it.rateType === 'wholesale';
      const rp = Number(it.retailPrice || 0);
      const wp = Number(it.wholesalePrice || 0);
      const lp = Number(it.listPrice || (isWp ? (wp || rp) : (rp || wp)) || it.salePrice || 0);
      const cp = Number(
        (it.effectiveCost !== undefined && it.effectiveCost !== null && Number(it.effectiveCost) > 0)
          ? it.effectiveCost
          : ((it.costAtSale !== undefined && it.costAtSale !== null && Number(it.costAtSale) > 0)
              ? it.costAtSale
              : (it.purchasePrice || 0))
      );
      const sp = Number(it.salePrice || 0);
      const lineNet = (it.netAmount !== undefined && it.netAmount !== null) ? Number(it.netAmount) : (sp * q);

      catalogGross += (lp * q);
      netTotal += lineNet;
      totalCost += (cp * q);
      totalPurDiscAmt += (Math.max(0, lp - cp) * q);
    });

    const totalDiscAmt = Math.max(0, catalogGross - netTotal);
    const estProfit = netTotal - totalCost;

    // Margin % calculation (handles both cable trader list discount model and cost markup)
    let marginPercent = 0;
    if (netTotal > 0) {
      marginPercent = Number(((estProfit / netTotal) * 100).toFixed(1));
    } else if (totalCost > 0) {
      marginPercent = Number(((estProfit / totalCost) * 100).toFixed(1));
    }

    // List Method stats (Purchase Discount minus Sale Discount)
    const avgPurDiscPct = catalogGross > 0 ? ((totalPurDiscAmt / catalogGross) * 100) : 0;
    const avgSaleDiscPct = catalogGross > 0 ? ((totalDiscAmt / catalogGross) * 100) : 0;
    const overallSpread = avgPurDiscPct - avgSaleDiscPct;

    const pMode = el.paymentType?.value || 'Cash';
    const isCashOrBank = (pMode === 'Cash' || pMode === 'Bank');
    const isCredit = (pMode === 'Credit');

    // Auto-fill / reset Cash Received based on payment mode if not manually modified by cashier
    if (el.paidAmount && el.paidAmount.dataset.userEdited !== 'true') {
      if (isCredit) {
        el.paidAmount.value = 0;
      } else if (isCashOrBank) {
        el.paidAmount.value = netTotal > 0 ? netTotal : 0;
      }
    }

    const paid = Number(el.paidAmount?.value) || 0;
    const balanceDue = Math.max(0, netTotal - paid);
    const returnChange = Math.max(0, paid - netTotal);

    const prevBal = Number(el.customerPrevBalance?.dataset?.rawBalance || 0);
    const newCustomerBalance = prevBal + (netTotal - paid);

    if (el.totalItemsCount) el.totalItemsCount.textContent = saleState.items.length;
    if (el.totalPiecesCount) el.totalPiecesCount.textContent = totalPieces;
    const cartCountBadge = document.getElementById('posCartCountBadge');
    if (cartCountBadge) cartCountBadge.textContent = saleState.items.length;

    // Profit Preview and Margin Display
    const isShowConfidentialTotals = window.appSettings ? (window.appSettings.showCostAndProfitOnBilling !== 'false' && window.appSettings.showCostAndProfitOnBilling !== false) : true;
    const profitDisplayPill = document.getElementById('saleProfitDisplayPill');
    if (profitDisplayPill) {
      profitDisplayPill.style.display = isShowConfidentialTotals ? 'flex' : 'none';
    }

    if (el.totalProfitPreview) {
      el.totalProfitPreview.textContent = window.formatPKR ? window.formatPKR(estProfit) : `Rs ${estProfit.toFixed(2)}`;
      el.totalProfitPreview.style.color = estProfit >= 0 ? '#15803d' : '#dc2626';
    }
    const isListMethod = (saleState.profitMethod === 'list');
    const profitPillLabel = document.getElementById('saleProfitPillLabel') || el.saleProfitPillLabel;
    if (profitPillLabel) {
      profitPillLabel.textContent = isListMethod ? 'Est. Profit (List Spread):' : 'Est. Profit (Direct):';
    }

    const marginBadge = document.getElementById('saleTotalProfitMarginBadge') || el.totalProfitMarginBadge;
    if (marginBadge) {
      if (isListMethod) {
        marginBadge.textContent = `${overallSpread >= 0 ? '+' : ''}${overallSpread.toFixed(1)}% Spread`;
        marginBadge.style.background = overallSpread >= 0 ? '#dcfce7' : '#fee2e2';
        marginBadge.style.color = overallSpread >= 0 ? '#166534' : '#991b1b';
        marginBadge.title = `List Method: Purchase Discount (${avgPurDiscPct.toFixed(1)}%) - Sale Discount (${avgSaleDiscPct.toFixed(1)}%) = Spread ${overallSpread.toFixed(1)}%\nPur Discount: Rs ${totalPurDiscAmt.toFixed(2)} - Sale Discount: Rs ${totalDiscAmt.toFixed(2)} = Profit Rs ${estProfit.toFixed(2)}`;
      } else {
        marginBadge.textContent = `${marginPercent >= 0 ? '+' : ''}${marginPercent.toFixed(1)}% Margin`;
        marginBadge.style.background = marginPercent >= 0 ? '#dcfce7' : '#fee2e2';
        marginBadge.style.color = marginPercent >= 0 ? '#166534' : '#991b1b';
        marginBadge.title = `Direct Margin: ${marginPercent.toFixed(1)}% | Net Total: Rs ${netTotal.toFixed(2)} - Total Cost: Rs ${totalCost.toFixed(2)} = Profit Rs ${estProfit.toFixed(2)}`;
      }
    }

    if (el.grossTotal) el.grossTotal.textContent = window.formatPKR ? window.formatPKR(catalogGross) : `Rs ${catalogGross.toFixed(2)}`;
    if (el.netTotal) el.netTotal.textContent = window.formatPKR ? window.formatPKR(netTotal) : `Rs ${netTotal.toFixed(2)}`;
    
    const slipGross = document.getElementById('posSlipGrossDisplay');
    const slipDiscount = document.getElementById('posSlipDiscountDisplay');
    const estNetEl = document.getElementById('posCartEstimatedNet');
    if (slipGross) slipGross.textContent = `Rs ${catalogGross.toLocaleString()}`;
    if (slipDiscount) slipDiscount.textContent = `- Rs ${totalDiscAmt.toLocaleString()}`;
    if (estNetEl) estNetEl.textContent = `Rs ${netTotal.toLocaleString()}`;
    if (estNetEl) estNetEl.textContent = `Rs ${netTotal.toLocaleString()}`;

    if (el.balanceDue) el.balanceDue.textContent = window.formatPKR ? window.formatPKR(balanceDue) : `Rs ${balanceDue.toFixed(2)}`;
    if (el.returnChange) el.returnChange.textContent = window.formatPKR ? window.formatPKR(returnChange) : `Rs ${returnChange.toFixed(2)}`;
    const changeRow = document.getElementById('posChangeRow');
    const balanceRow = document.getElementById('posBalanceRow');
    if (changeRow && balanceRow) {
      if (paid > netTotal) {
        changeRow.style.display = 'flex';
        balanceRow.style.display = 'none';
      } else if (paid < netTotal) {
        changeRow.style.display = 'none';
        balanceRow.style.display = 'flex';
        if (el.balanceDue) el.balanceDue.style.color = '#dc2626';
      } else {
        changeRow.style.display = 'none';
        balanceRow.style.display = 'flex';
        if (el.balanceDue) {
          el.balanceDue.textContent = 'Rs 0.00';
          el.balanceDue.style.color = '#16a34a';
        }
      }
    }
    updateSlipMeta();

    const newLedgerRow = document.getElementById('posNewLedgerRow');
    if (newLedgerRow) {
      if (saleState.selectedCustomer || prevBal !== 0 || isCredit || balanceDue > 0) {
        newLedgerRow.style.display = 'flex';
      } else {
        newLedgerRow.style.display = 'none';
      }
    }

    if (el.finalCustomerBalance) {
      el.finalCustomerBalance.textContent = window.formatPKR ? window.formatPKR(newCustomerBalance) : `Rs ${newCustomerBalance.toFixed(2)}`;
      if (newCustomerBalance > 0) {
        el.finalCustomerBalance.style.color = '#dc2626';
      } else if (newCustomerBalance < 0) {
        el.finalCustomerBalance.style.color = '#16a34a';
      } else {
        el.finalCustomerBalance.style.color = '#475569';
      }
    }
  }

  // ========================================================
  // SAVE SALE VOUCHER & BILL STATUS SELECTION
  // ========================================================
  function saveSaleVoucher() {
    if (saleState.isSaving) return;

    if (!saleState.items || saleState.items.length === 0) {
      const emptyMsg = 'Please add at least one product to the bill before confirming sale.';
      if (window.showToast) window.showToast(emptyMsg, 'warning');
      if (window.appAlert) window.appAlert(emptyMsg, 'Empty Bill');
      return;
    }

    openBillStatusModal();
  }

  function openBillStatusModal() {
    if (!el.modalBillStatusChoice) {
      const status = el.saleBillStatus?.value || 'Paid';
      return executeSaveSale(status);
    }

    const currentStatus = el.saleBillStatus?.value || saleState.billStatus || 'Paid';
    if (el.btnChoosePaidBill) {
      el.btnChoosePaidBill.classList.toggle('active-choice', currentStatus === 'Paid');
    }
    if (el.btnChooseEstimatedBill) {
      el.btnChooseEstimatedBill.classList.toggle('active-choice', currentStatus === 'Estimated');
    }

    el.modalBillStatusChoice.classList.remove('hidden');
    window.removeEventListener('keydown', handleBillStatusKeydown, true);
    window.addEventListener('keydown', handleBillStatusKeydown, true);
  }

  function closeBillStatusModal() {
    if (el.modalBillStatusChoice) {
      el.modalBillStatusChoice.classList.add('hidden');
    }
    window.removeEventListener('keydown', handleBillStatusKeydown, true);
  }

  function handleBillStatusKeydown(e) {
    if (!el.modalBillStatusChoice || el.modalBillStatusChoice.classList.contains('hidden')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeBillStatusModal();
    } else if (e.key === '1' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      closeBillStatusModal();
      executeSaveSale('Paid');
    } else if (e.key === '2' || e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      e.stopPropagation();
      closeBillStatusModal();
      executeSaveSale('Estimated');
    }
  }

  function updateBillStatusSelectStyle(status) {
    if (!el.saleBillStatus) return;
    if (status === 'Estimated') {
      el.saleBillStatus.style.background = '#fffbeb';
      el.saleBillStatus.style.color = '#b45309';
      el.saleBillStatus.style.borderColor = '#fcd34d';
    } else {
      el.saleBillStatus.style.background = '#f0fdf4';
      el.saleBillStatus.style.color = '#166534';
      el.saleBillStatus.style.borderColor = '#86efac';
    }
  }

  async function executeSaveSale(chosenStatus = 'Paid') {
    closeBillStatusModal();
    if (saleState.isSaving) return;
    const saveBtn = document.getElementById('btnSaleSave') || el.btnSave;

    if (!saleState.items || saleState.items.length === 0) {
      const emptyMsg = 'Please add at least one product to the bill before confirming sale.';
      if (window.showToast) window.showToast(emptyMsg, 'warning');
      if (window.appAlert) window.appAlert(emptyMsg, 'Empty Bill');
      return;
    }

    const isEstimated = (chosenStatus === 'Estimated');
    if (el.saleBillStatus) {
      el.saleBillStatus.value = chosenStatus;
      updateBillStatusSelectStyle(chosenStatus);
    }
    saleState.billStatus = chosenStatus;

    saleState.isSaving = true;
    const itemsSnapshot = (saleState.items || []).map(it => ({ ...it }));

    try {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerHTML = `
          <span style="display:inline-block; width:13px; height:13px; border:2px solid #fff; border-top-color:transparent; border-radius:50%; animation:spin 0.6s linear infinite; margin-right:6px; vertical-align:middle;"></span>
          <span>${isEstimated ? 'Saving Estimated Bill...' : 'Saving Sale...'}</span>
        `;
      }



      let catalogGross = 0;
      let netTotal = 0;
      let totalDiscAmt = 0;

      itemsSnapshot.forEach(it => {
        const isWp = it.rateType === 'wholesale';
        const lp = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
        const q = Number(it.totalQty || 1);
        catalogGross += (lp * q);
        netTotal += Number(it.netAmount || 0);
        totalDiscAmt += Number(it.discountAmount || 0);
      });

      const specialDiscInput = document.getElementById('saleSpecialDiscount') || el.specialDiscount;
      const finalDiscount = totalDiscAmt > 0 ? totalDiscAmt : (Number(specialDiscInput?.value) || 0);
      const finalGross = catalogGross > 0 ? catalogGross : (netTotal + finalDiscount);
      const finalNet = netTotal > 0 ? netTotal : Math.max(0, finalGross - finalDiscount);
      const paymentTypeSelect = document.getElementById('salePaymentType') || el.paymentType;
      const paymentTypeVal = paymentTypeSelect?.value || 'Cash';
      const isCreditSale = (paymentTypeVal === 'Credit');

      const customerNameInput = document.getElementById('saleCustomerName') || el.customerName;
      const customerPhoneInput = document.getElementById('saleCustomerPhone') || el.customerPhone;
      const customerAreaInput = document.getElementById('saleCustomerArea') || el.customerArea;

      const selectedPtObj = saleState.selectedPartyType || sharedPartyTypes.find(t => String(t.id) === String(el.partyTypeSelect?.value)) || {};
      const ptTitle = selectedPtObj.name || 'General Party';

      const enteredCustomerName = customerNameInput?.value?.trim();
      let matchedParty = saleState.selectedCustomer;
      if (!matchedParty && el.customerSelect && el.customerSelect.value) {
        matchedParty = (sharedAllParties || []).find(p => String(p.id) === String(el.customerSelect.value));
      }
      if (!matchedParty && enteredCustomerName && enteredCustomerName !== 'Walk-in Cash Customer' && enteredCustomerName !== 'Walk-in Customer' && !enteredCustomerName.toLowerCase().includes('walk-in')) {
        const cleanName = enteredCustomerName.toLowerCase();
        matchedParty = (sharedAllParties || []).find(p => {
          const pName = (p.name || p.partyTitle || '').trim().toLowerCase();
          return pName === cleanName || pName.includes(cleanName) || cleanName.includes(pName);
        });
      }
      const isSpecificCustomer = Boolean(matchedParty);
      const chosenPartyId = isSpecificCustomer ? matchedParty.id : 'walk-in';
      const chosenPartyTitle = enteredCustomerName || (isSpecificCustomer
        ? (matchedParty.name || matchedParty.partyTitle)
        : `Walk-in (${ptTitle})`);
      const chosenCustomerPhone = customerPhoneInput?.value?.trim() || (isSpecificCustomer ? (saleState.selectedCustomer?.phone || '') : '') || '';
      const chosenCustomerArea = customerAreaInput?.value?.trim() || (isSpecificCustomer ? (saleState.selectedCustomer?.areaName || saleState.selectedCustomer?.city || '') : '') || '';

      const paidInput = document.getElementById('salePaidAmount') || el.paidAmount;
      let paid = Number(paidInput?.value) || 0;
      // If Credit sale or Estimate, default paid is 0
      if ((isCreditSale || isEstimated) && paidInput?.dataset?.userEdited !== 'true') {
        paid = 0;
      }
      if (isEstimated) {
        paid = 0;
      }
      const balanceDue = isEstimated ? 0 : (isSpecificCustomer ? (finalNet - paid) : Math.max(0, finalNet - paid));

      const prevBalEl = document.getElementById('saleCustomerPrevBalance') || el.customerPrevBalance;
      const prevBal = Number(prevBalEl?.dataset?.rawBalance || 0);

      const voucherNoInput = document.getElementById('saleVoucherNo') || el.voucherNo;
      const voucherNoVal = voucherNoInput?.value?.trim() || saleState.voucherNo || ('SV-' + String(Date.now()).slice(-4));

      const entryDateInput = document.getElementById('saleEntryDate') || el.entryDate;
      const entryDateVal = entryDateInput?.value || new Date().toISOString().split('T')[0];

      const saleRecord = {
        id: saleState.saleId || undefined,
        voucherNo: voucherNoVal,
        manualNo: el.manualNo?.value?.trim() || '',
        entryDate: entryDateVal,
        partyId: String(chosenPartyId),
        partyTitle: chosenPartyTitle,
        partyTypeId: selectedPtObj.id || el.partyTypeSelect?.value || 'general',
        partyTypeName: ptTitle,
        customerPhone: chosenCustomerPhone,
        areaName: chosenCustomerArea,
        description: el.remarksInput?.value?.trim() || el.description?.value?.trim() || '',
        storeTitle: el.storeTitle?.value || 'Main Store',
        paymentType: paymentTypeVal,
        previousBalance: prevBal,
        grossAmount: finalGross,
        discount: finalDiscount,
        netAmount: finalNet,
        paidAmount: paid,
        balanceDue: balanceDue,
        billStatus: chosenStatus,
        profitMethod: saleState.profitMethod || 'direct'
      };

      // Check for duplicate sales entry
      const checkDupFn = window.salesAPI?.checkDuplicate || window.api?.checkDuplicate || window.electronAPI?.checkDuplicate;
      if (checkDupFn) {
        try {
          const dupRes = await checkDupFn({
            module: 'sales',
            id: saleRecord.id,
            partyId: saleRecord.partyId,
            partyTitle: saleRecord.partyTitle,
            entryDate: saleRecord.entryDate,
            netAmount: saleRecord.netAmount,
            items: itemsSnapshot
          });
          if (dupRes && dupRes.duplicate) {
            const firstMatch = (dupRes.matches && dupRes.matches[0]) || {};
            const matchInfo = firstMatch.voucherNo ? ` (${firstMatch.voucherNo} dated ${firstMatch.entryDate})` : '';
            const confirmMsg = `A similar entry already exists${matchInfo}. Are you sure you want to proceed with this entry?`;

            const proceed = await new Promise(resolve => {
              if (window.openConfirmModal) {
                window.openConfirmModal({
                  title: 'Duplicate Entry Warning',
                  message: confirmMsg,
                  confirmText: 'Proceed',
                  cancelText: 'Cancel',
                  confirmClass: 'btn-primary',
                  onConfirm: () => resolve(true),
                  onCancel: () => resolve(false)
                });
              } else if (window.appConfirm) {
                window.appConfirm(confirmMsg, 'Duplicate Entry Warning').then(resolve);
              } else {
                resolve(true);
              }
            });

            if (!proceed) {
              saleState.isSaving = false;
              if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = `
                  <span style="font-size: 15px;">✓</span>
                  <span>Confirm Sale</span>
                `;
              }
              return;
            }
          }
        } catch (dupErr) {
          console.warn('Sales duplicate check skipped on error:', dupErr);
        }
      }

      let res;
      if (window.salesAPI?.saveSale) {
        res = await window.salesAPI.saveSale(saleRecord, itemsSnapshot);
      } else if (window.api?.saveSale) {
        res = await window.api.saveSale(saleRecord, itemsSnapshot);
      } else if (window.electronAPI?.saveSale) {
        res = await window.electronAPI.saveSale(saleRecord, itemsSnapshot);
      } else {
        throw new Error('Sales saving service is not available.');
      }

      if (res && res.error) {
        throw new Error(res.error);
      }

      if (window.showToast) {
        if (isEstimated) {
          window.showToast(`Estimated Bill ${saleRecord.voucherNo} saved! (No inventory deducted)`, 'info');
        } else {
          window.showToast(`Sale Voucher ${saleRecord.voucherNo} confirmed and saved!`, 'success');
        }
      }

      closeAddSaleModal();

      // Reload global store to reflect updated stock quantities & refresh customer balances
      if (window.reloadFromDatabase) {
        await window.reloadFromDatabase();
      }
      await loadAllParties();
      renderPosProductCatalog();

      if (window.ReportsModule && window.ReportsModule.reloadMasterData) {
        window.ReportsModule.reloadMasterData().catch(() => {});
      }

      await loadAndRenderSalesTable();

      // Open print bill confirmation dialog or auto print if checked
      const chkPrint = document.getElementById('chkSalePrintReceipt') || el.chkSalePrintReceipt;
      const shouldPrint = chkPrint ? chkPrint.checked : true;
      if (shouldPrint) {
        await openReceiptModal({
          ...saleRecord,
          id: res?.id || saleRecord.id,
          voucherNo: res?.voucherNo || saleRecord.voucherNo,
          items: itemsSnapshot,
          billStatus: chosenStatus
        });
      }

      await resetVoucher();
    } catch (err) {
      console.error('Failed to save sale voucher:', err);
      if (window.showToast) window.showToast(`Save failed: ${err.message}`, 'error');
      if (window.appAlert) window.appAlert(`Could not confirm sale: ${err.message}`, 'Save Error');
    } finally {
      saleState.isSaving = false;
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = `
          <span style="font-size: 15px;">✓</span>
          <span>Confirm Sale</span>
        `;
      }
    }
  }

  async function resetVoucher() {
    saleState.saleId = null;
    saleState.items = [];
    saleState.selectedProduct = null;
    saleState.selectedPartyType = null;
    saleState.selectedCustomer = null;
    saleState.slipCurrentPage = 1;
    saleState.billStatus = 'Paid';
    if (el.saleBillStatus) {
      el.saleBillStatus.value = 'Paid';
      updateBillStatusSelectStyle('Paid');
    }

    if (el.entryDate) el.entryDate.value = new Date().toISOString().split('T')[0];
    if (el.manualNo) el.manualNo.value = '';
    if (el.partyTypeSelect) el.partyTypeSelect.value = '';
    if (el.customerSelect) el.customerSelect.value = '';
    if (el.customerName) el.customerName.value = 'Walk-in Cash Customer';
    if (el.paymentType) el.paymentType.value = 'Cash';
    if (el.partySelectLabel) el.partySelectLabel.textContent = 'Registered Staff';
    if (el.customerNameLabel) el.customerNameLabel.textContent = 'Customer Name';
    populateCustomerDropdown(null);
    if (el.customerPhone) el.customerPhone.value = '';
    if (el.customerArea) el.customerArea.value = '';
    if (el.customerPrevBalance) {
      if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = 'Rs 0.00';
      el.customerPrevBalance.textContent = 'Rs 0.00';
      el.customerPrevBalance.dataset.rawBalance = 0;
      el.customerPrevBalance.className = 'font-num font-bold text-accent';
    }
    if (el.description) el.description.value = '';
    if (el.remarksInput) el.remarksInput.value = '';
    if (el.specialDiscount) el.specialDiscount.value = 0;
    if (el.specialDiscountPercent) el.specialDiscountPercent.value = 0;
    if (el.paidAmount) {
      el.paidAmount.value = 0;
      delete el.paidAmount.dataset.userEdited;
    }

    clearEntryFields();
    if (typeof showPosRightView === 'function') showPosRightView('cart');
    renderItemsTable();
    updateVoucherTotals();
    await loadNextVoucherNo();
    updateSlipMeta();
    switchSaleSubTab('voucher');
  }

  // ========================================================
  // SALE BILL PRINT STUDIO & MULTI-TEMPLATE ENGINE
  // ========================================================
  const salePrintStudioState = {
    s: null,
    items: [],
    cfg: null,
    template: 'thermal',
    paperWidth: '80mm',
    includePrevBill: false,
    prevBillAmount: 0
  };

  function setSalePrintTemplate(tpl) {
    if (!tpl) return;
    salePrintStudioState.template = tpl;
    try {
      localStorage.setItem('sale_bill_template', tpl);
    } catch (_) {}

    if (el.tplButtons) {
      el.tplButtons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tpl === tpl);
      });
    }

    if (el.thermalWidthBox) {
      el.thermalWidthBox.style.display = (tpl === 'thermal') ? 'inline-flex' : 'none';
    }

    renderSalePrintStudioPreview();
  }

  let isPrintingLocked = false;

  function printIsolatedHtml(htmlContent, options = {}) {
    if (typeof window.printIsolatedHtml === 'function') {
      return window.printIsolatedHtml(htmlContent, options);
    }
  }

  function doPrintSaleBill() {
    if (isPrintingLocked) return;
    isPrintingLocked = true;
    setTimeout(() => { isPrintingLocked = false; }, 1800);

    // Clean up any legacy injected style tags
    const legacyStyle = document.getElementById('saleDynamicPrintStyle');
    if (legacyStyle) legacyStyle.remove();

    const tpl = salePrintStudioState.template;
    const width = salePrintStudioState.paperWidth || '80mm';

    let contentHtml = el.receiptArea ? el.receiptArea.innerHTML : '';
    if (!contentHtml || !contentHtml.trim()) {
      const data = getSalePrintStudioValues();
      if (tpl === 'a4') contentHtml = renderA4SaleBill(data);
      else contentHtml = renderThermalSaleBill(data);
    }

    document.body.classList.add('printing-sale-bill');

    printIsolatedHtml(contentHtml, { template: tpl, paperWidth: width, title: 'Sale Invoice' });

    const cleanup = () => {
      document.body.classList.remove('printing-sale-bill');
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 2500);
  }

  function getSalePrintStudioValues() {
    const s = salePrintStudioState.s || {};
    const items = salePrintStudioState.items || [];
    const cfg = salePrintStudioState.cfg || {};

    let formattedDate = '';
    try {
      const d = s.entryDate ? new Date(s.entryDate) : new Date();
      if (!isNaN(d.getTime())) {
        formattedDate = d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
      } else {
        formattedDate = s.entryDate || new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
      }
    } catch (_) {
      formattedDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    }
    const formattedTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    const voucherNo = s.voucherNo || ('ST-SV-' + Math.floor(1000 + Math.random() * 9000));
    const customerTitle = s.partyTitle || 'Walk-in Cash Customer';
    const saleMode = (s.paymentType && s.paymentType.toLowerCase().includes('credit')) ? 'Credit' : 'Cash';
    const isEstimatedBill = (s.billStatus === 'Estimated');

    const calculatedGross = items.reduce((sum, it) => {
      const qty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const isWp = it.rateType === 'wholesale';
      const lp = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
      return sum + (lp * qty);
    }, 0);

    const calculatedNet = items.reduce((sum, it) => {
      const qty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const rate = Number(it.salePrice ?? it.rate ?? it.unitPrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      return sum + Number(it.netAmount ?? (qty * rate) ?? 0);
    }, 0);

    const grossVal = Number(s.grossAmount || calculatedGross || 0);
    const discVal = Number(s.discount !== undefined ? s.discount : (calculatedGross - calculatedNet));
    const netVal = Number(s.netAmount || calculatedNet || (grossVal - discVal) || 0);
    const prevBillVal = (salePrintStudioState.includePrevBill && !isEstimatedBill) ? Number(salePrintStudioState.prevBillAmount || 0) : 0;
    const grandPayableVal = netVal + prevBillVal;
    const paidVal = isEstimatedBill ? 0 : Number(s.paidAmount ?? 0);
    const balanceVal = isEstimatedBill ? 0 : Math.max(0, grandPayableVal - paidVal);

    return {
      s,
      items,
      cfg,
      formattedDate,
      formattedTime,
      voucherNo,
      customerTitle,
      customerPhone: s.customerPhone || '',
      areaName: s.areaName || '',
      saleMode,
      isEstimatedBill,
      grossVal,
      discVal,
      netVal,
      prevBillVal,
      grandPayableVal,
      paidVal,
      balanceVal,
      includePrevBill: salePrintStudioState.includePrevBill,
      includeNote: salePrintStudioState.includeNote,
      paperWidth: salePrintStudioState.paperWidth || '80mm'
    };
  }

  function cleanInvoiceEmoji(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1F018}-\u{1F270}\u{2388}\u{200D}]/gu, '')
      .replace(/[📍📞📄⚠️📋💳🛒✓✔✕✖•★☆●■]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function renderCorporateSaleBill(data) {
    const {
      cfg, formattedDate, formattedTime, voucherNo, customerTitle, customerPhone,
      areaName, saleMode, isEstimatedBill, items, grossVal, discVal, netVal,
      prevBillVal, grandPayableVal, paidVal, balanceVal, includePrevBill, s
    } = data;

    const currentSaleObj = s || {};
    const companyTitle = cleanInvoiceEmoji(cfg.title || 'Shahzaib Traders');
    const subtitle = cleanInvoiceEmoji(cfg.subtitle || 'Dealers in Electrical Goods & Accessories');
    const address = cleanInvoiceEmoji(cfg.address || 'Main Bazar, Electrical Market, Lahore');
    const phone = cleanInvoiceEmoji(cfg.phone || '0300-1234567');
    const taxNumber = cleanInvoiceEmoji(cfg.taxNumber || cfg.ntn || '');
    const email = cleanInvoiceEmoji(cfg.contactEmail || cfg.email || 'info@shahzaibtraders.com');
    const checksNote = cleanInvoiceEmoji(cfg.checksPayableNote || ('Make all checks payable to ' + companyTitle));
    const enquiriesNote = cleanInvoiceEmoji(cfg.enquiriesNote || ('Should you have any enquiries concerning this invoice, please contact ' + phone));
    const cleanCustomer = cleanInvoiceEmoji(customerTitle || currentSaleObj.partyTitle || 'Walk-in Cash Customer');
    const cleanCustPhone = cleanInvoiceEmoji(customerPhone || currentSaleObj.customerPhone || '');
    const cleanCustArea = cleanInvoiceEmoji(areaName || currentSaleObj.areaName || '');
    const cleanVoucher = cleanInvoiceEmoji(voucherNo || currentSaleObj.voucherNo || 'ST-SV-0042');
    const bigTitleText = isEstimatedBill ? 'Estimate' : (cleanInvoiceEmoji(cfg.invoiceHeading) || 'Invoice');
    const terms = cleanInvoiceEmoji(cfg.invoiceTerms || cfg.footer || '1. Please inspect all goods upon receipt.\n2. In case of claim or return, original bill must be presented within 7 days.\n3. Burnt, broken, or short-circuited electrical goods carry no warranty.');
    const prevLabel = cleanInvoiceEmoji(cfg.previousBillLabel || 'Previous Bill / Balance');

    let itemsRows = '';
    const realCount = (items || []).length;
    (items || []).forEach((it, idx) => {
      const name = cleanInvoiceEmoji(it.productTitle || it.title || it.name || it.productCode || 'Item');
      const code = cleanInvoiceEmoji(it.productCode || it.code || String(112233 + idx));
      const totalQty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const rate = Number(it.salePrice ?? it.rate ?? it.unitPrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      const lineTotal = Number(it.netAmount ?? it.totalAmount ?? (totalQty * rate) ?? 0);
      const rowClass = (idx % 2 === 0) ? 'item-row-odd' : 'item-row-even';

      itemsRows += `
        <tr class="${rowClass}">
          <td class="col-item-no">${window.escapeHtml(code)}</td>
          <td class="col-item-desc">${window.escapeHtml(name)}</td>
          <td class="col-item-qty">${totalQty}</td>
          <td class="col-item-price">${rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td class="col-item-total">${lineTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      `;
    });

    // Fill down table rows exactly like the template image (12 rows total, centered '-' in Line Total)
    const targetRows = 12;
    const fillerNeeded = Math.max(0, targetRows - realCount);
    for (let f = 0; f < fillerNeeded; f++) {
      const fillerClass = ((realCount + f) % 2 === 0) ? 'item-row-odd' : 'item-row-even';
      itemsRows += `
        <tr class="filler-row ${fillerClass}">
          <td>&nbsp;</td>
          <td>&nbsp;</td>
          <td>&nbsp;</td>
          <td>&nbsp;</td>
          <td style="text-align: center; color: #64748b;">-</td>
        </tr>
      `;
    }

    const customerId = cleanInvoiceEmoji(currentSaleObj.partyCode || currentSaleObj.partyId || (currentSaleObj.partyTitle ? 'CUST-' + String(Math.abs(currentSaleObj.partyTitle.split('').reduce((a,b)=>{a=((a<<5)-a)+b.charCodeAt(0);return a&a},0))).slice(0,5) : 'CUST-0042'));
    const poNumber = cleanInvoiceEmoji(currentSaleObj.saleVoucherRef || cleanVoucher.replace(/[^0-9]/g, '') || '12345678');
    const paymentDue = isEstimatedBill ? 'Estimate Only' : (saleMode === 'Cash' ? 'Due on Receipt' : formattedDate);

    return `
      <div class="invoice-container invoice-a4">
        <!-- Top Section -->
        <div>
          <div class="a4-header-row">
            <div>
              <h1 class="a4-company-name">${window.escapeHtml(companyTitle)}</h1>
              <div class="a4-company-slogan">${window.escapeHtml(subtitle)}</div>
              <div class="a4-logo-box">
                <img src="assets/full-logo.png" alt="${window.escapeHtml(companyTitle)}" class="a4-logo-img" onerror="this.onerror=null; this.src='assets/circle-logo.png'; this.onerror=()=>{ this.style.display='none'; if (this.nextElementSibling) this.nextElementSibling.style.display='block'; };">
                <span class="a4-insert-logo-text" style="display: none;">Insert Your Logo</span>
              </div>
            </div>
            <div>
              <div class="a4-invoice-big-title">${window.escapeHtml(bigTitleText)}</div>
              <table class="a4-meta-table">
                <tr>
                  <td class="a4-meta-lbl">Date:</td>
                  <td class="a4-meta-val">${formattedDate}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Invoice #:</td>
                  <td class="a4-meta-val font-bold">${window.escapeHtml(cleanVoucher)}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Customer ID:</td>
                  <td class="a4-meta-val">${window.escapeHtml(customerId)}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Purchase Order #:</td>
                  <td class="a4-meta-val">${window.escapeHtml(poNumber)}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Payment Due by:</td>
                  <td class="a4-meta-val">${window.escapeHtml(paymentDue)}</td>
                </tr>
              </table>
            </div>
          </div>

          <!-- Bill To / Ship To Row -->
          <div class="a4-parties-row">
            <div class="a4-party-box">
              <div class="navy-bar-header">Bill To:</div>
              <div class="a4-party-content">
                <div class="a4-party-name">${window.escapeHtml(cleanCustomer)}</div>
                <div>${window.escapeHtml(currentSaleObj.companyName || cleanCustomer)}</div>
                <div>${window.escapeHtml(cleanCustArea || 'Main Market')}</div>
                <div>${window.escapeHtml(currentSaleObj.cityName || currentSaleObj.territory || 'Wah Cantt, Punjab')}</div>
                <div>${cleanCustPhone ? ('Phone: ' + window.escapeHtml(cleanCustPhone)) : ''}</div>
              </div>
            </div>
            <div class="a4-party-box">
              <div class="navy-bar-header">Ship To (If Different):</div>
              <div class="a4-party-content">
                <div class="a4-party-name">${window.escapeHtml(cleanCustomer)}</div>
                <div>${window.escapeHtml(cleanCustArea || address)}</div>
                <div>${window.escapeHtml(currentSaleObj.town || currentSaleObj.cityName || 'Counter Dispatch')}</div>
                <div>${cleanCustPhone ? ('Phone: ' + window.escapeHtml(cleanCustPhone)) : ''}</div>
                <div>${saleMode} Sale</div>
              </div>
            </div>
          </div>

          <!-- Metadata Strip -->
          <table class="a4-meta-strip-table">
            <thead>
              <tr>
                <th style="width: 17%;">Salesperson</th>
                <th style="width: 17%;">Shipping Method</th>
                <th style="width: 17%;">Shipping Terms</th>
                <th style="width: 17%;">Payment Terms</th>
                <th style="width: 16%;">Due Date</th>
                <th style="width: 16%;">Delivery Date</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${window.escapeHtml(currentSaleObj.bookedBy || currentSaleObj.salesman || 'Shahzaib')}</td>
                <td>Direct Counter</td>
                <td>Ex-Store / Godown</td>
                <td>${saleMode}</td>
                <td>${formattedDate}</td>
                <td>${formattedDate}</td>
              </tr>
            </tbody>
          </table>

          <!-- Items Table -->
          <div class="a4-table-wrapper">
            <table class="a4-items-table">
              <thead>
                <tr>
                  <th style="width: 14%;">Item #</th>
                  <th style="width: 48%;">Description</th>
                  <th style="width: 10%; text-align: center;">Qty</th>
                  <th style="width: 14%; text-align: right;">Unit Price</th>
                  <th style="width: 14%; text-align: right;">Line Total</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRows}
              </tbody>
            </table>
          </div>

          <!-- Bottom Split: Notes & Totals -->
          <div class="a4-bottom-split-row">
            <div class="a4-notes-box-wrapper">
              <div class="navy-bar-header">Special Notes and Instructions</div>
              <div class="a4-notes-box-content">
                ${(data.includeNote !== false && cleanInvoiceEmoji(currentSaleObj.description || '').trim()) ? `<div style="margin-bottom: 6px; padding: 5px 8px; border: 1.5px dotted #0f172a; border-radius: 4px; background: #f8fafc; font-weight: 700; color: #000000;">Note: ${window.escapeHtml(cleanInvoiceEmoji(currentSaleObj.description || '').trim())}</div>` : ''}
                ${window.escapeHtml(terms)}
                ${includePrevBill ? `<div style="margin-top: 6px; font-weight: 700; color: #003d6b;">* Includes Previous Bill / Balance: Rs ${prevBillVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>` : ''}
              </div>
            </div>
            <div class="a4-totals-wrapper">
              <table class="a4-totals-table">
                ${(discVal > 0) ? `
                <tr>
                  <td class="a4-tot-lbl">Subtotal</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">${grossVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                <tr>
                  <td class="a4-tot-lbl">Discount</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">-${discVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>` : ''}
                <tr>
                  <td class="a4-tot-lbl">${isEstimatedBill ? 'Estimated Total' : (includePrevBill ? 'Current Bill Total' : 'Total')}</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">${netVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                ${includePrevBill ? `
                <tr>
                  <td class="a4-tot-lbl">${window.escapeHtml(prevLabel)}</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">+${prevBillVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                <tr class="total-highlight-row">
                  <td class="a4-tot-lbl">${isEstimatedBill ? 'Estimated Total' : 'Net Payable'}</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">${grandPayableVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>` : ''}
                ${(!isEstimatedBill && paidVal > 0) ? `
                <tr>
                  <td class="a4-tot-lbl">Amount Paid</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">${paidVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>` : ''}
                ${!isEstimatedBill ? `
                <tr class="balance-highlight-row">
                  <td class="a4-tot-lbl">Balance Due</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val" style="${balanceVal === 0 ? 'color: #15803d; font-weight: 800;' : ''}">${balanceVal === 0 ? '0.00 (PAID)' : balanceVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>` : ''}
              </table>
            </div>
          </div>
        </div>

        <!-- Pinned Bottom Footer -->
        <footer class="a4-footer">
          <div class="a4-checks-payable">${window.escapeHtml(checksNote)}</div>
          <div class="a4-thank-you">Thank you for your business!</div>
          <div class="a4-enquiries">${window.escapeHtml(enquiriesNote)}</div>
          <div class="a4-footer-divider"></div>
          <div class="a4-footer-address">${window.escapeHtml(address)}</div>
          <div class="a4-footer-contacts">Tel: ${window.escapeHtml(phone)}${taxNumber ? ' • NTN: ' + window.escapeHtml(taxNumber) : ''}${email ? ' • Email: ' + window.escapeHtml(email) : ''}</div>
        </footer>
      </div>
    `;
  }

  function renderA4SaleBill(data) {
    return renderCorporateSaleBill(data, 'a4');
  }

  function renderA5SaleBill(data) {
    return renderCorporateSaleBill(data, 'a4');
  }

  function formatThermalDate(dStr) {
    try {
      const d = dStr ? new Date(dStr) : new Date();
      if (isNaN(d.getTime())) return dStr || '';
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = d.getDate();
      const mon = months[d.getMonth()];
      const yr = d.getFullYear();
      return `${day} ${mon} ${yr}`;
    } catch (_) {
      return dStr || '';
    }
  }

  function formatThermalPrintDateTime() {
    try {
      const d = new Date();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const day = String(d.getDate()).padStart(2, '0');
      const mon = months[d.getMonth()];
      const yr = d.getFullYear();
      const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      return `${day}-${mon}-${yr} ${time}`;
    } catch (_) {
      return new Date().toLocaleDateString('en-GB');
    }
  }

  function renderThermalSaleBill(data) {
    const {
      cfg, formattedDate, voucherNo, customerTitle, customerPhone, areaName, saleMode,
      isEstimatedBill, items, grossVal, discVal, netVal, prevBillVal,
      grandPayableVal, paidVal, balanceVal, includePrevBill, paperWidth, s
    } = data;

    const currentSaleObj = s || {};
    const selectedCust = (typeof saleState !== 'undefined' && saleState.selectedCustomer) ? saleState.selectedCustomer : {};

    const companyTitle = cleanInvoiceEmoji(cfg.title || 'Shahzaib Traders');
    const companyPhone = cleanInvoiceEmoji(cfg.phone || '0305 6838804');
    const companyAddress = cleanInvoiceEmoji(cfg.address || 'Wah Cantt');

    const region = cleanInvoiceEmoji(currentSaleObj.region || selectedCust.provinceName || 'Punjab');
    const territory = cleanInvoiceEmoji(currentSaleObj.territory || selectedCust.cityName || selectedCust.provinceName || 'Punjab');
    const town = cleanInvoiceEmoji(currentSaleObj.town || selectedCust.cityName || areaName || currentSaleObj.areaName || 'Wah cantt');
    const sector = cleanInvoiceEmoji(currentSaleObj.sector || areaName || currentSaleObj.areaName || selectedCust.areaName || selectedCust.address || 'wah cantt');

    const cleanCustomer = cleanInvoiceEmoji(customerTitle || currentSaleObj.partyTitle || selectedCust.name || 'Rajpoot markiting');
    const cleanCustPhone = cleanInvoiceEmoji(customerPhone || currentSaleObj.customerPhone || selectedCust.phone || '');

    // Extract clean bill number for the inverted badge (e.g. 835)
    const rawVoucher = cleanInvoiceEmoji(voucherNo || currentSaleObj.voucherNo || '');
    let billBadgeText = rawVoucher;
    const matchNum = rawVoucher.match(/(?:ST-SV-|SV-)?0*([1-9]\d*|\d+)/i);
    if (matchNum && matchNum[1]) {
      billBadgeText = matchNum[1];
    } else if (!billBadgeText) {
      billBadgeText = '835';
    }

    const docTitle = isEstimatedBill ? 'Estimate Information' : 'Sale Information';
    const thermalDate = formatThermalDate(currentSaleObj.entryDate || formattedDate);
    const printDateTime = formatThermalPrintDateTime();

    let itemsRows = '';
    (items || []).forEach(it => {
      const name = cleanInvoiceEmoji(it.productTitle || it.title || it.name || it.productCode || 'Item');
      const qty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const rate = Number(it.salePrice ?? it.rate ?? it.unitPrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      const lineTotal = Number(it.netAmount ?? it.totalAmount ?? (qty * rate) ?? 0);

      itemsRows += `
        <tr>
          <td class="col-td-prod">${window.escapeHtml(name)}</td>
          <td class="col-td-pack">${qty}</td>
          <td class="col-td-price">${rate.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
          <td class="col-td-amt">${lineTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
        </tr>
      `;
    });

    if (!itemsRows) {
      itemsRows = `<tr><td colspan="4" style="text-align:center; padding: 6px;">No items</td></tr>`;
    }

    const itemsCount = (items || []).length;
    const effectivePrev = (!isEstimatedBill && (includePrevBill || prevBillVal > 0)) ? Number(prevBillVal || 0) : 0;
    const effectivePaid = isEstimatedBill ? 0 : Number(paidVal || 0);
    const remainingVal = isEstimatedBill ? 0 : Math.max(0, (netVal + effectivePrev) - effectivePaid);

    const footerText = cleanInvoiceEmoji(cfg.footer || 'Shahzaib Traders Management System');

    return `
      <div class="sale-doc-thermal" data-paper-size="${paperWidth || '80mm'}">
        <!-- Store Header -->
        <div class="thermal-receipt-header">
          <div class="thermal-company-name">${window.escapeHtml(companyTitle)}</div>
          <div class="thermal-company-phone">${window.escapeHtml(companyPhone)}</div>
          <div class="thermal-company-address">${window.escapeHtml(companyAddress)}</div>
        </div>

        <div class="thermal-divider-line"></div>
        <div class="thermal-doc-title">${window.escapeHtml(docTitle)}</div>
        <div class="thermal-divider-line"></div>

        <!-- Customer & Bill Metadata Grid -->
        <div class="thermal-meta-grid">
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Region:</span>
            <span class="thermal-meta-val">${window.escapeHtml(region)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Territory:</span>
            <span class="thermal-meta-val">${window.escapeHtml(territory)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Town:</span>
            <span class="thermal-meta-val">${window.escapeHtml(town)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Sector:</span>
            <span class="thermal-meta-val">${window.escapeHtml(sector)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Customer:</span>
            <span class="thermal-meta-val thermal-val-bold">${window.escapeHtml(cleanCustomer)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Phone:</span>
            <span class="thermal-meta-val">${window.escapeHtml(cleanCustPhone || '-')}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Bill No.</span>
            <span class="thermal-meta-val">
              <span class="thermal-bill-badge">${window.escapeHtml(billBadgeText)}</span>
            </span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Date:</span>
            <span class="thermal-meta-val">${window.escapeHtml(thermalDate)}</span>
          </div>
          ${(data.includeNote !== false && cleanInvoiceEmoji(currentSaleObj.description || '').trim()) ? `
          <div style="margin: 4px 0 2px 0; padding: 4px 6px; border: 1.5px dotted #000000; border-radius: 4px; background: #f8fafc; font-size: 10.5px; font-weight: 700; color: #000000; text-align: left; word-break: break-word;">
            <span>Note:</span> ${window.escapeHtml(cleanInvoiceEmoji(currentSaleObj.description || '').trim())}
          </div>` : ''}
        </div>

        <!-- Items Table -->
        <table class="thermal-items-table">
          <thead>
            <tr>
              <th class="col-th-prod">Product</th>
              <th class="col-th-pack">Pack</th>
              <th class="col-th-price">Price</th>
              <th class="col-th-amt">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>

        <!-- Boxed Summary Container -->
        <div class="thermal-totals-box">
          <div class="thermal-items-count">No. of Items: ${itemsCount}</div>
          <div class="thermal-totals-list">
            <div class="thermal-total-line">
              <span class="total-lbl">${isEstimatedBill ? 'ESTIMATED TOTAL:' : 'TOTAL:'}</span>
              <span class="total-val">${netVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>
            ${(!isEstimatedBill && effectivePrev > 0) ? `
            <div class="thermal-total-line">
              <span class="total-lbl">Previous Balance:</span>
              <span class="total-val">${effectivePrev.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>` : ''}
            ${(!isEstimatedBill && effectivePaid > 0) ? `
            <div class="thermal-total-line">
              <span class="total-lbl">Paid:</span>
              <span class="total-val">${effectivePaid.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>` : ''}
            ${!isEstimatedBill ? `
            <div class="thermal-total-line thermal-remaining-line">
              <span class="total-lbl">Remaining:</span>
              <span class="total-val">${remainingVal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>` : ''}
          </div>
        </div>

        <!-- Signatures & Footer -->
        <div class="thermal-signature-row">
          <span>Signature: __________________</span>
        </div>

        <div class="thermal-thanks">THANKS FOR VISIT HERE</div>

        <div class="thermal-print-datetime">
          Print Datetime: ${window.escapeHtml(printDateTime)}
        </div>

        ${footerText ? `
        <div class="thermal-website-footer">
          ${window.escapeHtml(footerText)}
        </div>` : ''}
      </div>
    `;
  }

  function renderSalePrintStudioPreview() {
    if (!el.receiptArea) return;
    const data = getSalePrintStudioValues();
    const tpl = salePrintStudioState.template;

    if (tpl === 'a4') {
      el.receiptArea.innerHTML = renderA4SaleBill(data);
    } else {
      el.receiptArea.innerHTML = renderThermalSaleBill(data);
    }
  }

  async function openReceiptModal(saleObj) {
    if (!el.modalReceipt || !el.receiptArea) return;

    // Resolve items with bulletproof multi-tier fallback
    let items = [];
    if (saleObj && Array.isArray(saleObj.items) && saleObj.items.length > 0) {
      items = saleObj.items;
    } else if (saleObj && saleObj.itemsJson) {
      try {
        items = typeof saleObj.itemsJson === 'string' ? JSON.parse(saleObj.itemsJson) : saleObj.itemsJson;
      } catch (_) {}
    } else if (Array.isArray(saleState.items) && saleState.items.length > 0) {
      items = [...saleState.items];
    } else if (saleObj && (saleObj.voucherNo || saleObj.id)) {
      const match = (saleState.salesList || []).find(x => x.voucherNo === saleObj.voucherNo || x.id === saleObj.id);
      if (match?.itemsJson) {
        try {
          items = typeof match.itemsJson === 'string' ? JSON.parse(match.itemsJson) : match.itemsJson;
        } catch (_) {}
      }
    } else if (!saleObj && saleState.salesList && saleState.salesList.length > 0 && (!saleState.items || saleState.items.length === 0)) {
      const latestSale = saleState.salesList[0];
      if (latestSale) {
        return openReceiptModal(latestSale);
      }
    }

    const currentTypedName = el.customerName?.value?.trim();
    const s = saleObj || {
      id: saleState.saleId || undefined,
      voucherNo: el.voucherNo?.value || '',
      entryDate: el.entryDate?.value || '',
      partyTitle: currentTypedName || (saleState.selectedCustomer
        ? (saleState.selectedCustomer.name || saleState.selectedCustomer.partyTitle)
        : (saleState.selectedPartyType?.name || el.partyTypeSelect?.options[el.partyTypeSelect?.selectedIndex]?.text || 'Walk-in Cash Customer')),
      partyTypeName: saleState.selectedPartyType?.name || '',
      paymentType: el.paymentType?.value || 'Cash',
      customerPhone: el.customerPhone?.value || '',
      areaName: el.customerArea?.value || '',
      description: el.remarksInput?.value?.trim() || el.description?.value?.trim() || '',
      grossAmount: Number(el.grossTotal?.textContent.replace(/[^0-9.-]/g, '') || 0),
      discount: Number(el.specialDiscount?.value || 0),
      netAmount: Number(el.netTotal?.textContent.replace(/[^0-9.-]/g, '') || 0),
      paidAmount: (el.saleBillStatus?.value === 'Estimated' || saleState.billStatus === 'Estimated') ? 0 : Number(el.paidAmount?.value || 0),
      balanceDue: (el.saleBillStatus?.value === 'Estimated' || saleState.billStatus === 'Estimated') ? 0 : Number(el.balanceDue?.textContent.replace(/[^0-9.-]/g, '') || 0),
      previousBalance: (el.saleBillStatus?.value === 'Estimated' || saleState.billStatus === 'Estimated') ? 0 : Number(el.customerPrevBalance?.dataset?.rawBalance || 0),
      billStatus: el.saleBillStatus?.value || saleState.billStatus || 'Paid',
      items: items
    };

    // Load Live Settings
    let cfg = {
      title: 'SHAHZAIB TRADERS',
      subtitle: 'Dealers in Electrical Goods & Accessories',
      address: 'Main Bazar, Electrical Market, Lahore',
      phone: '0300-1234567',
      taxNumber: '',
      invoiceHeading: 'Sale Tax Invoice',
      invoiceHeadingA5: 'Sale Memo',
      estimateHeading: 'Estimate / Quotation',
      previousBillLabel: 'Previous Bill / Balance',
      netPayableLabel: 'TOTAL NET PAYABLE',
      footer: 'Thank you for your business!\nGoods once sold cannot be returned without bill.\nNo warranty on burnt or short-circuit electrical items.',
      invoiceTerms: '1. Please inspect all items upon receipt.\n2. In case of return, original sale slip is required within 7 days.',
      signatureLabel1: 'Prepared By',
      signatureLabel2: 'Checked By',
      signatureLabel3: 'Customer Signature',
      paperSize: '80mm',
      autoPrint: false
    };

    try {
      let set = null;
      if (window.settingsAPI?.getSettings) {
        set = await window.settingsAPI.getSettings();
      } else if (window.appData?.settings) {
        set = window.appData.settings;
      }
      if (set) {
        if (set.receiptHeaderTitle || set.storeName) cfg.title = set.receiptHeaderTitle || set.storeName;
        if (set.receiptSubtitle) cfg.subtitle = set.receiptSubtitle;
        if (set.address) cfg.address = set.address;
        if (set.contactPhone) cfg.phone = set.contactPhone;
        if (set.taxNumber || set.ntn || set.strn) cfg.taxNumber = set.taxNumber || set.ntn || set.strn;
        if (set.invoiceHeading) cfg.invoiceHeading = set.invoiceHeading;
        if (set.invoiceHeadingA5) cfg.invoiceHeadingA5 = set.invoiceHeadingA5;
        if (set.estimateHeading) cfg.estimateHeading = set.estimateHeading;
        if (set.previousBillLabel) cfg.previousBillLabel = set.previousBillLabel;
        if (set.netPayableLabel) cfg.netPayableLabel = set.netPayableLabel;
        if (set.receiptFooterNote) cfg.footer = set.receiptFooterNote;
        if (set.invoiceTerms) cfg.invoiceTerms = set.invoiceTerms;
        if (set.signatureLabel1) cfg.signatureLabel1 = set.signatureLabel1;
        if (set.signatureLabel2) cfg.signatureLabel2 = set.signatureLabel2;
        if (set.signatureLabel3) cfg.signatureLabel3 = set.signatureLabel3;
        if (set.paperSize) cfg.paperSize = set.paperSize;
        if (set.autoPrintVoucher === 'true') cfg.autoPrint = true;
      }
    } catch (err) {
      console.warn('Could not load settings for receipt:', err);
    }

    // Configure Studio State
    salePrintStudioState.s = s;
    salePrintStudioState.items = items;
    salePrintStudioState.cfg = cfg;
    const initialNote = cleanInvoiceEmoji(s.description || '').trim();
    salePrintStudioState.includeNote = Boolean(initialNote);
    if (el.chkIncludeNote) el.chkIncludeNote.checked = salePrintStudioState.includeNote;
    if (el.printNoteInputWrap) el.printNoteInputWrap.style.display = salePrintStudioState.includeNote ? 'inline-flex' : 'none';
    if (el.inpPrintNote) el.inpPrintNote.value = s.description || '';

    // Restore saved template & roll width (defaults to thermal receipt roll for POS)
    try {
      const savedTpl = localStorage.getItem('sale_bill_template');
      if (savedTpl && ['a4', 'thermal'].includes(savedTpl)) {
        salePrintStudioState.template = savedTpl;
      } else if (cfg.paperSize === 'A4') {
        salePrintStudioState.template = 'a4';
      } else {
        salePrintStudioState.template = 'thermal';
      }
      const savedWidth = localStorage.getItem('sale_thermal_width') || (cfg.paperSize === '58mm' ? '58mm' : '80mm');
      if (savedWidth && ['80mm', '58mm'].includes(savedWidth)) {
        salePrintStudioState.paperWidth = savedWidth;
        if (el.thermalWidthSelect) el.thermalWidthSelect.value = savedWidth;
      }
    } catch (_) {}

    // Initialize Previous Bill Option:
    // If customer has a positive ledger balance and bill is NOT an estimate, populate & enable previous bill option
    const isEstimated = (s.billStatus === 'Estimated');
    let rawPrevBal = Number(s.previousBalance !== undefined && s.previousBalance !== null ? s.previousBalance : (el.customerPrevBalance?.dataset?.rawBalance || 0));

    // Auto-fetch prior ledger balance only for unsaved drafts where previousBalance is 0/unrecorded.
    // Saved bills (s.id present) already carry the exact previousBalance recorded at sale time.
    let partyIdToCheck = (s.partyId && s.partyId !== 'walk-in') ? s.partyId : (saleState.selectedCustomer?.id || null);
    if (!partyIdToCheck && s.partyTitle) {
      const cleanTitle = String(s.partyTitle).trim().toLowerCase();
      if (cleanTitle && !cleanTitle.includes('walk-in')) {
        const found = (sharedAllParties || []).find(p => (p.name || p.partyTitle || '').trim().toLowerCase() === cleanTitle);
        if (found) partyIdToCheck = found.id;
      }
    }

    if (!s.id && (!rawPrevBal || rawPrevBal <= 0) && partyIdToCheck && !isEstimated) {
      try {
        if (window.accountsAPI?.getPartyLedger) {
          const ledger = await window.accountsAPI.getPartyLedger(partyIdToCheck);
          if (ledger && typeof ledger.closingBalance === 'number' && ledger.closingBalance > 0) {
            rawPrevBal = ledger.closingBalance;
          }
        }
      } catch (err) {
        console.warn('Could not auto-fetch customer ledger for print studio:', err);
      }
    }

    if (rawPrevBal > 0 && !isEstimated) {
      salePrintStudioState.includePrevBill = true;
      salePrintStudioState.prevBillAmount = rawPrevBal;
      if (el.chkIncludePrevBill) el.chkIncludePrevBill.checked = true;
      if (el.prevBillInputWrap) el.prevBillInputWrap.style.display = 'inline-flex';
      if (el.inpPrevBillAmount) el.inpPrevBillAmount.value = rawPrevBal;
    } else {
      salePrintStudioState.includePrevBill = false;
      salePrintStudioState.prevBillAmount = 0;
      if (el.chkIncludePrevBill) el.chkIncludePrevBill.checked = false;
      if (el.prevBillInputWrap) el.prevBillInputWrap.style.display = 'none';
      if (el.inpPrevBillAmount) el.inpPrevBillAmount.value = '';
    }

    // Update Toolbar Controls
    if (el.tplButtons) {
      el.tplButtons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tpl === salePrintStudioState.template);
      });
    }
    if (el.thermalWidthBox) {
      el.thermalWidthBox.style.display = (salePrintStudioState.template === 'thermal') ? 'inline-flex' : 'none';
    }
    if (el.thermalWidthSelect) {
      el.thermalWidthSelect.value = salePrintStudioState.paperWidth;
    }
    if (el.printStudioBadge) {
      const vNo = s.voucherNo || 'SV';
      const cName = s.partyTitle || 'Customer';
      el.printStudioBadge.textContent = `${s.billStatus === 'Estimated' ? 'Estimate' : 'Invoice'}: ${vNo} • ${cName}`;
    }

    // Render Preview
    renderSalePrintStudioPreview();

    // Show Studio Modal
    el.modalReceipt.classList.remove('hidden');

    if (cfg.autoPrint) {
      setTimeout(() => {
        doPrintSaleBill();
      }, 350);
    }
  }

  // ========================================================
  // RECENT SALES HISTORY POPUP MODAL (WITH ESTIMATE SUPPORT)
  // ========================================================
  let modalHistFilterStatus = 'all';

  async function openSaleHistoryPopupModal(filter = 'all') {
    modalHistFilterStatus = filter;
    if (!el.modalHistory || !el.historyTableBody) return;
    el.historyTableBody.innerHTML = '<tr><td colspan="8" class="text-center py-4">Loading sales history...</td></tr>';
    el.modalHistory.classList.remove('hidden');

    updateModalHistFilterButtons();

    try {
      let sales = [];
      if (window.salesAPI?.getSales) {
        sales = await window.salesAPI.getSales();
      } else {
        sales = window.appData?.sales || [];
      }
      saleState.salesList = Array.isArray(sales) ? sales : [];
      filterAndRenderModalHistory();
    } catch (e) {
      console.error('Failed to load sales history:', e);
      el.historyTableBody.innerHTML = '<tr><td colspan="8" class="text-center text-danger py-4">Failed to load sales</td></tr>';
    }
  }

  function updateModalHistFilterButtons() {
    if (el.btnModalHistFilterAll) el.btnModalHistFilterAll.classList.toggle('active', modalHistFilterStatus === 'all');
    if (el.btnModalHistFilterPaid) el.btnModalHistFilterPaid.classList.toggle('active', modalHistFilterStatus === 'paid');
    if (el.btnModalHistFilterEstimated) el.btnModalHistFilterEstimated.classList.toggle('active', modalHistFilterStatus === 'estimated');
  }

  function filterAndRenderModalHistory() {
    const q = (el.historySearchInput?.value || '').trim().toLowerCase();
    const sales = saleState.salesList || [];
    const filtered = sales.filter(s => {
      const isEst = (s.billStatus === 'Estimated');
      if (modalHistFilterStatus === 'paid' && isEst) return false;
      if (modalHistFilterStatus === 'estimated' && !isEst) return false;
      if (q) {
        const vNo = (s.voucherNo || '').toLowerCase();
        const pTitle = (s.partyTitle || '').toLowerCase();
        const phone = (s.customerPhone || '').toLowerCase();
        if (!vNo.includes(q) && !pTitle.includes(q) && !phone.includes(q)) return false;
      }
      return true;
    });
    renderHistoryList(filtered);
  }

  function renderHistoryList(sales) {
    if (!el.historyTableBody) return;
    el.historyTableBody.innerHTML = '';

    if (!sales || sales.length === 0) {
      el.historyTableBody.innerHTML = '<tr><td colspan="8" class="text-center py-4 text-secondary">No matching sales records found</td></tr>';
      return;
    }

    sales.forEach(s => {
      let itemsCount = 0;
      try {
        const parsed = typeof s.itemsJson === 'string' ? JSON.parse(s.itemsJson) : (s.items || []);
        itemsCount = Array.isArray(parsed) ? parsed.length : 0;
      } catch (e) {}

      const isEst = (s.billStatus === 'Estimated');
      const statusBadge = isEst
        ? '<span class="badge-status-estimate" title="Estimated Bill (No Stock Deducted)">📋 Estimate</span>'
        : '<span class="badge-status-paid" title="Paid Bill (Stock Deducted)">✓ Paid</span>';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="font-num font-bold text-primary text-center">${window.escapeHtml(s.voucherNo || '-')}</td>
        <td class="text-center">${(s.entryDate || '').slice(0, 10)}</td>
        <td class="font-bold">${window.escapeHtml(s.partyTitle || 'Walk-in Customer')}</td>
        <td class="text-center">${statusBadge}</td>
        <td class="text-center font-num font-bold">${itemsCount}</td>
        <td class="text-right font-num font-bold text-accent">Rs ${Number(s.netAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="text-right font-num text-success">${Number(s.paidAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="text-center">
          <div style="display: inline-flex; align-items: center; justify-content: center; gap: 4px;">
            ${isEst ? `
              <button type="button" class="btn-convert-estimate" onclick="window.SalesModule.convertEstimateToPaid('${s.id}')" title="Convert this Estimate into a Paid Bill">
                <span>🛒</span><span>Convert</span>
              </button>
            ` : ''}
            <button type="button" class="btn btn-sm btn-secondary" onclick="window.SalesModule.reprintSale('${s.id}')" title="Print Bill">🖨️</button>
            <button type="button" class="btn btn-sm btn-danger" onclick="window.SalesModule.deleteSalePrompt('${s.id}')" title="Delete">🗑️</button>
          </div>
        </td>
      `;
      el.historyTableBody.appendChild(tr);
    });
  }

  // ========================================================
  // SALES MASTER TABLE & ADD SALE MODAL CONTROLS
  // ========================================================
  async function openAddSaleModal(saleToEdit = null) {
    if (!saleToEdit) {
      await resetVoucher();
    }
    if (el.modalSaleVoucherNoDisplay) {
      el.modalSaleVoucherNoDisplay.textContent = el.voucherNo?.value || saleState.voucherNo || 'SV-0001';
    }
    if (el.modalAddSale) {
      el.modalAddSale.classList.remove('hidden');
      setTimeout(() => el.productSearchInput?.focus(), 100);
    }
  }

  function closeAddSaleModal() {
    if (el.modalAddSale) el.modalAddSale.classList.add('hidden');
  }

  async function loadAndRenderSalesTable() {
    try {
      let sales = [];
      if (window.salesAPI?.getSales) {
        sales = await window.salesAPI.getSales();
      } else {
        sales = window.appData?.sales || [];
      }
      saleState.salesList = Array.isArray(sales) ? sales : [];
      applySalesFilter();
    } catch (err) {
      console.error('Failed to load sales list:', err);
    }
  }

  function applySalesFilter() {
    if (!el.salesMasterTableBody) return;
    const q = (el.saleFilterSearch?.value || '').trim().toLowerCase();
    const dateVal = el.saleFilterDate?.value || '';
    const modeVal = el.saleFilterMode?.value || '';
    const statusVal = el.saleFilterStatus?.value || '';

    // Update count badges
    const totalAll = (saleState.salesList || []).length;
    const totalPaid = (saleState.salesList || []).filter(s => s.billStatus !== 'Estimated').length;
    const totalEst = (saleState.salesList || []).filter(s => s.billStatus === 'Estimated').length;
    if (el.badgeCountAllSales) el.badgeCountAllSales.textContent = totalAll;
    if (el.badgeCountPaidSales) el.badgeCountPaidSales.textContent = totalPaid;
    if (el.badgeCountEstimatedSales) el.badgeCountEstimatedSales.textContent = totalEst;

    if (el.btnSaleTabFilterAll) el.btnSaleTabFilterAll.classList.toggle('active', !statusVal);
    if (el.btnSaleTabFilterPaid) el.btnSaleTabFilterPaid.classList.toggle('active', statusVal === 'Paid');
    if (el.btnSaleTabFilterEstimated) el.btnSaleTabFilterEstimated.classList.toggle('active', statusVal === 'Estimated');

    const filtered = (saleState.salesList || []).filter(s => {
      if (q) {
        const vNo = (s.voucherNo || '').toLowerCase();
        const mNo = (s.manualNo || '').toLowerCase();
        const party = (s.partyTitle || '').toLowerCase();
        const phone = (s.customerPhone || '').toLowerCase();
        const area = (s.areaName || '').toLowerCase();
        if (!vNo.includes(q) && !mNo.includes(q) && !party.includes(q) && !phone.includes(q) && !area.includes(q)) {
          return false;
        }
      }
      if (dateVal) {
        const sDate = (s.entryDate || '').slice(0, 10);
        if (sDate !== dateVal) return false;
      }
      if (modeVal) {
        const pMode = (s.paymentType || '').toLowerCase();
        if (pMode !== modeVal.toLowerCase()) return false;
      }
      if (statusVal) {
        const bStatus = s.billStatus === 'Estimated' ? 'Estimated' : 'Paid';
        if (bStatus !== statusVal) return false;
      }
      return true;
    });

    renderSalesMasterTable(filtered, true);
  }

  function resetSalesFilters() {
    if (el.saleFilterSearch) el.saleFilterSearch.value = '';
    if (el.saleFilterDate) el.saleFilterDate.value = '';
    if (el.saleFilterMode) el.saleFilterMode.value = '';
    if (el.saleFilterStatus) el.saleFilterStatus.value = '';
    applySalesFilter();
  }

  let salesHistoryPagination = {
    currentPage: 1,
    pageSize: 10,
    list: []
  };

  function changeSalesHistoryPage(delta) {
    const total = salesHistoryPagination.list.length;
    let pageSize = salesHistoryPagination.pageSize;
    if (el.salesHistoryPageSize) {
      const val = el.salesHistoryPageSize.value;
      pageSize = val === 'all' ? 999999 : (parseInt(val, 10) || 10);
      salesHistoryPagination.pageSize = pageSize;
    }
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const target = salesHistoryPagination.currentPage + delta;
    if (target >= 1 && target <= totalPages) {
      salesHistoryPagination.currentPage = target;
      renderSalesMasterTable(salesHistoryPagination.list, false);
    }
  }

  function setSalesHistoryPage(page) {
    const total = salesHistoryPagination.list.length;
    let pageSize = salesHistoryPagination.pageSize;
    if (el.salesHistoryPageSize) {
      const val = el.salesHistoryPageSize.value;
      pageSize = val === 'all' ? 999999 : (parseInt(val, 10) || 10);
      salesHistoryPagination.pageSize = pageSize;
    }
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (page >= 1 && page <= totalPages) {
      salesHistoryPagination.currentPage = page;
      renderSalesMasterTable(salesHistoryPagination.list, false);
    }
  }

  function renderSalesMasterTable(list, resetPage = false) {
    if (!el.salesMasterTableBody) return;
    salesHistoryPagination.list = Array.isArray(list) ? list : [];

    if (resetPage) {
      salesHistoryPagination.currentPage = 1;
    }

    const total = salesHistoryPagination.list.length;
    let pageSize = salesHistoryPagination.pageSize;
    if (el.salesHistoryPageSize) {
      const val = el.salesHistoryPageSize.value;
      pageSize = val === 'all' ? 999999 : (parseInt(val, 10) || 10);
      salesHistoryPagination.pageSize = pageSize;
    }

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (salesHistoryPagination.currentPage > totalPages) salesHistoryPagination.currentPage = totalPages;
    if (salesHistoryPagination.currentPage < 1) salesHistoryPagination.currentPage = 1;

    const currentPage = salesHistoryPagination.currentPage;

    // Update Counters and Page Indicators
    if (el.saleResultsCounter) {
      el.saleResultsCounter.textContent = `${total} Invoice${total === 1 ? '' : 's'}`;
    }
    if (el.salesTopPageIndicator) {
      el.salesTopPageIndicator.textContent = `Page ${currentPage} / ${totalPages}`;
    }

    // Enable/disable navigation buttons
    const isPrevDisabled = currentPage <= 1;
    const isNextDisabled = currentPage >= totalPages;
    if (el.btnSalesTopPrev) el.btnSalesTopPrev.disabled = isPrevDisabled;
    if (el.btnSalesTopNext) el.btnSalesTopNext.disabled = isNextDisabled;
    if (el.btnSalesHistoryPrev) el.btnSalesHistoryPrev.disabled = isPrevDisabled;
    if (el.btnSalesHistoryNext) el.btnSalesHistoryNext.disabled = isNextDisabled;

    // Handle Empty State
    if (total === 0) {
      el.salesMasterTableBody.innerHTML = '';
      if (el.salesEmptyState) el.salesEmptyState.style.display = 'flex';
      if (el.salesHistoryPaginationInfo) {
        el.salesHistoryPaginationInfo.textContent = 'Showing 0 of 0 entries';
      }
      if (el.salesHistoryPaginationNumbers) {
        el.salesHistoryPaginationNumbers.innerHTML = '';
      }
      return;
    }

    if (el.salesEmptyState) el.salesEmptyState.style.display = 'none';

    // Calculate Slice
    const startIdx = (currentPage - 1) * pageSize;
    const endIdx = Math.min(startIdx + pageSize, total);
    const slice = salesHistoryPagination.list.slice(startIdx, endIdx);

    // Update Pagination Info Bar
    if (el.salesHistoryPaginationInfo) {
      el.salesHistoryPaginationInfo.textContent = totalPages > 1
        ? `Showing ${startIdx + 1} to ${endIdx} of ${total} entries (Page ${currentPage} of ${totalPages})`
        : `Showing ${startIdx + 1} to ${endIdx} of ${total} entries`;
    }

    // Render Page Numbers
    if (el.salesHistoryPaginationNumbers) {
      if (window.renderPaginationNumbers) {
        window.renderPaginationNumbers(el.salesHistoryPaginationNumbers, currentPage, totalPages, (targetPage) => {
          setSalesHistoryPage(targetPage);
        });
      } else {
        el.salesHistoryPaginationNumbers.innerHTML = '';
      }
    }

    // Render Table Rows
    el.salesMasterTableBody.innerHTML = '';
    slice.forEach((s, idx) => {
      const globalSr = startIdx + idx + 1;
      let itemsCount = 0;
      try {
        const parsed = typeof s.itemsJson === 'string' ? JSON.parse(s.itemsJson) : (s.items || []);
        itemsCount = Array.isArray(parsed) ? parsed.length : 0;
      } catch (e) {}

      const contactStr = [s.customerPhone, s.areaName].filter(Boolean).join(' • ') || '-';
      const isEst = (s.billStatus === 'Estimated');
      const statusBadge = isEst
        ? '<span class="badge-status-estimate" title="Estimated Bill (No Stock Deducted)">📋 Estimate</span>'
        : '<span class="badge-status-paid" title="Paid Bill (Stock Deducted)">✓ Paid</span>';

      const modeBadge = (s.paymentType === 'Cash')
        ? '<span class="badge-condition-good" style="background: #dcfce7; color: #166534;">Cash</span>'
        : (s.paymentType === 'Credit')
          ? '<span class="badge-condition-damaged" style="background: #fee2e2; color: #991b1b;">Credit</span>'
          : `<span class="badge-price-pill" style="font-size: 11px;">${window.escapeHtml(s.paymentType || 'Cash')}</span>`;

      const menuId = `saleMenu_${s.id || globalSr}`;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="text-center font-num text-secondary">${globalSr}</td>
        <td class="text-center font-num font-bold text-primary">${window.escapeHtml(s.voucherNo || '-')}</td>
        <td class="text-center font-num">${s.entryDate || '-'}</td>
        <td class="font-bold text-ellipsis" title="${window.escapeHtml(s.partyTitle || '-')}">${window.escapeHtml(s.partyTitle || 'Walk-in Customer')}</td>
        <td class="text-secondary text-ellipsis" style="font-size: 12px;" title="${window.escapeHtml(contactStr)}">${window.escapeHtml(contactStr)}</td>
        <td class="text-center font-num font-bold">${itemsCount}</td>
        <td class="text-right font-num">${Number(s.grossAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="text-right font-num text-secondary">${Number(s.discount || 0) > 0 ? Number(s.discount).toFixed(2) : '-'}</td>
        <td class="text-right font-num font-bold text-accent" style="font-size: 13.5px;">Rs ${Number(s.netAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="text-right font-num font-bold text-success">${Number(s.paidAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="text-center" style="white-space: nowrap; min-width: 145px;">
          <div style="display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex-wrap: nowrap;">${statusBadge} ${modeBadge}</div>
        </td>
        <td class="text-center" style="white-space: nowrap; min-width: 130px;">
          <div style="display: inline-flex; align-items: center; justify-content: center; gap: 6px;">
            ${isEst ? `
              <button type="button" class="btn-convert-estimate" onclick="window.SalesModule.convertEstimateToPaid('${s.id}')" title="Convert this Estimate into a confirmed Paid Bill">
                <span>🛒</span><span>Convert</span>
              </button>
            ` : ''}
            <div class="dots-wrapper">
              <button type="button" class="btn-dots" onclick="window.toggleRowMenu(event, '${menuId}')" title="Actions">
                ⋮
              </button>
              <div id="${menuId}" class="action-menu hidden">
                ${isEst ? `
                  <button type="button" class="action-item" onclick="window.SalesModule.convertEstimateToPaid('${s.id}')" style="color: #16a34a; font-weight: 700;">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>Convert to Paid Bill</span>
                  </button>
                ` : ''}
                <button type="button" class="action-item" onclick="window.SalesModule.reprintSale('${s.id}')">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="6 9 6 2 18 2 18 9"></polyline>
                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                    <rect x="6" y="14" width="12" height="8"></rect>
                  </svg>
                  <span>Print Bill / Receipt</span>
                </button>
                <button type="button" class="action-item" onclick="window.SalesModule.editSale('${s.id}')">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 9.5-9.5z"></path>
                  </svg>
                  <span>Edit Voucher</span>
                </button>
                <button type="button" class="action-item action-danger" onclick="window.SalesModule.deleteSalePrompt('${s.id}')">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                  <span>Delete Voucher</span>
                </button>
              </div>
            </div>
          </div>
        </td>
      `;
      el.salesMasterTableBody.appendChild(tr);
    });
  }

  function openHistoryModal() {
    switchSaleSubTab('history');
  }

  // ========================================================
  // CONVERT ESTIMATED BILL TO CONFIRMED PAID SALE
  // ========================================================
  async function convertEstimateToPaid(id) {
    let sale = (saleState.salesList || []).find(s => String(s.id) === String(id));
    if (!sale && window.salesAPI?.getSales) {
      try {
        const all = await window.salesAPI.getSales();
        saleState.salesList = all || [];
        sale = saleState.salesList.find(s => String(s.id) === String(id));
      } catch (_) {}
    }

    if (!sale) {
      if (window.showToast) window.showToast('Sale estimate not found', 'error');
      if (window.appAlert) window.appAlert('Estimate voucher not found.', 'Not Found');
      return;
    }

    // Set existing ID and voucherNo so saving updates this voucher to 'Paid' and deducts stock
    saleState.saleId = sale.id;
    saleState.voucherNo = sale.voucherNo;
    let items = [];
    try {
      items = typeof sale.itemsJson === 'string' ? JSON.parse(sale.itemsJson) : (sale.items || []);
    } catch (e) {
      items = [];
    }
    saleState.items = Array.isArray(items) ? [...items] : [];

    if (el.voucherNo) el.voucherNo.value = sale.voucherNo || '';
    if (el.entryDate) el.entryDate.value = new Date().toISOString().split('T')[0];
    if (el.paymentType) el.paymentType.value = sale.paymentType || 'Cash';
    if (el.storeTitle) el.storeTitle.value = sale.storeTitle || 'Main Store';
    if (el.description) el.description.value = sale.description || '';
    if (el.remarksInput) el.remarksInput.value = sale.description || '';
    const saleDisc = Number(sale.discount || 0);
    if (el.specialDiscount) el.specialDiscount.value = saleDisc;
    const saleGross = Number(sale.totalAmount || sale.grossAmount || 0);
    if (el.specialDiscountPercent) {
      el.specialDiscountPercent.value = saleGross > 0 ? ((saleDisc / saleGross) * 100).toFixed(1) : 0;
    }

    // Set paid amount based on payment mode
    const net = Number(sale.netAmount || 0);
    const salePayType = sale.paymentType || 'Cash';
    if (el.paidAmount) {
      if (salePayType === 'Credit') {
        el.paidAmount.value = 0;
      } else {
        el.paidAmount.value = net;
      }
    }

    // CRITICAL: Explicitly convert status to 'Paid'
    saleState.billStatus = 'Paid';
    if (el.saleBillStatus) {
      el.saleBillStatus.value = 'Paid';
      updateBillStatusSelectStyle('Paid');
    }

    // Close history modal if open and switch to Sale Voucher subview first so DOM elements are active
    if (el.modalHistory) el.modalHistory.classList.add('hidden');
    switchSaleSubTab('voucher');

    // Customer / Party mapping
    if (el.partyTypeSelect) el.partyTypeSelect.value = sale.partyTypeId || '';
    if (!sharedAllParties || sharedAllParties.length === 0) {
      await loadAllParties();
    }

    // Auto-resolve Customer Entity (by partyId, or by matching partyTitle/phone in sharedAllParties)
    let targetParty = null;
    if (sale.partyId && sale.partyId !== 'walk-in') {
      targetParty = (sharedAllParties || []).find(p => String(p.id) === String(sale.partyId));
    }
    const cleanTitle = String(sale.partyTitle || '').trim().toLowerCase();
    if (!targetParty && cleanTitle && !cleanTitle.includes('walk-in')) {
      targetParty = (sharedAllParties || []).find(p => {
        const pName = String(p.name || p.partyTitle || '').trim().toLowerCase();
        return pName === cleanTitle || pName.includes(cleanTitle) || cleanTitle.includes(pName);
      });
    }
    if (!targetParty && sale.customerPhone) {
      const cleanPhone = String(sale.customerPhone).replace(/\D/g, '');
      if (cleanPhone.length >= 7) {
        targetParty = (sharedAllParties || []).find(p => {
          const pPhone = String(p.phone || p.altPhone || '').replace(/\D/g, '');
          return pPhone && (pPhone === cleanPhone || pPhone.endsWith(cleanPhone) || cleanPhone.endsWith(pPhone));
        });
      }
    }

    if (targetParty) {
      const targetPartyTypeId = targetParty.partyTypeId || targetParty.partyType || sale.partyTypeId || '';
      const pt = (sharedPartyTypes || []).find(t => String(t.id) === String(targetPartyTypeId) || (t.name && String(t.name).toLowerCase() === String(targetParty.partyTypeName || '').toLowerCase())) || { id: targetPartyTypeId, name: targetParty.partyTypeName || 'Party' };
      saleState.selectedPartyType = pt;
      saleState.selectedCustomer = targetParty;

      if (el.partyTypeSelect) el.partyTypeSelect.value = pt.id || targetPartyTypeId;
      if (el.partySelectLabel) el.partySelectLabel.textContent = `${pt.name || 'Party'} Account`;
      if (el.customerNameLabel) el.customerNameLabel.textContent = getPartyEntityLabel(pt.name);

      populateCustomerDropdown(pt);

      if (el.customerSelect) {
        const optExists = Array.from(el.customerSelect.options).some(o => String(o.value) === String(targetParty.id));
        if (!optExists) {
          const opt = document.createElement('option');
          opt.value = targetParty.id;
          const pDetail = [targetParty.city || targetParty.areaName, targetParty.phone].filter(Boolean).join(' • ');
          opt.textContent = pDetail ? `${targetParty.name || targetParty.partyTitle} — ${pDetail}` : (targetParty.name || targetParty.partyTitle || 'Customer');
          opt.dataset.party = JSON.stringify(targetParty);
          el.customerSelect.appendChild(opt);
        }
        el.customerSelect.value = targetParty.id;
      }

      await selectCustomerEntity(targetParty.id);
      if (sale.billStatus !== 'Estimated' && el.customerPrevBalance) {
        const originalPrevBal = Number(sale.previousBalance || 0);
        const formattedPrev = window.formatPKR ? window.formatPKR(originalPrevBal) : `Rs ${originalPrevBal.toFixed(2)}`;
        if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = formattedPrev;
        el.customerPrevBalance.textContent = formattedPrev;
        el.customerPrevBalance.dataset.rawBalance = originalPrevBal;
        if (originalPrevBal > 0) {
          el.customerPrevBalance.className = 'pos-bal-val font-num text-danger font-bold';
        } else if (originalPrevBal < 0) {
          el.customerPrevBalance.className = 'pos-bal-val font-num text-success font-bold';
        } else {
          el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
        }
      }
      if (el.customerSelect) el.customerSelect.value = targetParty.id;
      if (el.customerName) el.customerName.value = targetParty.name || targetParty.partyTitle || sale.partyTitle || '';
      if (el.customerPhone) el.customerPhone.value = sale.customerPhone || targetParty.phone || targetParty.altPhone || '';
      if (el.customerArea) el.customerArea.value = sale.areaName || targetParty.areaName || targetParty.city || '';

      const ptLower = String(pt.name || '').toLowerCase();
      if (ptLower.includes('wholesale') || ptLower.includes('distributor')) {
        saleState.rateMode = 'wholesale';
        if (el.wholesalePill) el.wholesalePill.classList.add('active-choice');
        if (el.retailPill) el.retailPill.classList.remove('active-choice');
      }
    } else {
      selectSalePartyType(sale.partyTypeId || '');
      saleState.selectedCustomer = null;
      if (el.customerSelect) el.customerSelect.value = '';
      if (el.customerName) el.customerName.value = sale.partyTitle || 'Walk-in Cash Customer';
      if (el.customerPhone) el.customerPhone.value = sale.customerPhone || '';
      if (el.customerArea) el.customerArea.value = sale.areaName || '';
      if (el.customerPrevBalance) {
        if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = 'Rs 0.00';
        el.customerPrevBalance.textContent = 'Rs 0.00';
        el.customerPrevBalance.dataset.rawBalance = 0;
        el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
      }
    }

    renderItemsTable();
    updateVoucherTotals();
    updateSlipMeta();

    const entryPage = document.getElementById('saleEntryPage');
    if (entryPage) entryPage.scrollTop = 0;

    const noticeMsg = `📋 Estimated Bill [${sale.voucherNo}] loaded as Paid Bill! Click 'Confirm Sale' to deduct stock & finalize.`;
    if (window.showToast) window.showToast(noticeMsg, 'success');
  }

  async function editSale(id) {
    const sale = (saleState.salesList || []).find(s => String(s.id) === String(id));
    if (!sale) {
      if (window.showToast) window.showToast('Sale voucher not found', 'error');
      return;
    }

    // Switch to Sale Voucher subview first so DOM elements are ready
    if (el.modalHistory) el.modalHistory.classList.add('hidden');
    switchSaleSubTab('voucher');

    saleState.saleId = sale.id;
    saleState.voucherNo = sale.voucherNo;
    let items = [];
    try {
      items = typeof sale.itemsJson === 'string' ? JSON.parse(sale.itemsJson) : (sale.items || []);
    } catch (e) {
      items = [];
    }
    saleState.items = Array.isArray(items) ? [...items] : [];

    if (el.voucherNo) el.voucherNo.value = sale.voucherNo || '';
    if (el.entryDate) el.entryDate.value = (sale.entryDate || '').slice(0, 10);
    if (el.paymentType) el.paymentType.value = sale.paymentType || 'Cash';
    if (el.storeTitle) el.storeTitle.value = sale.storeTitle || 'Main Store';
    if (el.description) el.description.value = sale.description || '';
    if (el.remarksInput) el.remarksInput.value = sale.description || '';
    if (el.specialDiscount) el.specialDiscount.value = Number(sale.discount || 0);
    if (el.paidAmount) {
      el.paidAmount.value = Number(sale.paidAmount || 0);
      el.paidAmount.dataset.userEdited = 'true';
    }

    saleState.billStatus = sale.billStatus || 'Paid';
    if (el.saleBillStatus) {
      el.saleBillStatus.value = saleState.billStatus;
      updateBillStatusSelectStyle(saleState.billStatus);
    }
    setProfitMethod(sale.profitMethod || 'direct');

    if (el.partyTypeSelect) el.partyTypeSelect.value = sale.partyTypeId || '';
    if (!sharedAllParties || sharedAllParties.length === 0) {
      await loadAllParties();
    }

    // Auto-resolve Customer Entity (by partyId, or by matching partyTitle/phone in sharedAllParties)
    let targetParty = null;
    if (sale.partyId && sale.partyId !== 'walk-in') {
      targetParty = (sharedAllParties || []).find(p => String(p.id) === String(sale.partyId));
    }
    const cleanTitle = String(sale.partyTitle || '').trim().toLowerCase();
    if (!targetParty && cleanTitle && !cleanTitle.includes('walk-in')) {
      targetParty = (sharedAllParties || []).find(p => {
        const pName = String(p.name || p.partyTitle || '').trim().toLowerCase();
        return pName === cleanTitle || pName.includes(cleanTitle) || cleanTitle.includes(pName);
      });
    }
    if (!targetParty && sale.customerPhone) {
      const cleanPhone = String(sale.customerPhone).replace(/\D/g, '');
      if (cleanPhone.length >= 7) {
        targetParty = (sharedAllParties || []).find(p => {
          const pPhone = String(p.phone || p.altPhone || '').replace(/\D/g, '');
          return pPhone && (pPhone === cleanPhone || pPhone.endsWith(cleanPhone) || cleanPhone.endsWith(pPhone));
        });
      }
    }

    if (targetParty) {
      const targetPartyTypeId = targetParty.partyTypeId || targetParty.partyType || sale.partyTypeId || '';
      const pt = (sharedPartyTypes || []).find(t => String(t.id) === String(targetPartyTypeId) || (t.name && String(t.name).toLowerCase() === String(targetParty.partyTypeName || '').toLowerCase())) || { id: targetPartyTypeId, name: targetParty.partyTypeName || 'Party' };
      saleState.selectedPartyType = pt;
      saleState.selectedCustomer = targetParty;

      if (el.partyTypeSelect) el.partyTypeSelect.value = pt.id || targetPartyTypeId;
      if (el.partySelectLabel) el.partySelectLabel.textContent = `${pt.name || 'Party'} Account`;
      if (el.customerNameLabel) el.customerNameLabel.textContent = getPartyEntityLabel(pt.name);

      populateCustomerDropdown(pt);

      if (el.customerSelect) {
        const optExists = Array.from(el.customerSelect.options).some(o => String(o.value) === String(targetParty.id));
        if (!optExists) {
          const opt = document.createElement('option');
          opt.value = targetParty.id;
          const pDetail = [targetParty.city || targetParty.areaName, targetParty.phone].filter(Boolean).join(' • ');
          opt.textContent = pDetail ? `${targetParty.name || targetParty.partyTitle} — ${pDetail}` : (targetParty.name || targetParty.partyTitle || 'Customer');
          opt.dataset.party = JSON.stringify(targetParty);
          el.customerSelect.appendChild(opt);
        }
        el.customerSelect.value = targetParty.id;
      }

      await selectCustomerEntity(targetParty.id);
      if (sale.billStatus !== 'Estimated' && el.customerPrevBalance) {
        const originalPrevBal = Number(sale.previousBalance || 0);
        const formattedPrev = window.formatPKR ? window.formatPKR(originalPrevBal) : `Rs ${originalPrevBal.toFixed(2)}`;
        if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = formattedPrev;
        el.customerPrevBalance.textContent = formattedPrev;
        el.customerPrevBalance.dataset.rawBalance = originalPrevBal;
        if (originalPrevBal > 0) {
          el.customerPrevBalance.className = 'pos-bal-val font-num text-danger font-bold';
        } else if (originalPrevBal < 0) {
          el.customerPrevBalance.className = 'pos-bal-val font-num text-success font-bold';
        } else {
          el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
        }
      }
      if (el.customerSelect) el.customerSelect.value = targetParty.id;
      if (el.customerName) el.customerName.value = targetParty.name || targetParty.partyTitle || sale.partyTitle || '';
      if (el.customerPhone) el.customerPhone.value = sale.customerPhone || targetParty.phone || targetParty.altPhone || '';
      if (el.customerArea) el.customerArea.value = sale.areaName || targetParty.areaName || targetParty.city || '';

      const ptLower = String(pt.name || '').toLowerCase();
      if (ptLower.includes('wholesale') || ptLower.includes('distributor')) {
        saleState.rateMode = 'wholesale';
        if (el.wholesalePill) el.wholesalePill.classList.add('active-choice');
        if (el.retailPill) el.retailPill.classList.remove('active-choice');
      }
    } else {
      selectSalePartyType(sale.partyTypeId || '');
      saleState.selectedCustomer = null;
      if (el.customerSelect) el.customerSelect.value = '';
      if (el.customerName) el.customerName.value = sale.partyTitle || 'Walk-in Cash Customer';
      if (el.customerPhone) el.customerPhone.value = sale.customerPhone || '';
      if (el.customerArea) el.customerArea.value = sale.areaName || '';
      if (el.customerPrevBalance) {
        if ('value' in el.customerPrevBalance) el.customerPrevBalance.value = 'Rs 0.00';
        el.customerPrevBalance.textContent = 'Rs 0.00';
        el.customerPrevBalance.dataset.rawBalance = 0;
        el.customerPrevBalance.className = 'pos-bal-val font-num text-secondary';
      }
    }

    renderItemsTable();
    updateVoucherTotals();
    updateSlipMeta();

    const entryPage = document.getElementById('saleEntryPage');
    if (entryPage) entryPage.scrollTop = 0;
    if (window.showToast) window.showToast(`Sale Voucher ${sale.voucherNo} loaded for editing`, 'info');
  }

  // ========================================================
  // EVENT BINDINGS
  // ========================================================
  function bindEvents() {
    // Header buttons
    if (el.btnNew) el.btnNew.addEventListener('click', resetVoucher);
    if (el.btnSave) el.btnSave.addEventListener('click', saveSaleVoucher);
    if (el.btnPrint) {
      el.btnPrint.addEventListener('click', async () => {
        // If there are unsaved items in cart, ensure the voucher is saved first!
        if (saleState.items && saleState.items.length > 0 && !saleState.saleId) {
          const currentStatus = el.saleBillStatus?.value || saleState.billStatus || 'Paid';
          if (currentStatus === 'Estimated') {
            // Save estimated bill first so it is recorded in history with voucher number, then print preview opens!
            await executeSaveSale('Estimated');
            return;
          } else {
            // Paid bill confirmation modal
            saveSaleVoucher();
            return;
          }
        }
        openReceiptModal();
      });
    }
    if (el.btnHistory) el.btnHistory.addEventListener('click', openHistoryModal);

    // Quick Status Switcher Tabs for Sales History
    if (el.btnSaleTabFilterAll) {
      el.btnSaleTabFilterAll.addEventListener('click', () => {
        if (el.saleFilterStatus) el.saleFilterStatus.value = '';
        applySalesFilter();
      });
    }
    if (el.btnSaleTabFilterPaid) {
      el.btnSaleTabFilterPaid.addEventListener('click', () => {
        if (el.saleFilterStatus) el.saleFilterStatus.value = 'Paid';
        applySalesFilter();
      });
    }
    if (el.btnSaleTabFilterEstimated) {
      el.btnSaleTabFilterEstimated.addEventListener('click', () => {
        if (el.saleFilterStatus) el.saleFilterStatus.value = 'Estimated';
        applySalesFilter();
      });
    }

    // Quick Filter Buttons for Modal History
    if (el.btnModalHistFilterAll) {
      el.btnModalHistFilterAll.addEventListener('click', () => {
        modalHistFilterStatus = 'all';
        updateModalHistFilterButtons();
        filterAndRenderModalHistory();
      });
    }
    if (el.btnModalHistFilterPaid) {
      el.btnModalHistFilterPaid.addEventListener('click', () => {
        modalHistFilterStatus = 'paid';
        updateModalHistFilterButtons();
        filterAndRenderModalHistory();
      });
    }
    if (el.btnModalHistFilterEstimated) {
      el.btnModalHistFilterEstimated.addEventListener('click', () => {
        modalHistFilterStatus = 'estimated';
        updateModalHistFilterButtons();
        filterAndRenderModalHistory();
      });
    }

    // Modal controls for Add Sale
    if (el.btnOpenAddSaleModal) el.btnOpenAddSaleModal.addEventListener('click', () => openAddSaleModal());
    if (el.btnCloseAddSaleModal) el.btnCloseAddSaleModal.addEventListener('click', closeAddSaleModal);
    if (el.btnCancelAddSaleModal) el.btnCancelAddSaleModal.addEventListener('click', closeAddSaleModal);

    // Filter controls for Sales Master Table
    if (el.saleFilterSearch) el.saleFilterSearch.addEventListener('input', applySalesFilter);
    if (el.saleFilterDate) el.saleFilterDate.addEventListener('change', applySalesFilter);
    if (el.saleFilterStatus) el.saleFilterStatus.addEventListener('change', applySalesFilter);

    // Bill Status selector change
    if (el.saleBillStatus) {
      el.saleBillStatus.addEventListener('change', (e) => {
        saleState.billStatus = e.target.value;
        updateBillStatusSelectStyle(e.target.value);
      });
    }

    // Bill Status Choice Modal Actions
    if (el.btnChoosePaidBill) {
      el.btnChoosePaidBill.addEventListener('click', () => executeSaveSale('Paid'));
    }
    if (el.btnChooseEstimatedBill) {
      el.btnChooseEstimatedBill.addEventListener('click', () => executeSaveSale('Estimated'));
    }
    if (el.btnCloseSaleBillStatusModal) {
      el.btnCloseSaleBillStatusModal.addEventListener('click', closeBillStatusModal);
    }
    if (el.btnCancelSaleBillStatusModal) {
      el.btnCancelSaleBillStatusModal.addEventListener('click', closeBillStatusModal);
    }
    if (el.btnSaleFilterToday) {
      el.btnSaleFilterToday.addEventListener('click', () => {
        if (el.saleFilterDate) {
          el.saleFilterDate.value = new Date().toISOString().split('T')[0];
          applySalesFilter();
        }
      });
    }
    if (el.btnSaleFilterAll) {
      el.btnSaleFilterAll.addEventListener('click', () => {
        if (el.saleFilterDate) {
          el.saleFilterDate.value = '';
          applySalesFilter();
        }
      });
    }
    if (el.saleFilterMode) el.saleFilterMode.addEventListener('change', applySalesFilter);
    if (el.btnSaleResetFilters) el.btnSaleResetFilters.addEventListener('click', resetSalesFilters);

    // Sales History Pagination Navigation Event Listeners
    if (el.btnSalesHistoryPrev) el.btnSalesHistoryPrev.addEventListener('click', () => changeSalesHistoryPage(-1));
    if (el.btnSalesHistoryNext) el.btnSalesHistoryNext.addEventListener('click', () => changeSalesHistoryPage(1));
    if (el.btnSalesTopPrev) el.btnSalesTopPrev.addEventListener('click', () => changeSalesHistoryPage(-1));
    if (el.btnSalesTopNext) el.btnSalesTopNext.addEventListener('click', () => changeSalesHistoryPage(1));
    if (el.salesHistoryPageSize) {
      el.salesHistoryPageSize.addEventListener('change', (e) => {
        const val = e.target.value;
        salesHistoryPagination.pageSize = val === 'all' ? 999999 : (parseInt(val, 10) || 10);
        salesHistoryPagination.currentPage = 1;
        renderSalesMasterTable(salesHistoryPagination.list, false);
      });
    }

    // Party Type Select
    if (el.partyTypeSelect) {
      el.partyTypeSelect.addEventListener('change', (e) => {
        selectSalePartyType(e.target.value);
      });
    }

    // Customer / Party Entity Select
    if (el.customerSelect) {
      el.customerSelect.addEventListener('change', (e) => {
        selectCustomerEntity(e.target.value);
      });
    }

    // Product Code input change / enter
    if (el.itemCode) {
      el.itemCode.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const code = el.itemCode.value.trim().toLowerCase();
          const p = (window.appData?.products || []).find(pr => (pr.code || '').toLowerCase() === code);
          if (p) selectProduct(p);
          else if (window.showToast) window.showToast(`Product code "${code}" not found`, 'warning');
        }
      });
    }

    // Product Dropdown
    if (el.productSelect) {
      el.productSelect.addEventListener('change', () => {
        const id = el.productSelect.value;
        const p = (window.appData?.products || []).find(pr => pr.id === id);
        if (p) selectProduct(p);
      });
    }

    // Find Product Button (F1)
    if (el.btnFindProduct) {
      el.btnFindProduct.addEventListener('click', () => {
        if (window.findProductAPI?.openWindow) {
          window.findProductAPI.openWindow();
        } else if (window.openProductSearchModal) {
          window.openProductSearchModal();
        }
      });
    }

    // Clickable Rate Pills (Wholesale vs Retail Switcher)
    if (el.wholesalePill) {
      el.wholesalePill.addEventListener('click', () => applyRateChoice('wholesale'));
    }
    if (el.retailPill) {
      el.retailPill.addEventListener('click', () => applyRateChoice('retail'));
    }

    // Quantity & Pricing Input Listeners
    if (el.packQty) el.packQty.addEventListener('input', updateLineCalculations);
    if (el.unitQty) el.unitQty.addEventListener('input', updateLineCalculations);
    if (el.packSize) el.packSize.addEventListener('input', updateLineCalculations);
    if (el.salePrice) el.salePrice.addEventListener('input', updateLineCalculations);
    if (el.discountPercent) el.discountPercent.addEventListener('input', updateLineCalculations);

    // Add Item button & Enter key
    if (el.btnAddItem) el.btnAddItem.addEventListener('click', addCurrentItem);
    if (el.salePrice) {
      el.salePrice.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addCurrentItem();
        }
      });
    }

    // Voucher Discount & Paid amount (Bidirectional sync between % and Rs)
    let lastDiscEditSource = 'amount';

    if (el.specialDiscountPercent) {
      el.specialDiscountPercent.addEventListener('input', () => {
        lastDiscEditSource = 'percent';
        const pct = Math.max(0, Math.min(100, Number(el.specialDiscountPercent.value) || 0));
        applySpecialDiscountToCart(pct, false, 'percent');
      });
    }

    if (el.specialDiscount) {
      el.specialDiscount.addEventListener('input', () => {
        lastDiscEditSource = 'amount';
        let catalogGross = 0;
        (saleState.items || []).forEach(it => {
          const isWp = it.rateType === 'wholesale';
          const listP = Number(it.listPrice || (isWp ? (it.wholesalePrice || it.retailPrice) : (it.retailPrice || it.wholesalePrice)) || it.salePrice || 0);
          catalogGross += (listP * Number(it.totalQty || 1));
        });
        const discAmt = Number(el.specialDiscount.value) || 0;
        const pct = catalogGross > 0 ? Math.min(100, Math.max(0, (discAmt / catalogGross) * 100)) : 0;
        if (el.specialDiscountPercent) el.specialDiscountPercent.value = Number(pct.toFixed(2));
        applySpecialDiscountToCart(pct, false, 'amount');
      });
    }

    if (el.paidAmount) {
      el.paidAmount.addEventListener('input', () => {
        el.paidAmount.dataset.userEdited = 'true';
        updateVoucherTotals();
      });
      el.paidAmount.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveSaleVoucher();
        }
      });
    }

    // Receipt Modal Close & Print Studio Events
    if (el.btnCloseReceipt) {
      el.btnCloseReceipt.addEventListener('click', () => {
        if (el.modalReceipt) el.modalReceipt.classList.add('hidden');
      });
    }
    if (el.btnDoPrintReceipt) {
      el.btnDoPrintReceipt.addEventListener('click', () => {
        doPrintSaleBill();
      });
    }
    if (el.tplButtons && el.tplButtons.length > 0) {
      el.tplButtons.forEach(btn => {
        btn.addEventListener('click', () => {
          const tpl = btn.dataset.tpl;
          setSalePrintTemplate(tpl);
        });
      });
    }
    if (el.thermalWidthSelect) {
      el.thermalWidthSelect.addEventListener('change', (e) => {
        salePrintStudioState.paperWidth = e.target.value;
        try {
          localStorage.setItem('sale_thermal_width', e.target.value);
        } catch (_) {}
        renderSalePrintStudioPreview();
      });
    }
    if (el.chkIncludePrevBill) {
      el.chkIncludePrevBill.addEventListener('change', (e) => {
        const isChecked = e.target.checked;
        salePrintStudioState.includePrevBill = isChecked;
        if (el.prevBillInputWrap) {
          el.prevBillInputWrap.style.display = isChecked ? 'inline-flex' : 'none';
        }
        if (isChecked && el.inpPrevBillAmount) {
          if (!Number(el.inpPrevBillAmount.value) && salePrintStudioState.prevBillAmount > 0) {
            el.inpPrevBillAmount.value = salePrintStudioState.prevBillAmount;
          } else {
            salePrintStudioState.prevBillAmount = Number(el.inpPrevBillAmount.value || 0);
          }
          el.inpPrevBillAmount.focus();
        }
        renderSalePrintStudioPreview();
      });
    }
    if (el.inpPrevBillAmount) {
      el.inpPrevBillAmount.addEventListener('input', (e) => {
        salePrintStudioState.prevBillAmount = Number(e.target.value || 0);
        renderSalePrintStudioPreview();
      });
    }
    if (el.chkIncludeNote) {
      el.chkIncludeNote.addEventListener('change', (e) => {
        const isChecked = e.target.checked;
        salePrintStudioState.includeNote = isChecked;
        if (el.printNoteInputWrap) {
          el.printNoteInputWrap.style.display = isChecked ? 'inline-flex' : 'none';
        }
        if (isChecked && el.inpPrintNote) {
          el.inpPrintNote.focus();
        }
        renderSalePrintStudioPreview();
      });
    }
    if (el.inpPrintNote) {
      el.inpPrintNote.addEventListener('input', (e) => {
        const val = e.target.value;
        if (salePrintStudioState.s) {
          salePrintStudioState.s.description = val;
        }
        if (el.remarksInput && !salePrintStudioState.s?.id) {
          el.remarksInput.value = val;
        }
        renderSalePrintStudioPreview();
      });
    }

    // History Modal Close & Search
    if (el.btnCloseHistory) {
      el.btnCloseHistory.addEventListener('click', () => {
        if (el.modalHistory) el.modalHistory.classList.add('hidden');
      });
    }
    if (el.historySearchInput) {
      el.historySearchInput.addEventListener('input', () => {
        filterAndRenderModalHistory();
      });
    }

    // Connect with Find Product Window callback
    if (window.findProductAPI?.onProductSelected) {
      window.findProductAPI.onProductSelected((product) => {
        const purView = document.getElementById('viewPurchase');
        const isPur = (window.currentSubTab === 'purchase') || (purView && (purView.classList.contains('active') || (purView.offsetParent !== null && getComputedStyle(purView).display !== 'none')));
        if (isPur) {
          return; // NEVER steal products when Purchase Voucher is active!
        }

        const salesView = document.getElementById('salesView');
        const isSaleActive = (salesView && salesView.classList.contains('active')) || (window.currentTab === 'sale');

        const isModalOpen = (
          (document.getElementById('modalEstimate') && !document.getElementById('modalEstimate').classList.contains('hidden')) ||
          (document.getElementById('modalClosing') && !document.getElementById('modalClosing').classList.contains('hidden')) ||
          (document.getElementById('modalClaims') && !document.getElementById('modalClaims').classList.contains('hidden')) ||
          (document.getElementById('modalExpenses') && !document.getElementById('modalExpenses').classList.contains('hidden'))
        );

        if (!isSaleActive || isModalOpen) {
          return;
        }

        const chosenQty = Math.max(1, parseInt(product._chosenQty, 10) || 1);
        if (currentSaleSubTab === 'return') {
          addReturnProductToCart(product, chosenQty);
          selectReturnProduct(product, false);
        } else {
          const rateMode = product._chosenRateType || saleState.rateMode || 'retail';
          addProductToCart(product, chosenQty, rateMode, true);
          selectProduct(product, false);
        }
      });
    }
  }

  // ========================================================
  // SUB-TAB NAVIGATION (SALE VOUCHER vs SALE RETURN)
  // ========================================================
  let currentSaleSubTab = 'voucher';
  const navTabs = {};

  function initSubTabs() {
    navTabs.btnVoucher = document.getElementById('saleSubTabBtnVoucher');
    navTabs.btnReturn = document.getElementById('saleSubTabBtnReturn');
    navTabs.btnHistory = document.getElementById('saleSubTabBtnHistory');
    navTabs.panelVoucher = document.getElementById('subviewSaleVoucher');
    navTabs.panelReturn = document.getElementById('subviewSaleReturn');
    navTabs.panelHistory = document.getElementById('subviewSaleHistory');

    if (navTabs.btnVoucher) {
      navTabs.btnVoucher.addEventListener('click', () => switchSaleSubTab('voucher'));
    }
    if (navTabs.btnReturn) {
      navTabs.btnReturn.addEventListener('click', () => switchSaleSubTab('return'));
    }
    if (navTabs.btnHistory) {
      navTabs.btnHistory.addEventListener('click', () => switchSaleSubTab('history'));
    }
  }

  function switchSaleSubTab(tab) {
    currentSaleSubTab = tab;
    if (navTabs.btnVoucher) navTabs.btnVoucher.classList.toggle('active', tab === 'voucher');
    if (navTabs.btnReturn) navTabs.btnReturn.classList.toggle('active', tab === 'return');
    if (navTabs.btnHistory) navTabs.btnHistory.classList.toggle('active', tab === 'history');

    if (navTabs.panelVoucher) {
      if (tab === 'voucher') {
        navTabs.panelVoucher.classList.remove('hidden');
        navTabs.panelVoucher.classList.add('active');
        populateCustomers();
        populateProductDropdown();
        if (!saleState.voucherNo) loadNextVoucherNo();
        loadAndRenderSalesTable();
      } else {
        navTabs.panelVoucher.classList.add('hidden');
        navTabs.panelVoucher.classList.remove('active');
      }
    }

    if (navTabs.panelReturn) {
      if (tab === 'return') {
        navTabs.panelReturn.classList.remove('hidden');
        navTabs.panelReturn.classList.add('active');
        onActivateReturn();
        loadAndRenderReturnsTable();
      } else {
        navTabs.panelReturn.classList.add('hidden');
        navTabs.panelReturn.classList.remove('active');
      }
    }

    if (navTabs.panelHistory) {
      if (tab === 'history') {
        navTabs.panelHistory.classList.remove('hidden');
        navTabs.panelHistory.classList.add('active');
        loadAndRenderSalesTable();
      } else {
        navTabs.panelHistory.classList.add('hidden');
        navTabs.panelHistory.classList.remove('active');
      }
    }
  }

  // ========================================================
  // SALE RETURN MODULE (RETURN VOUCHER & STOCK RESTORATION)
  // ========================================================
  let returnState = {
    returnId: null,
    returnNo: '',
    items: [],
    selectedProduct: null,
    selectedCustomer: null,
    returnsList: [],
    slipCurrentPage: 1,
    slipPageSize: 10
  };

  const retEl = {};

  function initReturnElements() {
    retEl.btnNew = document.getElementById('btnReturnNew');
    retEl.btnSave = document.getElementById('btnReturnSave');
    retEl.btnPrint = document.getElementById('btnReturnPrint');
    retEl.btnHistory = document.getElementById('btnReturnHistory');

    retEl.entryDate = document.getElementById('returnEntryDate');
    retEl.voucherNo = document.getElementById('returnVoucherNo');
    retEl.originalBillRef = document.getElementById('returnOriginalBillRef');
    retEl.partyTypeSelect = document.getElementById('returnPartyTypeSelect');
    retEl.customerSelect = document.getElementById('returnCustomerSelect');
    retEl.refundMode = document.getElementById('returnRefundMode');

    retEl.customerPhone = document.getElementById('returnCustomerPhone');
    retEl.customerArea = document.getElementById('returnCustomerArea');
    retEl.customerPrevBalance = document.getElementById('returnCustomerPrevBalance');
    retEl.returnReason = document.getElementById('returnReason');
    retEl.description = document.getElementById('returnDescription');

    retEl.itemCode = document.getElementById('returnItemCode');
    retEl.btnFindProduct = document.getElementById('btnReturnFindProduct');
    retEl.productSelect = document.getElementById('returnProductSelect');
    retEl.productSearchInput = document.getElementById('returnProductSearchInput');
    retEl.productDropdownList = document.getElementById('returnProductDropdownList');
    retEl.packSize = document.getElementById('returnPackSize');
    retEl.packQty = document.getElementById('returnPackQty');
    retEl.unitQty = document.getElementById('returnUnitQty');
    retEl.totalQty = document.getElementById('returnTotalQty');
    retEl.availableStock = document.getElementById('returnAvailableStock');
    retEl.itemCondition = document.getElementById('returnItemCondition');

    retEl.costPill = document.getElementById('returnCostPill');
    retEl.wholesalePill = document.getElementById('returnWholesalePill');
    retEl.retailPill = document.getElementById('returnRetailPill');
    retEl.rateInput = document.getElementById('returnRateInput');
    retEl.lineAmount = document.getElementById('returnLineAmount');
    retEl.btnAddItem = document.getElementById('btnReturnAddItem');

    retEl.itemsTableBody = document.getElementById('returnItemsTableBody');
    retEl.emptyTableState = document.getElementById('returnItemsEmptyState');

    retEl.totalItemsCount = document.getElementById('returnTotalItemsCount');
    retEl.totalPiecesCount = document.getElementById('returnTotalPiecesCount');
    retEl.grossRefund = document.getElementById('returnGrossRefund');
    retEl.summaryPrevBal = document.getElementById('returnSummaryPrevBal');
    retEl.summaryDeduction = document.getElementById('returnSummaryDeduction');
    retEl.summaryNewBal = document.getElementById('returnSummaryNewBal');

    retEl.modalReceipt = document.getElementById('modalReturnReceipt');
    retEl.receiptArea = document.getElementById('thermalReturnReceiptPrintArea');
    retEl.btnCloseReceipt = document.getElementById('btnCloseReturnReceipt');
    retEl.btnDoPrintReceipt = document.getElementById('btnDoPrintReturnReceipt');
    retEl.tplButtons = retEl.modalReceipt ? retEl.modalReceipt.querySelectorAll('.return-tpl-btn') : null;
    retEl.thermalWidthBox = document.getElementById('returnThermalWidthBox');
    retEl.thermalWidthSelect = document.getElementById('returnThermalWidthSelect');
    retEl.printStudioBadge = document.getElementById('returnPrintStudioBadge');

    retEl.modalHistory = document.getElementById('modalReturnHistory');
    retEl.historyTableBody = document.getElementById('returnHistoryTableBody');
    retEl.btnCloseHistory = document.getElementById('btnCloseReturnHistory');
    retEl.historySearchInput = document.getElementById('returnHistorySearchInput');

    // Modal: Add Sale Return (Clean Form Popup)
    retEl.modalAddReturn = document.getElementById('modalAddSaleReturn');
    retEl.btnOpenAddReturnModal = document.getElementById('btnOpenAddReturnModal');
    retEl.btnCloseAddReturnModal = document.getElementById('btnCloseAddReturnModal');
    retEl.btnCancelAddReturnModal = document.getElementById('btnCancelAddReturnModal');
    retEl.modalReturnVoucherNoDisplay = document.getElementById('modalReturnVoucherNoDisplay');

    // Return Master Table & Filter Elements
    retEl.returnFilterSearch = document.getElementById('returnFilterSearch');
    retEl.returnFilterDate = document.getElementById('returnFilterDate');
    retEl.btnReturnFilterToday = document.getElementById('btnReturnFilterToday');
    retEl.btnReturnFilterAll = document.getElementById('btnReturnFilterAll');
    retEl.returnFilterMode = document.getElementById('returnFilterMode');
    retEl.btnReturnResetFilters = document.getElementById('btnReturnResetFilters');
    retEl.returnResultsCounter = document.getElementById('returnResultsCounter');
    retEl.returnsMasterTableBody = document.getElementById('returnsMasterTableBody');
    retEl.returnsEmptyState = document.getElementById('returnsEmptyState');

    if (window.setupSearchableProductDropdown && retEl.productSearchInput && retEl.productDropdownList) {
      window.setupSearchableProductDropdown({
        inputEl: retEl.productSearchInput,
        dropdownEl: retEl.productDropdownList,
        codeEl: retEl.itemCode,
        selectEl: retEl.productSelect,
        onSelect: (prod) => selectReturnProduct(prod),
        nextFocusEl: () => retEl.unitQty
      });
    }
  }

  async function loadNextReturnNo() {
    try {
      if (window.salesReturnAPI?.getNextReturnNo) {
        const no = await window.salesReturnAPI.getNextReturnNo();
        if (no && retEl.voucherNo) {
          retEl.voucherNo.value = no;
          returnState.returnNo = no;
        }
        if (no && retEl.modalReturnVoucherNoDisplay) {
          retEl.modalReturnVoucherNoDisplay.textContent = no;
        }
      }
    } catch (err) {
      console.warn('Failed to load next return no:', err);
    }
  }

  async function populateReturnCustomers() {
    if (!retEl.customerSelect) return;
    try {
      let parties = [];
      if (sharedAllParties && sharedAllParties.length > 0) {
        parties = sharedAllParties;
      } else if (window.generalInfoAPI?.getParties) {
        parties = (await window.generalInfoAPI.getParties()) || [];
        sharedAllParties = parties;
      } else if (window.appData?.parties) {
        parties = window.appData.parties;
      }

      retEl.customerSelect.innerHTML = '<option value="">Walk-in Customer</option>';
      (parties || []).forEach(c => {
        const pName = c.name || c.partyTitle || c.title;
        if (!pName) return;
        const pDetail = [c.city || c.areaName, c.phone].filter(Boolean).join(' • ');
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = pDetail ? `${pName} (${pDetail})` : pName;
        opt.dataset.party = JSON.stringify(c);
        retEl.customerSelect.appendChild(opt);
      });
    } catch (e) {
      console.error('Failed to populate return customers:', e);
    }
  }

  function selectReturnCustomer(partyId) {
    const custName = document.getElementById('returnCustomerName');
    const custPhone = document.getElementById('returnCustomerPhone');
    const custArea = document.getElementById('returnCustomerArea');
    const prevBal = document.getElementById('returnCustomerPrevBalance');

    if (!partyId) {
      returnState.selectedCustomer = null;
      if (retEl.customerSelect && retEl.customerSelect.value !== '') retEl.customerSelect.value = '';
      if (custName) custName.value = 'Walk-in Customer';
      if (custPhone) { custPhone.value = ''; custPhone.textContent = '-'; }
      if (custArea) { custArea.value = ''; custArea.textContent = '-'; }
      if (prevBal) {
        prevBal.textContent = 'Rs 0.00';
        prevBal.dataset.rawBalance = 0;
      }
      updateReturnTotals();
      updateReturnSlipMeta();
      return;
    }

    let c = null;
    const opt = retEl.customerSelect?.querySelector(`option[value="${partyId}"]`);
    if (opt && opt.dataset.party) {
      try {
        c = JSON.parse(opt.dataset.party);
      } catch (err) {
        console.error('Error parsing party data:', err);
      }
    }
    if (!c) {
      const parties = (sharedAllParties && sharedAllParties.length > 0) ? sharedAllParties : (window.appData?.parties || []);
      c = parties.find(p => String(p.id) === String(partyId));
    }

    if (c) {
      returnState.selectedCustomer = c;

      // Auto-select corresponding Party Type if set
      if (retEl.partyTypeSelect && c.partyTypeId) {
        retEl.partyTypeSelect.value = c.partyTypeId;
      }

      const partyName = c.name || c.partyTitle || c.title || '';
      if (custName) custName.value = partyName;
      if (custPhone) { custPhone.value = c.phone || ''; custPhone.textContent = c.phone || ''; }
      if (custArea) { custArea.value = c.areaName || c.city || ''; custArea.textContent = c.areaName || c.city || ''; }
      const bal = Number(c.currentBalance !== undefined ? c.currentBalance : (c.openingBalance || 0));
      if (prevBal) {
        prevBal.textContent = `Rs ${bal.toFixed(2)}`;
        prevBal.dataset.rawBalance = bal;
      }
      updateReturnTotals();
      updateReturnSlipMeta();
    }
  }

  function populateReturnProducts() {
    if (!retEl.productSelect) return;
    const prods = window.appData?.products || [];
    retEl.productSelect.innerHTML = '<option value="">Choose Product</option>';
    prods.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id || p.code;
      opt.textContent = `${p.code} - ${p.titleEng} (Stock: ${p.stockQty || 0})`;
      opt.dataset.product = JSON.stringify(p);
      retEl.productSelect.appendChild(opt);
    });
  }

  function selectReturnProduct(product, shouldFocus = true) {
    if (!product) return;
    returnState.selectedProduct = product;

    if (retEl.itemCode) retEl.itemCode.value = product.code || '';
    if (retEl.productSelect) {
      retEl.productSelect.value = product.id || product.code;
    }
    if (retEl.productSearchInput) {
      retEl.productSearchInput.value = product.titleEng || product.title || product.productTitle || product.name || '';
    }
    if (retEl.packSize) retEl.packSize.value = product.packSize || 1;
    if (retEl.packQty) retEl.packQty.value = 0;
    if (retEl.unitQty) retEl.unitQty.value = 1;

    // Rate reference pills
    if (retEl.costPill) retEl.costPill.textContent = `Cost: Rs ${Number(product.purchasePrice || 0).toFixed(2)}`;
    if (retEl.wholesalePill) retEl.wholesalePill.textContent = `Wholesale: Rs ${Number(product.wholesalePrice || 0).toFixed(2)}`;
    if (retEl.retailPill) retEl.retailPill.textContent = `Retail: Rs ${Number(product.retailPrice || 0).toFixed(2)}`;

    // Default return rate to retail or wholesale
    const defaultRate = Number(product.retailPrice || product.wholesalePrice || 0);
    if (retEl.rateInput) retEl.rateInput.value = defaultRate.toFixed(2);

    // Current in-stock
    if (retEl.availableStock) {
      retEl.availableStock.textContent = `${product.stockQty || 0} pcs`;
    }

    updateReturnLineCalculations();
    if (shouldFocus) {
      setTimeout(() => retEl.unitQty?.focus(), 50);
    }
  }

  function updateReturnLineCalculations() {
    const packSize = Number(retEl.packSize?.value) || 1;
    const pQty = Number(retEl.packQty?.value) || 0;
    const uQty = Number(retEl.unitQty?.value) || 0;
    const totalQty = (pQty * packSize) + uQty;

    if (retEl.totalQty) retEl.totalQty.value = totalQty;

    const rate = Number(retEl.rateInput?.value) || 0;
    const lineAmt = totalQty * rate;

    if (retEl.lineAmount) retEl.lineAmount.value = lineAmt.toFixed(2);
  }

  function addCurrentReturnItem() {
    const p = returnState.selectedProduct;
    if (!p) {
      if (window.showToast) window.showToast('Please select a product first', 'warning');
      return;
    }

    const packSize = Number(retEl.packSize?.value) || 1;
    const packQty = Number(retEl.packQty?.value) || 0;
    const unitQty = Number(retEl.unitQty?.value) || 0;
    const totalQty = (packQty * packSize) + unitQty;

    if (totalQty <= 0) {
      if (window.showToast) window.showToast('Return quantity must be greater than 0', 'warning');
      return;
    }

    const baseReturnRate = Number(retEl.rateInput?.value) || 0;
    const specPctInput = document.getElementById('returnSpecialDiscountPercent');
    const activeDiscPct = Math.max(0, Math.min(100, Number(specPctInput?.value) || 0));
    const effectiveReturnRate = activeDiscPct > 0 
      ? Math.max(0, Math.round((baseReturnRate - (baseReturnRate * (activeDiscPct / 100))) * 100) / 100)
      : baseReturnRate;
    const lineDiscAmt = Math.round(((baseReturnRate - effectiveReturnRate) * totalQty) * 100) / 100;
    const lineAmt = Math.round((totalQty * effectiveReturnRate) * 100) / 100;
    const condition = retEl.itemCondition?.value || 'Good';

    // Check if item already exists in return list
    const existingIdx = returnState.items.findIndex(it => isSameCartProduct(it, p));
    if (existingIdx !== -1) {
      const it = returnState.items[existingIdx];
      it.packQty += packQty;
      it.unitQty += unitQty;
      it.totalQty += totalQty;
      it.listPrice = baseReturnRate;
      it.returnRate = effectiveReturnRate;
      it.discountType = 'percent';
      it.discountValue = activeDiscPct;
      it.discountPercent = activeDiscPct;
      it.discountAmount = Math.round(((baseReturnRate - effectiveReturnRate) * it.totalQty) * 100) / 100;
      it.netAmount = Math.round((effectiveReturnRate * it.totalQty) * 100) / 100;
      it.condition = condition;
    } else {
      returnState.items.push({
        productId: p.id || '',
        productCode: p.code || '',
        productTitle: p.titleEng || p.title || p.productTitle || p.name || 'Untitled',
        condition,
        packSize,
        packQty,
        unitQty,
        totalQty,
        listPrice: baseReturnRate,
        discountType: 'percent',
        discountValue: activeDiscPct,
        discountPercent: activeDiscPct,
        discountAmount: lineDiscAmt,
        returnRate: effectiveReturnRate,
        netAmount: lineAmt
      });
    }

    const pageSize = returnState.slipPageSize || 10;
    returnState.slipCurrentPage = Math.ceil(returnState.items.length / pageSize) || 1;

    syncReturnSpecialDiscountInputsFromCart();
    renderReturnItemsTable();
    updateReturnTotals();
    updateReturnSlipMeta();

    // Reset item entry fields
    returnState.selectedProduct = null;
    if (retEl.itemCode) retEl.itemCode.value = '';
    if (retEl.productSelect) retEl.productSelect.value = '';
    if (retEl.productSearchInput) retEl.productSearchInput.value = '';
    if (retEl.packQty) retEl.packQty.value = 0;
    if (retEl.unitQty) retEl.unitQty.value = 0;
    if (retEl.totalQty) retEl.totalQty.value = 0;
    if (retEl.rateInput) retEl.rateInput.value = '0.00';
    if (retEl.lineAmount) retEl.lineAmount.value = '0.00';
    if (retEl.availableStock) retEl.availableStock.textContent = '0 pcs';

    setTimeout(() => retEl.itemCode?.focus(), 50);
  }

  // ========================================================
  // RETURN POS CATALOG & SLIP WORKFLOW (IDENTICAL TO SALE VOUCHER)
  // ========================================================
  const posReturnCatalogState = {
    searchQuery: '',
    selectedCategory: '',
    stockFilter: 'all',
    defaultRateMode: 'retail',
    rowRates: {},
    rowQtys: {},
    currentPage: 1,
    pageSize: 10
  };

  function getFilteredReturnProducts() {
    let prods = window.appData?.products || [];
    if (posReturnCatalogState.selectedCategory) {
      prods = prods.filter(p => String(p.categoryId) === String(posReturnCatalogState.selectedCategory));
    }
    if (posReturnCatalogState.stockFilter === 'instock') {
      prods = prods.filter(p => Number(p.stockQty) > 0);
    }
    if (posReturnCatalogState.searchQuery) {
      const q = posReturnCatalogState.searchQuery;
      prods = prods.filter(p => {
        const title = (p.titleEng || '').toLowerCase();
        const code = (p.code || '').toLowerCase();
        const barcode = (p.barcode || '').toLowerCase();
        return title.includes(q) || code.includes(q) || barcode.includes(q);
      });
    }
    return prods;
  }

  function renderReturnPosProductCatalog() {
    const tbody = document.getElementById('returnPosProductsTableBody');
    const emptyEl = document.getElementById('returnPosProductsEmpty');
    const countText = document.getElementById('returnPosProductsCountText');
    if (!tbody) return;

    const prods = getFilteredReturnProducts();
    const totalCount = (window.appData?.products || []).length;

    if (countText) {
      if (prods.length === totalCount) {
        countText.textContent = `Showing all ${totalCount} products`;
      } else {
        countText.textContent = `Filtered ${prods.length} of ${totalCount} products`;
      }
    }

    if (prods.length === 0) {
      tbody.innerHTML = '';
      if (emptyEl) emptyEl.classList.remove('hidden');
      const pag = document.getElementById('returnPosCatalogPagination');
      if (pag) pag.innerHTML = '';
      return;
    }
    if (emptyEl) emptyEl.classList.add('hidden');

    const pageSize = posReturnCatalogState.pageSize || 10;
    const totalPages = Math.max(1, Math.ceil(prods.length / pageSize));
    if (posReturnCatalogState.currentPage > totalPages) {
      posReturnCatalogState.currentPage = totalPages;
    }
    if (posReturnCatalogState.currentPage < 1) {
      posReturnCatalogState.currentPage = 1;
    }

    const startIdx = (posReturnCatalogState.currentPage - 1) * pageSize;
    const endIdx = startIdx + pageSize;
    const displaySlice = prods.slice(startIdx, endIdx);

    const catMap = {};
    (window.appData?.product_categories || []).forEach(c => {
      catMap[c.id] = c.categoryName || c.name;
    });

    let html = '';
    displaySlice.forEach(p => {
      const pId = p.id;
      const stock = Number(p.stockQty || 0);
      const unit = p.unitName || 'pcs';
      let stockClass = 'stock-in';
      let stockText = `${stock} ${unit}`;
      if (stock <= 0) {
        stockClass = 'stock-out';
        stockText = `0 ${unit}`;
      } else if (stock <= 10) {
        stockClass = 'stock-low';
        stockText = `${stock} ${unit}`;
      }

      const rp = Number(p.retailPrice || 0);
      const wp = Number(p.wholesalePrice || 0);

      const chosenMode = posReturnCatalogState.rowRates[pId] || posReturnCatalogState.defaultRateMode || 'retail';
      const isRetail = chosenMode === 'retail';
      const isWholesale = chosenMode === 'wholesale';

      const currentQty = posReturnCatalogState.rowQtys[pId] || 1;
      const catName = p.categoryName || catMap[p.categoryId] || 'General';

      html += `
        <tr class="pos-catalog-row" data-product-id="${pId}">
          <td class="col-code font-num" style="text-align: center;">
            <span class="pos-code-clean">${window.escapeHtml(p.code || '-')}</span>
          </td>
          <td class="col-name" style="text-align: left;">
            <div class="pos-prod-name" title="${window.escapeHtml(p.titleEng || '')}">${window.escapeHtml(p.titleEng || '')}</div>
          </td>
          <td class="col-cat" style="text-align: left;">
            <span class="pos-cat-clean">${window.escapeHtml(catName)}</span>
          </td>
          <td class="col-stock" style="text-align: center;">
            <span class="pos-stock-clean ${stockClass}">${stockText}</span>
          </td>
          <td class="col-retail font-num" style="text-align: center;">
            <button type="button" class="pos-rate-btn-clean pos-rp-btn ${isRetail ? 'selected return-selected' : ''}"
              onclick="window.SalesModule.setReturnRowRate('${pId}', 'retail')"
              title="Select Retail Rate">
              ${isRetail ? '<span class="rate-dot">●</span> ' : ''}Rs ${rp.toLocaleString()}
            </button>
          </td>
          <td class="col-wholesale font-num" style="text-align: center;">
            <button type="button" class="pos-rate-btn-clean pos-wp-btn ${isWholesale ? 'selected return-selected' : ''}"
              onclick="window.SalesModule.setReturnRowRate('${pId}', 'wholesale')"
              title="Select Wholesale Rate">
              ${isWholesale ? '<span class="rate-dot">●</span> ' : ''}Rs ${wp.toLocaleString()}
            </button>
          </td>
          <td class="col-qty" style="text-align: center;">
            <div class="pos-qty-stepper-clean">
              <button type="button" class="pos-qty-btn-clean" onclick="window.SalesModule.stepReturnInputQty('${pId}', -1)">−</button>
              <input type="number" id="return-pos-qty-${pId}" class="pos-qty-input-clean font-num font-bold" min="1" value="${currentQty}">
              <button type="button" class="pos-qty-btn-clean" onclick="window.SalesModule.stepReturnInputQty('${pId}', 1)">+</button>
            </div>
          </td>
          <td class="col-action" style="text-align: center;">
            <button type="button" class="pos-btn-return-clean" onclick="window.SalesModule.handleReturnAddClick('${pId}')" title="Add to Return Slip">
              + Return
            </button>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html;

    renderCatalogPagination(
      'returnPosCatalogPagination',
      posReturnCatalogState.currentPage,
      totalPages,
      prods.length,
      pageSize,
      (newPage) => {
        posReturnCatalogState.currentPage = newPage;
        renderReturnPosProductCatalog();
      }
    );
  }

  function addReturnProductToCart(productId, qtyToAdd = 1) {
    const products = window.appData?.products || [];
    let p = (typeof productId === 'object' && productId !== null)
      ? productId
      : products.find(item => String(item.id) === String(productId) || String(item.code) === String(productId) || String(item.barcode) === String(productId));
    if (!p && typeof productId === 'object') p = productId;
    if (!p) {
      if (window.showToast) window.showToast('Product not found in inventory', 'warning');
      return;
    }

    const pId = p.id || p.code;
    const rateMode = p._chosenRateType || posReturnCatalogState.rowRates[pId] || posReturnCatalogState.defaultRateMode || 'retail';
    const baseRate = rateMode === 'wholesale'
      ? (Number(p.wholesalePrice) || Number(p.retailPrice) || 0)
      : (Number(p.retailPrice) || Number(p.wholesalePrice) || 0);

    const qty = Math.max(1, Number(qtyToAdd) || 1);
    const specPctInput = document.getElementById('returnSpecialDiscountPercent');
    const activeDiscPct = Math.max(0, Math.min(100, Number(specPctInput?.value) || 0));
    const effectiveRate = activeDiscPct > 0
      ? Math.max(0, Math.round((baseRate - (baseRate * (activeDiscPct / 100))) * 100) / 100)
      : baseRate;
    const lineDiscAmt = Math.round(((baseRate - effectiveRate) * qty) * 100) / 100;
    const lineNet = Math.round((qty * effectiveRate) * 100) / 100;

    const existingIdx = returnState.items.findIndex(it => isSameCartProduct(it, p));
    const pageSize = returnState.slipPageSize || 10;
    if (existingIdx !== -1) {
      const it = returnState.items[existingIdx];
      it.totalQty += qty;
      it.unitQty = (Number(it.unitQty) || 0) + qty;
      it.listPrice = baseRate;
      it.returnRate = effectiveRate;
      it.discountType = 'percent';
      it.discountValue = activeDiscPct;
      it.discountPercent = activeDiscPct;
      it.discountAmount = Math.round(((baseRate - effectiveRate) * it.totalQty) * 100) / 100;
      it.netAmount = Math.round((it.totalQty * effectiveRate) * 100) / 100;
      returnState.slipCurrentPage = Math.floor(existingIdx / pageSize) + 1;
    } else {
      returnState.items.push({
        productId: p.id || '',
        productCode: p.code || '',
        productTitle: p.titleEng || p.title || p.productTitle || p.name || 'Untitled',
        packSize: Number(p.packSize) || 1,
        packQty: 0,
        unitQty: qty,
        totalQty: qty,
        listPrice: baseRate,
        discountType: 'percent',
        discountValue: activeDiscPct,
        discountPercent: activeDiscPct,
        discountAmount: lineDiscAmt,
        returnRate: effectiveRate,
        netAmount: lineNet,
        condition: 'Good'
      });
      returnState.slipCurrentPage = Math.ceil(returnState.items.length / pageSize) || 1;
    }

    const row = document.querySelector(`tr[data-product-id="${pId}"]`);
    if (row) {
      const btn = row.querySelector('.pos-btn-return-clean, .pos-btn-return-cart');
      if (btn) {
        btn.classList.add('added-flash');
        setTimeout(() => btn.classList.remove('added-flash'), 250);
      }
    }

    syncReturnSpecialDiscountInputsFromCart();
    renderReturnItemsTable();
    updateReturnTotals();
    updateReturnSlipMeta();
    if (window.showToast) {
      window.showToast(`Added ${p.titleEng || p.title || p.code || 'item'} to return`, 'info');
    }
  }

  function adjustReturnCartItemQty(idx, delta) {
    if (!returnState.items[idx]) return;
    const it = returnState.items[idx];
    const current = Number(it.totalQty) || 1;
    const next = current + delta;
    if (next <= 0) {
      removeReturnItem(idx);
    } else {
      it.totalQty = next;
      const listP = Number(it.listPrice || it.returnRate || 0);
      it.discountAmount = Math.round(((listP - Number(it.returnRate || 0)) * next) * 100) / 100;
      it.netAmount = Math.round((next * Number(it.returnRate || 0)) * 100) / 100;
      syncReturnSpecialDiscountInputsFromCart();
      renderReturnItemsTable();
      updateReturnTotals();
      updateReturnSlipMeta();
    }
  }

  function showReturnPosRightView(view) {
    updateReturnRightPanelVisibility();
    renderReturnItemsTable();
    updateReturnTotals();
  }

  function updateReturnRightPanelVisibility() {
    const rightPanel = document.getElementById('returnPosRightPanel');
    if (rightPanel) {
      rightPanel.classList.remove('hidden');
    }
  }

  function updateReturnSlipMeta() {
    const custInput = document.getElementById('returnCustomerName');
    const typedName = custInput?.value?.trim();
    const cust = returnState.selectedCustomer;
    const displayName = typedName || (cust ? (cust.name || cust.partyTitle || cust.title) : 'Walk-in Customer');

    const slipCust = document.getElementById('returnSlipCustomerDisplay');
    if (slipCust) slipCust.textContent = displayName;

    const vNo = retEl.voucherNo?.value || returnState.returnNo || 'SR-0001';
    const slipVoucherNo = document.getElementById('returnSlipVoucherNoDisplay');
    if (slipVoucherNo) slipVoucherNo.textContent = vNo;

    const barcodeMeta = document.getElementById('returnSlipBarcodeMeta');
    if (barcodeMeta) barcodeMeta.textContent = `* ${vNo} *`;

    const dateInput = document.getElementById('returnEntryDate');
    const dateDisplay = document.getElementById('returnSlipDateDisplay');
    if (dateDisplay) {
      const raw = dateInput?.value;
      dateDisplay.textContent = raw ? new Date(raw).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB');
    }

    const modeSelect = document.getElementById('returnRefundMode');
    const modeDisplay = document.getElementById('returnSlipModeDisplay');
    if (modeDisplay) {
      const mode = modeSelect?.value || 'Credit';
      modeDisplay.textContent = mode === 'Cash' ? 'Cash Refund' : 'Credit Ledger';
      modeDisplay.style.color = mode === 'Cash' ? '#16a34a' : '#dc2626';
    }

    const refInput = document.getElementById('returnOriginalBillRef');
    const refDisplay = document.getElementById('returnSlipOrigBillDisplay');
    if (refDisplay) {
      refDisplay.textContent = refInput?.value?.trim() || '-';
    }
  }

  function updateReturnSlipCompanyHeader() {
    const titleEl = document.getElementById('returnSlipCompanyTitle');
    const subEl = document.getElementById('returnSlipCompanySubtitle');
    const addrEl = document.getElementById('returnSlipCompanyAddress');
    const phoneEl = document.getElementById('returnSlipCompanyPhone');

    const comp = sharedCompanyInfo || {};
    if (titleEl && comp.companyName) titleEl.textContent = comp.companyName;
    if (subEl && comp.businessTagline) subEl.textContent = comp.businessTagline;
    if (addrEl && comp.address) addrEl.textContent = comp.address;
    if (phoneEl && comp.phone) phoneEl.textContent = `Ph: ${comp.phone}`;
  }

  function setReturnItemCondition(idx, condition) {
    if (returnState.items[idx]) {
      returnState.items[idx].condition = condition;
    }
  }

  function syncReturnSpecialDiscountInputsFromCart() {
    if (!returnState.items || returnState.items.length === 0) {
      const specPctInput = document.getElementById('returnSpecialDiscountPercent');
      const specDiscAmtInput = document.getElementById('returnSpecialDeduction');
      if (specPctInput && document.activeElement !== specPctInput) specPctInput.value = 0;
      if (specDiscAmtInput && document.activeElement !== specDiscAmtInput) specDiscAmtInput.value = 0;
      return;
    }
    let catalogGross = 0;
    let totalDiscAmt = 0;
    returnState.items.forEach(it => {
      const listP = Number(it.listPrice || it.returnRate || 0);
      const q = Number(it.totalQty || 0);
      catalogGross += (listP * q);
      totalDiscAmt += Number(it.discountAmount || 0);
    });
    const avgPct = catalogGross > 0 ? ((totalDiscAmt / catalogGross) * 100) : 0;
    const specPctInput = document.getElementById('returnSpecialDiscountPercent');
    const specDiscAmtInput = document.getElementById('returnSpecialDeduction');
    if (specPctInput && document.activeElement !== specPctInput) {
      specPctInput.value = avgPct > 0 ? (Number.isInteger(avgPct) ? avgPct : Number(avgPct.toFixed(2))) : 0;
    }
    if (specDiscAmtInput && document.activeElement !== specDiscAmtInput) {
      specDiscAmtInput.value = Math.round(totalDiscAmt);
    }
  }

  function applyReturnSpecialDiscountToCart(pct, syncInput = true, origin = null) {
    const discountPct = Math.max(0, Math.min(100, Number(pct) || 0));
    let totalDiscAmt = 0;
    (returnState.items || []).forEach(it => {
      const baseRate = Number(it.listPrice || it.returnRate || 0);
      it.listPrice = baseRate;
      it.discountType = 'percent';
      it.discountValue = discountPct;
      it.discountPercent = discountPct;
      const netRate = baseRate - (baseRate * (discountPct / 100));
      it.returnRate = Math.max(0, Math.round(netRate * 100) / 100);
      const lineDiscAmt = Math.round(((baseRate - it.returnRate) * (Number(it.totalQty) || 1)) * 100) / 100;
      it.discountAmount = lineDiscAmt;
      it.netAmount = Math.max(0, Math.round((it.returnRate * (Number(it.totalQty) || 1)) * 100) / 100);
      totalDiscAmt += lineDiscAmt;
    });

    const specPctInput = document.getElementById('returnSpecialDiscountPercent');
    const specDiscAmtInput = document.getElementById('returnSpecialDeduction');

    if (origin !== 'percent' && specPctInput && document.activeElement !== specPctInput) {
      specPctInput.value = discountPct > 0 ? (Number.isInteger(discountPct) ? discountPct : Number(discountPct.toFixed(2))) : 0;
    }
    if (origin !== 'amount' && specDiscAmtInput && document.activeElement !== specDiscAmtInput) {
      specDiscAmtInput.value = Math.round(totalDiscAmt);
    }

    renderReturnItemsTable();
    updateReturnTotals();
    updateReturnSlipMeta();
  }

  function changeReturnItemDisc(idx, discVal, discType) {
    const it = returnState.items[idx];
    if (!it) return;
    if (discType) it.discountType = discType;
    else if (!it.discountType) it.discountType = 'percent';

    const listP = Number(it.listPrice || it.returnRate || 0);
    it.listPrice = listP;
    const val = Math.max(0, Number(discVal) || 0);
    it.discountValue = val;

    if (it.discountType === 'percent') {
      const pct = Math.min(100, val);
      it.discountPercent = pct;
      const netRate = listP - (listP * (pct / 100));
      it.returnRate = Math.max(0, Math.round(netRate * 100) / 100);
      it.discountAmount = Math.round(((listP - it.returnRate) * (Number(it.totalQty) || 1)) * 100) / 100;
    } else {
      const flat = Math.min(listP, val);
      it.discountValue = flat;
      it.returnRate = Math.max(0, Math.round((listP - flat) * 100) / 100);
      it.discountAmount = Math.round((flat * (Number(it.totalQty) || 1)) * 100) / 100;
      it.discountPercent = listP > 0 ? Number((((listP - it.returnRate) / listP) * 100).toFixed(2)) : 0;
    }

    it.netAmount = Math.round((it.returnRate * (Number(it.totalQty) || 1)) * 100) / 100;
    syncReturnSpecialDiscountInputsFromCart();
    renderReturnItemsTable();
    updateReturnTotals();
    updateReturnSlipMeta();
  }

  function toggleReturnItemDiscType(idx) {
    const it = returnState.items[idx];
    if (!it) return;
    const listP = Number(it.listPrice || it.returnRate || 0);
    it.listPrice = listP;
    if (it.discountType === 'percent') {
      it.discountType = 'flat';
      const flat = listP > 0 ? (listP * ((Number(it.discountValue) || 0) / 100)) : 0;
      it.discountValue = Math.round(flat * 100) / 100;
    } else {
      it.discountType = 'percent';
      const pct = listP > 0 ? (((Number(it.discountValue) || 0) / listP) * 100) : 0;
      it.discountValue = Number(pct.toFixed(2));
    }
    changeReturnItemDisc(idx, it.discountValue, it.discountType);
  }

  function updateReturnItemRate(idx, rateVal) {
    if (returnState.items[idx]) {
      const r = Math.max(0, Number(rateVal) || 0);
      const it = returnState.items[idx];
      it.listPrice = r;
      it.returnRate = r;
      it.discountType = 'percent';
      it.discountValue = 0;
      it.discountPercent = 0;
      it.discountAmount = 0;
      it.netAmount = it.totalQty * r;
      syncReturnSpecialDiscountInputsFromCart();
      renderReturnItemsTable();
      updateReturnTotals();
      updateReturnSlipMeta();
    }
  }

  function setReturnItemQty(idx, qtyVal) {
    if (returnState.items[idx]) {
      const q = Math.max(1, Number(qtyVal) || 1);
      const it = returnState.items[idx];
      it.totalQty = q;
      const listP = Number(it.listPrice || it.returnRate || 0);
      it.discountAmount = Math.round(((listP - Number(it.returnRate || 0)) * q) * 100) / 100;
      it.netAmount = Math.round((q * Number(it.returnRate || 0)) * 100) / 100;
      syncReturnSpecialDiscountInputsFromCart();
      renderReturnItemsTable();
      updateReturnTotals();
      updateReturnSlipMeta();
    }
  }

  function removeReturnItem(idx) {
    if (idx >= 0 && idx < returnState.items.length) {
      returnState.items.splice(idx, 1);
      const pageSize = returnState.slipPageSize || 10;
      const totalPages = Math.ceil(returnState.items.length / pageSize) || 1;
      if (returnState.slipCurrentPage > totalPages) {
        returnState.slipCurrentPage = totalPages;
      }
      if (returnState.items.length === 0) {
        const specPct = document.getElementById('returnSpecialDiscountPercent');
        const specAmt = document.getElementById('returnSpecialDeduction');
        if (specPct) specPct.value = 0;
        if (specAmt) specAmt.value = 0;
      } else {
        syncReturnSpecialDiscountInputsFromCart();
      }
      renderReturnItemsTable();
      updateReturnTotals();
      updateReturnSlipMeta();
    }
  }

  function renderReturnItemsTable() {
    const tbody = document.getElementById('returnItemsTableBody');
    const emptyState = document.getElementById('returnItemsEmptyState');
    const countBadge = document.getElementById('returnBillItemCountBadge');
    const btnReturn = document.getElementById('btnReturnSave');

    if (countBadge) countBadge.textContent = `${returnState.items.length} Items`;

    if (returnState.items.length === 0) {
      if (tbody) tbody.innerHTML = '';
      if (emptyState) emptyState.style.display = 'flex';
      if (btnReturn) {
        btnReturn.disabled = true;
        btnReturn.style.opacity = '0.6';
        btnReturn.style.cursor = 'not-allowed';
      }
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (btnReturn) {
      btnReturn.disabled = false;
      btnReturn.style.opacity = '1';
      btnReturn.style.cursor = 'pointer';
    }

    if (tbody) {
      tbody.innerHTML = '';
      const pageSize = returnState.slipPageSize || 10;
      const totalPages = Math.ceil(returnState.items.length / pageSize) || 1;
      if (!returnState.slipCurrentPage || returnState.slipCurrentPage < 1) returnState.slipCurrentPage = 1;
      if (returnState.slipCurrentPage > totalPages) returnState.slipCurrentPage = totalPages;

      const currentPage = returnState.slipCurrentPage;
      const startIdx = (currentPage - 1) * pageSize;
      const endIdx = Math.min(startIdx + pageSize, returnState.items.length);
      const visibleItems = returnState.items.slice(startIdx, endIdx);

      visibleItems.forEach((item, relIdx) => {
        const idx = startIdx + relIdx;
        const prod = (window.appData?.products || []).find(p => String(p.id) === String(item.productId) || String(p.code) === String(item.productCode)) || {};
        const stockQty = Number(prod.stockQty || 0);
        const cond = item.condition || 'Good';
        const listP = Number(item.listPrice || item.returnRate || 0);
        const discValDisplay = Number(item.discountValue !== undefined ? item.discountValue : (item.discountPercent || 0));
        const isFlatDisc = (item.discountType === 'flat');

        const tr = document.createElement('tr');
        tr.className = 'pos-bill-row';
        tr.innerHTML = `
          <td class="pos-cell-sr text-center font-num text-muted" style="text-align: center; vertical-align: middle;">${idx + 1}</td>
          <td class="pos-cell-code font-num font-bold text-center" style="text-align: center; vertical-align: middle; color: #b91c1c;">${window.escapeHtml(item.productCode || '-')}</td>
          <td class="pos-cell-title" style="text-align: left; padding-left: 14px; vertical-align: middle;" title="${window.escapeHtml(item.productTitle || 'Untitled')}">
            <div class="pos-bill-title font-bold" style="color: #0f172a; font-size: 13px;">${window.escapeHtml(item.productTitle || 'Untitled')}</div>
            ${item.packSize > 1 ? `<span style="font-size: 11px; color: #64748b;">Pack size: ${item.packSize}</span>` : ''}
          </td>
          <td class="pos-cell-stock text-center" style="text-align: center; vertical-align: middle;">
            <span class="pos-stock-badge ${stockQty <= 0 ? 'badge-out' : (stockQty <= 5 ? 'badge-low' : 'badge-in')} font-num font-bold">
              ${stockQty}
            </span>
          </td>
          <td style="text-align: center; vertical-align: middle;">
            <select class="form-control form-control-sm font-bold" style="width: 110px; height: 28px; font-size: 12px; display: inline-block; padding: 2px 6px; border: 1px solid #cbd5e1; border-radius: 6px; margin: 0 auto;" onchange="window.SalesModule.setReturnItemCondition(${idx}, this.value)">
              <option value="Good" ${cond === 'Good' ? 'selected' : ''}>Good</option>
              <option value="Defective" ${cond === 'Defective' ? 'selected' : ''}>Defective</option>
              <option value="Damaged" ${cond === 'Damaged' ? 'selected' : ''}>Damaged</option>
            </select>
          </td>
          <td class="pos-cell-rate text-center" style="text-align: center; vertical-align: middle;">
            <div class="pos-inline-input-wrap rate-input-wrap" style="display: inline-flex; align-items: center; justify-content: center; gap: 4px; margin: 0 auto;">
              <span class="cur-sym" style="font-size: 11px; font-weight: 700; color: #64748b;">Rs</span>
              <input type="number" class="pos-inline-inp font-num font-bold text-center" style="width: 78px; height: 28px; padding: 2px 6px; border: 1px solid #cbd5e1; border-radius: 6px; text-align: center; font-size: 13px;" min="0" step="1" value="${Number(item.returnRate || 0)}" onchange="window.SalesModule.updateReturnItemRate(${idx}, this.value)" onfocus="this.select()" title="Edit unit return rate">
            </div>
          </td>
          <td class="pos-cell-qty text-center" style="text-align: center; vertical-align: middle;">
            <div class="pos-row-qty-stepper" style="display: inline-flex; align-items: center; justify-content: center; margin: 0 auto;">
              <button type="button" class="pos-qty-btn-step" onclick="window.SalesModule.adjustReturnCartItemQty(${idx}, -1)" title="Decrease quantity">−</button>
              <input type="number" class="pos-qty-input-step font-num font-bold text-center" style="width: 44px; height: 26px; border: none; background: transparent; text-align: center;" min="1" value="${item.totalQty}" onchange="window.SalesModule.setReturnItemQty(${idx}, this.value)" onfocus="this.select()" title="Return quantity">
              <button type="button" class="pos-qty-btn-step" onclick="window.SalesModule.adjustReturnCartItemQty(${idx}, 1)" title="Increase quantity">+</button>
            </div>
          </td>
          <td class="pos-cell-disc text-center" style="text-align: center; vertical-align: middle;">
            <div class="disc-dual-wrap" style="display: inline-flex; align-items: center; justify-content: center; gap: 4px; margin: 0 auto;">
              <button type="button" class="btn-xs font-bold" onclick="window.SalesModule.toggleReturnItemDiscType(${idx})" 
                style="padding: 3px 6px; font-size: 10.5px; border-radius: 5px; border: 1px solid #c4b5fd; background: ${isFlatDisc ? '#f3e8ff' : '#e0e7ff'}; color: #6d28d9; cursor: pointer;" 
                title="Click to toggle between Percent (%) and Flat Rupee (Rs) discount">
                ${isFlatDisc ? 'Rs' : '%'}
              </button>
              <div class="disc-sub-wrap" style="position: relative; display: inline-flex; align-items: center;">
                <input type="number" class="pos-inline-inp disc-val-input font-num text-center font-bold" 
                  style="width: 58px; height: 28px; padding: 2px 14px 2px 4px; border: 1.5px solid #cbd5e1; border-radius: 6px; text-align: center; font-size: 12.5px; font-weight: 700; color: #0f172a;" 
                  value="${discValDisplay}" 
                  min="0" ${isFlatDisc ? ('max="' + listP + '"') : 'max="100"'} step="0.5" 
                  onchange="window.SalesModule.changeReturnItemDisc(${idx}, this.value, '${item.discountType || 'percent'}')" 
                  onfocus="this.select()" 
                  title="Discount ${isFlatDisc ? 'Amount in Rs' : 'Percentage (%)'}">
                <span style="position: absolute; right: 4px; font-size: 9.5px; font-weight: 700; color: #64748b; pointer-events: none;">${isFlatDisc ? 'Rs' : '%'}</span>
              </div>
            </div>
          </td>
          <td class="pos-cell-total font-num font-bold text-right" style="text-align: right; padding-right: 16px; color: #dc2626; font-size: 13.5px; white-space: nowrap; vertical-align: middle;">
            Rs ${Number(item.netAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
          <td class="pos-cell-del text-center" style="text-align: center; vertical-align: middle;">
            <button type="button" class="pos-item-del-btn" style="display: inline-flex; align-items: center; justify-content: center; margin: 0 auto;" onclick="window.SalesModule.removeReturnItem(${idx})" title="Remove item">✕</button>
          </td>
        `;
        tbody.appendChild(tr);
      });

      const returnPaginationBar = document.getElementById('returnPosSlipPaginationBar');
      if (returnPaginationBar) {
        if (returnState.items.length > 0) {
          returnPaginationBar.style.display = 'flex';
          const pagInfo = document.getElementById('returnPosSlipPaginationInfo');
          const pagNumbers = document.getElementById('returnPosSlipPaginationNumbers');
          const btnPrev = document.getElementById('btnReturnSlipPrev');
          const btnNext = document.getElementById('btnReturnSlipNext');
          if (pagInfo) pagInfo.textContent = `Showing ${startIdx + 1} to ${endIdx} of ${returnState.items.length} entries`;
          if (btnPrev) btnPrev.disabled = currentPage <= 1;
          if (btnNext) btnNext.disabled = currentPage >= totalPages;
          if (pagNumbers && window.renderPaginationNumbers) {
            window.renderPaginationNumbers(pagNumbers, currentPage, totalPages, (newPage) => {
              returnState.slipCurrentPage = newPage;
              renderReturnItemsTable();
            });
          }
        } else {
          returnPaginationBar.style.display = 'none';
        }
      }
    }
  }

  function updateReturnTotals() {
    const totalItems = returnState.items.length;
    let totalPieces = 0;
    let catalogGross = 0;
    let totalDiscAmt = 0;
    let netRefund = 0;

    returnState.items.forEach(it => {
      const q = Number(it.totalQty || 0);
      totalPieces += q;
      const listP = Number(it.listPrice || it.returnRate || 0);
      catalogGross += (listP * q);
      totalDiscAmt += Number(it.discountAmount || 0);
      netRefund += Number(it.netAmount || (q * Number(it.returnRate || 0)) || 0);
    });

    const totalItemsCount = document.getElementById('returnTotalItemsCount');
    const totalPiecesCount = document.getElementById('returnTotalPiecesCount');
    const grossRefundEl = document.getElementById('returnGrossRefund');
    const netTotalEl = document.getElementById('returnNetTotal');
    const countBadge = document.getElementById('returnBillItemCountBadge');

    if (totalItemsCount) totalItemsCount.textContent = totalItems;
    if (totalPiecesCount) totalPiecesCount.textContent = totalPieces;
    if (countBadge) countBadge.textContent = `${totalItems} Items`;
    if (grossRefundEl) grossRefundEl.textContent = `Rs ${catalogGross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (netTotalEl) netTotalEl.textContent = `Rs ${netRefund.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const refundMode = document.getElementById('returnRefundMode')?.value || 'Credit';
    const modeBadge = document.getElementById('returnSettlementModeBadge');
    if (modeBadge) {
      if (refundMode === 'Cash') {
        modeBadge.textContent = 'Cash Refund';
        modeBadge.style.background = '#dcfce7';
        modeBadge.style.color = '#166534';
      } else {
        modeBadge.textContent = 'Credit Ledger';
        modeBadge.style.background = '#e0f2fe';
        modeBadge.style.color = '#0369a1';
      }
    }
    const prevBalEl = document.getElementById('returnCustomerPrevBalance');
    const rawBal = Number(prevBalEl?.dataset?.rawBalance) || 0;

    const khataPreview = document.getElementById('returnKhataAdjustPreview');
    if (khataPreview) {
      if (refundMode === 'Cash') {
        khataPreview.textContent = 'Immediate Cash Payment';
        khataPreview.className = 'font-num font-bold text-warning';
      } else {
        const newBal = rawBal - netRefund;
        khataPreview.textContent = `Deduct from Due (New Bal: Rs ${newBal.toFixed(2)})`;
        khataPreview.className = 'font-num font-bold text-success';
      }
    }
  }

  function initReturnPosCatalog() {
    updateReturnRightPanelVisibility();
    const searchInput = document.getElementById('returnPosProductSearch');
    const clearBtn = document.getElementById('returnPosClearSearch');
    const catSelect = document.getElementById('returnPosCategoryFilter');
    const stockSelect = document.getElementById('returnPosStockFilter');
    const rateSelect = document.getElementById('returnPosRateModeSelect');

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        posReturnCatalogState.searchQuery = e.target.value.trim().toLowerCase();
        posReturnCatalogState.currentPage = 1;
        renderReturnPosProductCatalog();
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const matching = getFilteredReturnProducts();
          if (matching.length > 0) {
            addReturnProductToCart(matching[0].id, 1);
            searchInput.select();
          }
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (searchInput) {
          searchInput.value = '';
          posReturnCatalogState.searchQuery = '';
          posReturnCatalogState.currentPage = 1;
          renderReturnPosProductCatalog();
          searchInput.focus();
        }
      });
    }

    if (catSelect) {
      catSelect.innerHTML = '<option value="">All Categories</option>';
      const categories = window.appData?.product_categories || [];
      categories.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.categoryName || c.name;
        catSelect.appendChild(opt);
      });
      catSelect.addEventListener('change', (e) => {
        posReturnCatalogState.selectedCategory = e.target.value;
        posReturnCatalogState.currentPage = 1;
        renderReturnPosProductCatalog();
      });
    }

    if (stockSelect) {
      stockSelect.value = posReturnCatalogState.stockFilter || 'all';
      stockSelect.addEventListener('change', (e) => {
        posReturnCatalogState.stockFilter = e.target.value;
        posReturnCatalogState.currentPage = 1;
        renderReturnPosProductCatalog();
      });
    }

    if (rateSelect) {
      rateSelect.value = posReturnCatalogState.defaultRateMode || 'retail';
      rateSelect.addEventListener('change', (e) => {
        posReturnCatalogState.defaultRateMode = e.target.value;
        renderReturnPosProductCatalog();
      });
    }

    const custName = document.getElementById('returnCustomerName');
    const custPhone = document.getElementById('returnCustomerPhone');
    const custSelect = document.getElementById('returnCustomerSelect');
    const refundMode = document.getElementById('returnRefundMode');
    const entryDate = document.getElementById('returnEntryDate');
    const billRef = document.getElementById('returnOriginalBillRef');
    const discPctInput = document.getElementById('returnSpecialDiscountPercent');
    const discInput = document.getElementById('returnSpecialDeduction');

    if (custName) custName.addEventListener('input', updateReturnSlipMeta);
    if (custPhone) custPhone.addEventListener('input', updateReturnSlipMeta);
    if (refundMode) refundMode.addEventListener('change', updateReturnSlipMeta);
    if (entryDate) entryDate.addEventListener('change', updateReturnSlipMeta);
    if (billRef) billRef.addEventListener('input', updateReturnSlipMeta);
    if (discPctInput) {
      discPctInput.addEventListener('input', (e) => {
        const pct = Number(e.target.value) || 0;
        applyReturnSpecialDiscountToCart(pct, true, 'percent');
      });
    }
    if (discInput) {
      discInput.addEventListener('input', (e) => {
        let gross = 0;
        returnState.items.forEach(it => {
          const lp = Number(it.listPrice || it.returnRate || 0);
          gross += (lp * Number(it.totalQty || 0));
        });
        const amt = Number(e.target.value) || 0;
        const pct = gross > 0 ? (amt / gross) * 100 : 0;
        applyReturnSpecialDiscountToCart(pct, true, 'amount');
      });
    }

    // Customer change is handled by selectReturnCustomer in bindReturnEvents

    const btnDone = document.getElementById('btnReturnPosDone');
    if (btnDone) {
      btnDone.addEventListener('click', () => showReturnPosRightView('slip'));
    }

    const btnBackToCart = document.getElementById('btnReturnPosBackToCart');
    if (btnBackToCart) {
      btnBackToCart.addEventListener('click', () => showReturnPosRightView('cart'));
    }

    const btnClearCart = document.getElementById('btnReturnPosClearCart');
    if (btnClearCart) {
      btnClearCart.addEventListener('click', async () => {
        if (returnState.items.length === 0) return;
        if (await (window.appConfirm ? window.appConfirm('Are you sure you want to clear all items from the return slip?', 'Clear Return Slip') : Promise.resolve(true))) {
          returnState.items = [];
          renderReturnItemsTable();
          updateReturnTotals();
          showReturnPosRightView('cart');
        }
      });
    }

    renderReturnPosProductCatalog();
    updateReturnSlipMeta();
    updateReturnSlipCompanyHeader();
  }

  async function saveSaleReturn() {
    if (returnState.isSaving) return;

    if (returnState.items.length === 0) {
      if (window.showToast) window.showToast('Please add at least one returned item to save.', 'warning');
      return;
    }

    let totalPieces = 0;
    let catalogGross = 0;
    let totalDiscAmt = 0;
    let netRefund = 0;
    returnState.items.forEach(it => {
      const q = Number(it.totalQty || 0);
      totalPieces += q;
      const listP = Number(it.listPrice || it.returnRate || 0);
      catalogGross += (listP * q);
      totalDiscAmt += Number(it.discountAmount || 0);
      netRefund += Number(it.netAmount || (q * Number(it.returnRate || 0)) || 0);
    });

    const discInput = document.getElementById('returnSpecialDeduction');
    const discPctInput = document.getElementById('returnSpecialDiscountPercent');
    const discAmt = Number(discInput?.value) || totalDiscAmt;
    const discPct = Number(discPctInput?.value) || 0;

    const custNameInput = document.getElementById('returnCustomerName');
    const custPhoneInput = document.getElementById('returnCustomerPhone');
    const refundModeSelect = document.getElementById('returnRefundMode');
    const entryDateInput = document.getElementById('returnEntryDate');
    const billRefInput = document.getElementById('returnOriginalBillRef');

    const enteredName = custNameInput?.value?.trim();
    const isSpecific = Boolean(returnState.selectedCustomer);
    const chosenTitle = enteredName || (isSpecific ? (returnState.selectedCustomer.name || returnState.selectedCustomer.partyTitle || returnState.selectedCustomer.title) : 'Walk-in Customer');
    const chosenPhone = custPhoneInput?.value?.trim() || (isSpecific ? (returnState.selectedCustomer.phone || '') : '') || '';
    const chosenPartyId = isSpecific ? returnState.selectedCustomer.id : 'walk-in';

    const returnData = {
      id: returnState.returnId || undefined,
      returnNo: retEl.voucherNo?.value || returnState.returnNo || 'SR-0001',
      saleVoucherRef: billRefInput?.value?.trim() || retEl.originalBillRef?.value?.trim() || '',
      entryDate: entryDateInput?.value || retEl.entryDate?.value || new Date().toISOString().slice(0, 10),
      partyId: String(chosenPartyId),
      partyTitle: chosenTitle,
      partyTypeId: 'general',
      partyTypeName: 'General Party',
      customerPhone: chosenPhone,
      areaName: isSpecific ? (returnState.selectedCustomer.areaName || returnState.selectedCustomer.city || '') : '',
      description: document.getElementById('returnRemarksInput')?.value?.trim() || retEl.description?.value?.trim() || '',
      refundMode: refundModeSelect?.value || retEl.refundMode?.value || 'Credit',
      totalItems: returnState.items.length,
      totalPieces,
      grossAmount: catalogGross,
      discount: discAmt,
      specialDiscount: discAmt,
      specialDiscountPercent: discPct,
      totalAmount: netRefund,
      paidRefund: (refundModeSelect?.value === 'Cash' || retEl.refundMode?.value === 'Cash') ? netRefund : 0
    };

    returnState.isSaving = true;
    if (retEl.btnSave) {
      retEl.btnSave.disabled = true;
      retEl.btnSave.textContent = 'Saving...';
    }
    const saveBtn = document.getElementById('btnReturnSave');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
    }

    // Check for duplicate return entry
    const checkDupFn = window.salesReturnAPI?.checkDuplicate || window.salesAPI?.checkDuplicate || window.api?.checkDuplicate || window.electronAPI?.checkDuplicate;
    if (checkDupFn) {
      try {
        const dupRes = await checkDupFn({
          module: 'sales_returns',
          id: returnData.id,
          partyId: returnData.partyId,
          partyTitle: returnData.partyTitle,
          entryDate: returnData.entryDate,
          netAmount: returnData.totalAmount,
          totalAmount: returnData.totalAmount,
          items: returnState.items
        });
        if (dupRes && dupRes.duplicate) {
          const firstMatch = (dupRes.matches && dupRes.matches[0]) || {};
          const matchInfo = firstMatch.voucherNo ? ` (${firstMatch.voucherNo} dated ${firstMatch.entryDate})` : '';
          const confirmMsg = `A similar return voucher already exists${matchInfo} for ${returnData.partyTitle} [Rs ${returnData.totalAmount}]. Are you sure you want to proceed with this return?`;

          const proceed = await new Promise(resolve => {
            if (window.openConfirmModal) {
              window.openConfirmModal({
                title: 'Duplicate Return Warning',
                message: confirmMsg,
                confirmText: 'Proceed',
                cancelText: 'Cancel',
                confirmClass: 'btn-primary',
                onConfirm: () => resolve(true),
                onCancel: () => resolve(false)
              });
            } else if (window.appConfirm) {
              window.appConfirm(confirmMsg, 'Duplicate Return Warning').then(resolve);
            } else {
              resolve(true);
            }
          });

          if (!proceed) {
            returnState.isSaving = false;
            if (retEl.btnSave) {
              retEl.btnSave.disabled = false;
              retEl.btnSave.textContent = 'Confirm Return';
            }
            if (saveBtn) {
              saveBtn.disabled = false;
              saveBtn.textContent = 'Confirm Return';
            }
            return;
          }
        }
      } catch (dupErr) {
        console.warn('Sales return duplicate check skipped on error:', dupErr);
      }
    }

    try {
      if (window.salesReturnAPI?.saveReturn) {
        const res = await window.salesReturnAPI.saveReturn(returnData, returnState.items);
        if (res && res.success) {
          if (window.showToast) window.showToast(`Sale Return ${res.returnNo} saved! Stock added back to inventory.`, 'success');
          
          if (window.reloadFromDatabase) await window.reloadFromDatabase();
          if (window.ReportsModule && window.ReportsModule.reloadMasterData) {
            window.ReportsModule.reloadMasterData().catch(() => {});
          }
          await loadAndRenderReturnsTable();

          const chkPrint = document.getElementById('chkReturnPrintReceipt');
          const shouldPrint = chkPrint ? chkPrint.checked : true;
          if (shouldPrint) {
            openReturnReceiptModal({ ...returnData, returnNo: res.returnNo, items: [...returnState.items] });
          }

          resetReturnForm();
        }
      }
    } catch (err) {
      if (window.appAlert) window.appAlert('Error saving return: ' + err.message, 'Save Error');
    } finally {
      returnState.isSaving = false;
      if (retEl.btnSave) {
        retEl.btnSave.disabled = false;
        retEl.btnSave.textContent = 'Confirm Return';
      }
      const saveBtn = document.getElementById('btnReturnSave');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Confirm Return';
      }
    }
  }

  async function resetReturnForm() {
    returnState.returnId = null;
    returnState.items = [];
    returnState.selectedProduct = null;
    returnState.selectedCustomer = null;
    returnState.slipCurrentPage = 1;

    const custName = document.getElementById('returnCustomerName');
    const custPhone = document.getElementById('returnCustomerPhone');
    const custSelect = document.getElementById('returnCustomerSelect');
    const refundMode = document.getElementById('returnRefundMode');
    const entryDate = document.getElementById('returnEntryDate');
    const billRef = document.getElementById('returnOriginalBillRef');
    const discPctInput = document.getElementById('returnSpecialDiscountPercent');
    const discInput = document.getElementById('returnSpecialDeduction');
    const remInput = document.getElementById('returnRemarksInput');
    const prevBal = document.getElementById('returnCustomerPrevBalance');

    if (custName) custName.value = 'Walk-in Customer';
    if (custPhone) custPhone.value = '';
    if (custSelect) custSelect.value = '';
    if (refundMode) refundMode.value = 'Credit';
    if (entryDate) entryDate.value = new Date().toISOString().slice(0, 10);
    if (billRef) billRef.value = '';
    if (discPctInput) discPctInput.value = 0;
    if (discInput) discInput.value = 0;
    if (remInput) remInput.value = '';
    if (prevBal) {
      prevBal.textContent = 'Rs 0.00';
      prevBal.dataset.rawBalance = 0;
    }

    renderReturnItemsTable();
    updateReturnTotals();
    await loadNextReturnNo();
    switchSaleSubTab('return');
  }

  // ========================================================
  // SALE RETURN PRINT STUDIO & MULTI-TEMPLATE ENGINE
  // ========================================================
  const returnPrintStudioState = {
    r: null,
    items: [],
    cfg: null,
    template: 'thermal',
    paperWidth: '80mm'
  };

  function getReturnPrintStudioValues() {
    const r = returnPrintStudioState.r || {};
    const items = returnPrintStudioState.items || [];
    const cfg = returnPrintStudioState.cfg || {};

    let formattedDate = '';
    try {
      const d = r.entryDate ? new Date(r.entryDate) : new Date();
      if (!isNaN(d.getTime())) {
        formattedDate = d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
      } else {
        formattedDate = r.entryDate || new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
      }
    } catch (_) {
      formattedDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    }
    const formattedTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });

    const returnNo = cleanInvoiceEmoji(r.returnNo || 'SR-0001');
    const customerTitle = cleanInvoiceEmoji(r.partyTitle || 'Walk-in Customer');
    const refundMode = cleanInvoiceEmoji(r.refundMode || 'Credit');
    const saleVoucherRef = cleanInvoiceEmoji(r.saleVoucherRef || '');

    const calculatedGross = items.reduce((sum, it) => {
      const qty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const listP = Number(it.listPrice ?? it.returnRate ?? it.rate ?? it.unitPrice ?? it.salePrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      return sum + (listP * qty);
    }, 0);

    const calculatedNet = items.reduce((sum, it) => {
      const qty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const rate = Number(it.returnRate ?? it.rate ?? it.unitPrice ?? it.salePrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      return sum + Number(it.netAmount ?? (qty * rate) ?? 0);
    }, 0);

    const grossVal = Number(r.grossAmount || calculatedGross || 0);
    const totalRefund = Number((r.totalAmount !== undefined && r.totalAmount !== null) ? r.totalAmount : calculatedNet);
    const deduction = Math.max(0, Number(r.specialDiscount !== undefined ? r.specialDiscount : (r.discount !== undefined ? r.discount : (grossVal - totalRefund))));

    let totalPieces = Number(r.totalPieces || 0);
    if (!totalPieces) {
      items.forEach(it => {
        totalPieces += Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      });
    }

    return {
      r,
      items,
      cfg,
      formattedDate,
      formattedTime,
      returnNo,
      customerTitle,
      customerPhone: r.customerPhone || '',
      areaName: r.areaName || '',
      saleVoucherRef,
      refundMode,
      totalRefund,
      calculatedGross: grossVal,
      deduction,
      totalPieces,
      paperWidth: returnPrintStudioState.paperWidth || '80mm'
    };
  }

  function renderThermalReturnBill(data) {
    const {
      cfg, formattedDate, returnNo, customerTitle, customerPhone, areaName,
      refundMode, saleVoucherRef, items, totalRefund, calculatedGross, deduction,
      totalPieces, paperWidth, r
    } = data;

    const currentReturnObj = r || {};
    let selectedCust = (typeof returnState !== 'undefined' && returnState.selectedCustomer) ? returnState.selectedCustomer : null;
    if (!selectedCust && currentReturnObj.partyId && currentReturnObj.partyId !== 'walk-in') {
      selectedCust = (sharedAllParties || []).find(p => String(p.id) === String(currentReturnObj.partyId));
    }
    if (!selectedCust && currentReturnObj.partyTitle) {
      const cleanTitle = String(currentReturnObj.partyTitle).trim().toLowerCase();
      if (cleanTitle && !cleanTitle.includes('walk-in')) {
        selectedCust = (sharedAllParties || []).find(p => {
          const pName = String(p.name || p.partyTitle || '').trim().toLowerCase();
          return pName === cleanTitle || pName.includes(cleanTitle) || cleanTitle.includes(pName);
        });
      }
    }
    selectedCust = selectedCust || {};

    const companyTitle = cleanInvoiceEmoji(cfg.title || 'Shahzaib Traders');
    const companyPhone = cleanInvoiceEmoji(cfg.phone || '0305 6838804');
    const companyAddress = cleanInvoiceEmoji(cfg.address || 'Wah Cantt');

    const region = cleanInvoiceEmoji(currentReturnObj.region || selectedCust.provinceName || 'Punjab');
    const territory = cleanInvoiceEmoji(currentReturnObj.territory || selectedCust.cityName || selectedCust.provinceName || 'Punjab');
    const town = cleanInvoiceEmoji(currentReturnObj.town || selectedCust.cityName || areaName || currentReturnObj.areaName || 'Wah cantt');
    const sector = cleanInvoiceEmoji(currentReturnObj.sector || areaName || currentReturnObj.areaName || selectedCust.areaName || selectedCust.address || 'wah cantt');

    const cleanCustomer = cleanInvoiceEmoji(customerTitle || currentReturnObj.partyTitle || selectedCust.name || 'Walk-in Customer');
    const cleanCustPhone = cleanInvoiceEmoji(customerPhone || currentReturnObj.customerPhone || selectedCust.phone || '');

    // Extract clean number for the inverted badge (e.g. 15 or 835)
    let returnBadgeText = returnNo;
    const matchNum = returnNo.match(/(?:ST-SR-|SR-)?0*([1-9]\d*|\d+)/i);
    if (matchNum && matchNum[1]) {
      returnBadgeText = matchNum[1];
    } else if (!returnBadgeText) {
      returnBadgeText = '1';
    }

    const docTitle = 'Sale Return Information';
    const thermalDate = formatThermalDate(currentReturnObj.entryDate || formattedDate);
    const printDateTime = formatThermalPrintDateTime();

    let itemsRows = '';
    (items || []).forEach(it => {
      const name = cleanInvoiceEmoji(it.productTitle || it.title || it.name || it.productCode || 'Item');
      const qty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const rate = Number(it.returnRate ?? it.rate ?? it.unitPrice ?? it.salePrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      const lineTotal = Number(it.netAmount ?? it.totalAmount ?? (qty * rate) ?? 0);

      itemsRows += `
        <tr>
          <td class="col-td-prod">${window.escapeHtml(name)}</td>
          <td class="col-td-pack">${qty}</td>
          <td class="col-td-price">${rate.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
          <td class="col-td-amt">${lineTotal.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</td>
        </tr>
      `;
    });

    if (!itemsRows) {
      itemsRows = `<tr><td colspan="4" style="text-align:center; padding: 6px;">No items</td></tr>`;
    }

    const itemsCount = (items || []).length;
    const footerText = cleanInvoiceEmoji(cfg.footer || 'Shahzaib Traders Management System');

    return `
      <div class="sale-doc-thermal" data-paper-size="${paperWidth || '80mm'}">
        <!-- Store Header -->
        <div class="thermal-receipt-header">
          <div class="thermal-company-name">${window.escapeHtml(companyTitle)}</div>
          <div class="thermal-company-phone">${window.escapeHtml(companyPhone)}</div>
          <div class="thermal-company-address">${window.escapeHtml(companyAddress)}</div>
        </div>

        <div class="thermal-divider-line"></div>
        <div class="thermal-doc-title">${window.escapeHtml(docTitle)}</div>
        <div class="thermal-divider-line"></div>

        <!-- Customer & Return Metadata Grid -->
        <div class="thermal-meta-grid">
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Region:</span>
            <span class="thermal-meta-val">${window.escapeHtml(region)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Territory:</span>
            <span class="thermal-meta-val">${window.escapeHtml(territory)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Town:</span>
            <span class="thermal-meta-val">${window.escapeHtml(town)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Sector:</span>
            <span class="thermal-meta-val">${window.escapeHtml(sector)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Customer:</span>
            <span class="thermal-meta-val thermal-val-bold">${window.escapeHtml(cleanCustomer)}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Phone:</span>
            <span class="thermal-meta-val">${window.escapeHtml(cleanCustPhone || '-')}</span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Return No.</span>
            <span class="thermal-meta-val">
              <span class="thermal-bill-badge">${window.escapeHtml(returnBadgeText)}</span>
            </span>
          </div>
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Date:</span>
            <span class="thermal-meta-val">${window.escapeHtml(thermalDate)}</span>
          </div>
          ${cleanInvoiceEmoji(currentReturnObj.description || '').trim() ? `
          <div style="margin: 4px 0 2px 0; padding: 4px 6px; border: 1.5px dotted #000000; border-radius: 4px; background: #f8fafc; font-size: 10.5px; font-weight: 700; color: #000000; text-align: left; word-break: break-word;">
            <span>Note:</span> ${window.escapeHtml(cleanInvoiceEmoji(currentReturnObj.description || '').trim())}
          </div>` : ''}
          ${saleVoucherRef ? `
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Orig Bill:</span>
            <span class="thermal-meta-val font-bold">${window.escapeHtml(saleVoucherRef)}</span>
          </div>` : ''}
          <div class="thermal-meta-row">
            <span class="thermal-meta-lbl">Mode:</span>
            <span class="thermal-meta-val font-bold">${window.escapeHtml(refundMode || 'Credit')} Refund</span>
          </div>
        </div>

        <!-- Items Table -->
        <table class="thermal-items-table">
          <thead>
            <tr>
              <th class="col-th-prod">Product</th>
              <th class="col-th-pack">Pack</th>
              <th class="col-th-price">Price</th>
              <th class="col-th-amt">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>

        <!-- Boxed Summary Container -->
        <div class="thermal-totals-box">
          <div class="thermal-items-count">No. of Items: ${itemsCount} (${totalPieces} pcs)</div>
          <div class="thermal-totals-list">
            ${(deduction > 0) ? `
            <div class="thermal-total-line">
              <span class="total-lbl">Gross Return:</span>
              <span class="total-val">${calculatedGross.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>
            <div class="thermal-total-line">
              <span class="total-lbl">Deduction:</span>
              <span class="total-val">-${deduction.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>` : ''}
            <div class="thermal-total-line thermal-remaining-line">
              <span class="total-lbl">TOTAL REFUND:</span>
              <span class="total-val">${totalRefund.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
            </div>
          </div>
        </div>

        <!-- Signatures & Footer -->
        <div class="thermal-signature-row">
          <span>Signature: __________________</span>
        </div>

        <div class="thermal-thanks">THANKS FOR VISIT HERE</div>

        <div class="thermal-print-datetime">
          Print Datetime: ${window.escapeHtml(printDateTime)}
        </div>

        ${footerText ? `
        <div class="thermal-website-footer">
          ${window.escapeHtml(footerText)}
        </div>` : ''}
      </div>
    `;
  }

  function renderA4ReturnBill(data) {
    const {
      cfg, formattedDate, returnNo, customerTitle, customerPhone,
      areaName, refundMode, saleVoucherRef, items, totalRefund,
      calculatedGross, deduction, totalPieces, r
    } = data;

    const currentReturnObj = r || {};
    let selectedCust = (typeof returnState !== 'undefined' && returnState.selectedCustomer) ? returnState.selectedCustomer : null;
    if (!selectedCust && currentReturnObj.partyId && currentReturnObj.partyId !== 'walk-in') {
      selectedCust = (sharedAllParties || []).find(p => String(p.id) === String(currentReturnObj.partyId));
    }
    if (!selectedCust && currentReturnObj.partyTitle) {
      const cleanTitle = String(currentReturnObj.partyTitle).trim().toLowerCase();
      if (cleanTitle && !cleanTitle.includes('walk-in')) {
        selectedCust = (sharedAllParties || []).find(p => {
          const pName = String(p.name || p.partyTitle || '').trim().toLowerCase();
          return pName === cleanTitle || pName.includes(cleanTitle) || cleanTitle.includes(pName);
        });
      }
    }
    selectedCust = selectedCust || {};

    const companyTitle = cleanInvoiceEmoji(cfg.title || 'Shahzaib Traders');
    const subtitle = cleanInvoiceEmoji(cfg.subtitle || 'Dealers in Electrical Goods & Accessories');
    const address = cleanInvoiceEmoji(cfg.address || 'Main Bazar, Electrical Market, Lahore');
    const phone = cleanInvoiceEmoji(cfg.phone || '0300-1234567');
    const taxNumber = cleanInvoiceEmoji(cfg.taxNumber || cfg.ntn || '');
    const email = cleanInvoiceEmoji(cfg.contactEmail || cfg.email || 'info@shahzaibtraders.com');
    const checksNote = cleanInvoiceEmoji(cfg.checksPayableNote || ('Make all checks payable to ' + companyTitle));
    const enquiriesNote = cleanInvoiceEmoji(cfg.enquiriesNote || ('Should you have any enquiries concerning this return memo, please contact ' + phone));
    const cleanCustomer = cleanInvoiceEmoji(customerTitle || currentReturnObj.partyTitle || selectedCust.name || 'Walk-in Customer');
    const cleanCustPhone = cleanInvoiceEmoji(customerPhone || currentReturnObj.customerPhone || selectedCust.phone || '');
    const cleanCustArea = cleanInvoiceEmoji(areaName || currentReturnObj.areaName || selectedCust.areaName || '');
    const cleanReturnNo = cleanInvoiceEmoji(returnNo || currentReturnObj.returnNo || 'SR-0001');
    const bigTitleText = 'Sale Return Memo';
    const terms = cleanInvoiceEmoji(cfg.invoiceTerms || cfg.footer || '1. All returned items have been checked and restocked into inventory.\n2. In case of ledger party, customer account ledger has been credited accordingly.\n3. Keep this memo for audit and accounting reconciliation.');

    let itemsRows = '';
    const realCount = (items || []).length;
    (items || []).forEach((it, idx) => {
      const name = cleanInvoiceEmoji(it.productTitle || it.title || it.name || it.productCode || 'Item');
      const code = cleanInvoiceEmoji(it.productCode || it.code || String(112233 + idx));
      const totalQty = Number(it.totalQty ?? it.quantity ?? it.qty ?? 1);
      const rate = Number(it.returnRate ?? it.rate ?? it.unitPrice ?? it.salePrice ?? it.retailPrice ?? it.wholesalePrice ?? 0);
      const lineTotal = Number(it.netAmount ?? it.totalAmount ?? (totalQty * rate) ?? 0);
      const rowClass = (idx % 2 === 0) ? 'item-row-odd' : 'item-row-even';

      itemsRows += `
        <tr class="${rowClass}">
          <td class="col-item-no">${window.escapeHtml(code)}</td>
          <td class="col-item-desc">${window.escapeHtml(name)}</td>
          <td class="col-item-qty">${totalQty}</td>
          <td class="col-item-price">${rate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td class="col-item-total">${lineTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      `;
    });

    // Fill down table rows up to 12 rows exactly matching sales invoice
    const targetRows = 12;
    const fillerNeeded = Math.max(0, targetRows - realCount);
    for (let f = 0; f < fillerNeeded; f++) {
      const fillerClass = ((realCount + f) % 2 === 0) ? 'item-row-odd' : 'item-row-even';
      itemsRows += `
        <tr class="filler-row ${fillerClass}">
          <td>&nbsp;</td>
          <td>&nbsp;</td>
          <td>&nbsp;</td>
          <td>&nbsp;</td>
          <td style="text-align: center; color: #64748b;">-</td>
        </tr>
      `;
    }

    const customerId = cleanInvoiceEmoji(currentReturnObj.partyCode || currentReturnObj.partyId || (currentReturnObj.partyTitle ? 'CUST-' + String(Math.abs(currentReturnObj.partyTitle.split('').reduce((a,b)=>{a=((a<<5)-a)+b.charCodeAt(0);return a&a},0))).slice(0,5) : 'CUST-0042'));

    return `
      <div class="invoice-container invoice-a4">
        <!-- Top Section -->
        <div>
          <div class="a4-header-row">
            <div>
              <h1 class="a4-company-name">${window.escapeHtml(companyTitle)}</h1>
              <div class="a4-company-slogan">${window.escapeHtml(subtitle)}</div>
              <div class="a4-logo-box">
                <img src="assets/full-logo.png" alt="${window.escapeHtml(companyTitle)}" class="a4-logo-img" onerror="this.onerror=null; this.src='assets/circle-logo.png'; this.onerror=()=>{ this.style.display='none'; if (this.nextElementSibling) this.nextElementSibling.style.display='block'; };">
                <span class="a4-insert-logo-text" style="display: none;">Insert Your Logo</span>
              </div>
            </div>
            <div>
              <div class="a4-invoice-big-title" style="color: #dc2626;">${window.escapeHtml(bigTitleText)}</div>
              <table class="a4-meta-table">
                <tr>
                  <td class="a4-meta-lbl">Date:</td>
                  <td class="a4-meta-val">${formattedDate}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Return Memo #:</td>
                  <td class="a4-meta-val font-bold" style="color: #dc2626;">${window.escapeHtml(cleanReturnNo)}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Customer ID:</td>
                  <td class="a4-meta-val">${window.escapeHtml(customerId)}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Orig Invoice #:</td>
                  <td class="a4-meta-val">${window.escapeHtml(saleVoucherRef || 'N/A')}</td>
                </tr>
                <tr>
                  <td class="a4-meta-lbl">Refund Mode:</td>
                  <td class="a4-meta-val font-bold">${window.escapeHtml(refundMode || 'Credit')} Refund</td>
                </tr>
              </table>
            </div>
          </div>

          <!-- Bill To / Return Info Row -->
          <div class="a4-parties-row">
            <div class="a4-party-box">
              <div class="navy-bar-header" style="background: #1e293b;">Customer / Party:</div>
              <div class="a4-party-content">
                <div class="a4-party-name">${window.escapeHtml(cleanCustomer)}</div>
                <div>${window.escapeHtml(currentReturnObj.companyName || selectedCust.companyName || cleanCustomer)}</div>
                <div>${window.escapeHtml(cleanCustArea || 'Main Market')}</div>
                <div>${window.escapeHtml(currentReturnObj.cityName || selectedCust.cityName || 'Wah Cantt, Punjab')}</div>
                <div>${cleanCustPhone ? ('Phone: ' + window.escapeHtml(cleanCustPhone)) : ''}</div>
              </div>
            </div>
            <div class="a4-party-box">
              <div class="navy-bar-header" style="background: #1e293b;">Return Voucher Details:</div>
              <div class="a4-party-content">
                <div class="a4-party-name">${window.escapeHtml(refundMode || 'Credit')} Return</div>
                <div>Original Bill Ref: <strong>${window.escapeHtml(saleVoucherRef || 'Direct Stock Return')}</strong></div>
                <div>Items Returned: <strong>${realCount} items (${totalPieces} pcs)</strong></div>
                <div>Reason: ${window.escapeHtml(currentReturnObj.description || currentReturnObj.returnReason || 'Stock Restocked to Inventory')}</div>
                <div>Stock Status: Restocked to Active Inventory</div>
              </div>
            </div>
          </div>

          <!-- Metadata Strip -->
          <table class="a4-meta-strip-table">
            <thead>
              <tr>
                <th style="width: 17%;">Processed By</th>
                <th style="width: 17%;">Return Channel</th>
                <th style="width: 17%;">Stock Action</th>
                <th style="width: 17%;">Refund Mode</th>
                <th style="width: 16%;">Return Date</th>
                <th style="width: 16%;">Entry Date</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${window.escapeHtml(currentReturnObj.bookedBy || 'Shahzaib Traders')}</td>
                <td>Store Counter</td>
                <td>Restocked to Inventory</td>
                <td>${refundMode || 'Credit'}</td>
                <td>${formattedDate}</td>
                <td>${formattedDate}</td>
              </tr>
            </tbody>
          </table>

          <!-- Items Table -->
          <div class="a4-table-wrapper">
            <table class="a4-items-table">
              <thead>
                <tr>
                  <th style="width: 14%;">Item #</th>
                  <th style="width: 48%;">Description</th>
                  <th style="width: 10%; text-align: center;">Qty</th>
                  <th style="width: 14%; text-align: right;">Return Rate</th>
                  <th style="width: 14%; text-align: right;">Line Total</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRows}
              </tbody>
            </table>
          </div>

          <!-- Bottom Split: Notes & Totals -->
          <div class="a4-bottom-split-row">
            <div class="a4-notes-box-wrapper">
              <div class="navy-bar-header" style="background: #1e293b;">Special Notes and Instructions</div>
              <div class="a4-notes-box-content">
                ${window.escapeHtml(terms)}
                ${currentReturnObj.description ? `<div style="margin-top: 6px; font-weight: 700; color: #dc2626;">* Remarks: ${window.escapeHtml(currentReturnObj.description)}</div>` : ''}
              </div>
            </div>
            <div class="a4-totals-wrapper">
              <table class="a4-totals-table">
                ${(deduction > 0) ? `
                <tr>
                  <td class="a4-tot-lbl">Subtotal</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">${calculatedGross.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                <tr>
                  <td class="a4-tot-lbl">Deduction</td>
                  <td class="a4-tot-curr">Rs</td>
                  <td class="a4-tot-val">-${deduction.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>` : ''}
                <tr class="total-highlight-row" style="background: #fef2f2;">
                  <td class="a4-tot-lbl" style="color: #b91c1c; font-weight: 800;">TOTAL REFUND</td>
                  <td class="a4-tot-curr" style="color: #b91c1c;">Rs</td>
                  <td class="a4-tot-val" style="color: #b91c1c; font-weight: 900;">${totalRefund.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                <tr class="balance-highlight-row">
                  <td class="a4-tot-lbl">Disbursement Mode</td>
                  <td class="a4-tot-curr"></td>
                  <td class="a4-tot-val" style="color: #15803d; font-weight: 800;">${refundMode === 'Cash' ? 'Cash Handed Over' : 'Credited to Ledger'}</td>
                </tr>
              </table>
            </div>
          </div>
        </div>

        <!-- Pinned Bottom Footer -->
        <footer class="a4-footer">
          <div class="a4-checks-payable">${window.escapeHtml(checksNote)}</div>
          <div class="a4-thank-you">Thank you for your business!</div>
          <div class="a4-enquiries">${window.escapeHtml(enquiriesNote)}</div>
          <div class="a4-footer-divider"></div>
          <div class="a4-footer-address">${window.escapeHtml(address)}</div>
          <div class="a4-footer-contacts">Tel: ${window.escapeHtml(phone)}${taxNumber ? ' • NTN: ' + window.escapeHtml(taxNumber) : ''}${email ? ' • Email: ' + window.escapeHtml(email) : ''}</div>
        </footer>
      </div>
    `;
  }

  function renderReturnPrintStudioPreview() {
    if (!retEl.receiptArea) return;
    const data = getReturnPrintStudioValues();
    const tpl = returnPrintStudioState.template;

    if (tpl === 'a4') {
      retEl.receiptArea.innerHTML = renderA4ReturnBill(data);
    } else {
      retEl.receiptArea.innerHTML = renderThermalReturnBill(data);
    }
  }

  function doPrintReturnBill() {
    const tpl = returnPrintStudioState.template;
    const width = returnPrintStudioState.paperWidth || '80mm';

    // Clean up any legacy injected style tags
    const legacyStyle = document.getElementById('saleBillDynamicPrintStyle');
    if (legacyStyle) legacyStyle.remove();

    let contentHtml = retEl.receiptArea ? retEl.receiptArea.innerHTML : '';
    if (!contentHtml || !contentHtml.trim()) {
      const data = getReturnPrintStudioValues();
      if (tpl === 'a4') contentHtml = renderA4ReturnBill(data);
      else contentHtml = renderThermalReturnBill(data);
    }

    document.body.classList.add('printing-return-bill');

    printIsolatedHtml(contentHtml, { template: tpl, paperWidth: width, title: 'Sale Return' });

    const cleanup = () => {
      document.body.classList.remove('printing-return-bill');
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 2500);
  }

  async function openReturnReceiptModal(data) {
    if (!retEl.modalReceipt || !retEl.receiptArea) return;
    const items = data.items || [];

    // Load Live Settings configured in Settings
    let cfg = {
      title: 'SHAHZAIB TRADERS',
      subtitle: 'Dealers in Electrical Goods & Accessories',
      address: 'Main Bazar, Electrical Market, Lahore',
      phone: '0300-1234567',
      footer: 'Thank you for your business!\nGoods once sold cannot be returned without bill.\nNo warranty on burnt or short-circuit electrical items.',
      paperSize: '80mm',
      autoPrint: false
    };

    try {
      let set = null;
      if (window.settingsAPI?.getSettings) {
        set = await window.settingsAPI.getSettings();
      } else if (window.appData?.settings) {
        set = window.appData.settings;
      }
      if (set) {
        if (set.receiptHeaderTitle || set.storeName) cfg.title = set.receiptHeaderTitle || set.storeName;
        if (set.receiptSubtitle) cfg.subtitle = set.receiptSubtitle;
        if (set.address) cfg.address = set.address;
        if (set.contactPhone) cfg.phone = set.contactPhone;
        if (set.taxNumber || set.ntn || set.strn) cfg.taxNumber = set.taxNumber || set.ntn || set.strn;
        if (set.invoiceTerms) cfg.invoiceTerms = set.invoiceTerms;
        if (set.receiptFooterNote) cfg.footer = set.receiptFooterNote;
        if (set.paperSize) cfg.paperSize = set.paperSize;
        if (set.autoPrintVoucher === 'true') cfg.autoPrint = true;
      }
    } catch (err) {
      console.warn('Could not load settings for return receipt:', err);
    }

    returnPrintStudioState.r = data;
    returnPrintStudioState.items = items;
    returnPrintStudioState.cfg = cfg;

    // Restore saved template & roll width
    try {
      const savedTpl = localStorage.getItem('sale_return_template') || localStorage.getItem('sale_bill_template');
      if (savedTpl && ['a4', 'thermal'].includes(savedTpl)) {
        returnPrintStudioState.template = savedTpl;
      } else if (cfg.paperSize === 'A4') {
        returnPrintStudioState.template = 'a4';
      } else {
        returnPrintStudioState.template = 'thermal';
      }
      const savedWidth = localStorage.getItem('sale_thermal_width') || (cfg.paperSize === '58mm' ? '58mm' : '80mm');
      if (savedWidth && ['80mm', '58mm'].includes(savedWidth)) {
        returnPrintStudioState.paperWidth = savedWidth;
        if (retEl.thermalWidthSelect) retEl.thermalWidthSelect.value = savedWidth;
      }
    } catch (_) {}

    // Update Toolbar Controls
    if (retEl.tplButtons) {
      retEl.tplButtons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tpl === returnPrintStudioState.template);
      });
    }
    if (retEl.thermalWidthBox) {
      retEl.thermalWidthBox.style.display = (returnPrintStudioState.template === 'thermal') ? 'inline-flex' : 'none';
    }
    if (retEl.thermalWidthSelect) {
      retEl.thermalWidthSelect.value = returnPrintStudioState.paperWidth;
    }
    if (retEl.printStudioBadge) {
      const rNo = data.returnNo || 'SR';
      const cName = data.partyTitle || 'Customer';
      retEl.printStudioBadge.textContent = `Return Memo: ${rNo} • ${cName}`;
    }

    // Render Preview
    renderReturnPrintStudioPreview();

    // Show Studio Modal
    retEl.modalReceipt.classList.remove('hidden');

    if (cfg.autoPrint) {
      setTimeout(() => {
        doPrintReturnBill();
      }, 350);
    }
  }

  async function openReturnHistoryModal() {
    if (!retEl.modalHistory) return;
    try {
      let list = [];
      if (window.salesReturnAPI?.getReturns) {
        list = await window.salesReturnAPI.getReturns();
      }
      returnState.returnsList = list || [];
      renderReturnHistoryList(returnState.returnsList);
      retEl.modalHistory.classList.remove('hidden');
    } catch (err) {
      console.error('Failed to load return history:', err);
    }
  }

  function renderReturnHistoryList(list) {
    if (!retEl.historyTableBody) return;
    retEl.historyTableBody.innerHTML = '';

    if (!list || list.length === 0) {
      retEl.historyTableBody.innerHTML = `
        <tr><td colspan="7" class="text-center" style="padding: 24px; color: var(--text-secondary);">No sales returns recorded yet.</td></tr>
      `;
      return;
    }

    list.forEach(r => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="font-num font-bold text-danger">${r.returnNo}</td>
        <td class="font-num">${r.entryDate || '-'}</td>
        <td class="font-bold">${window.escapeHtml(r.partyTitle || 'Customer')}</td>
        <td class="font-num text-center">${r.saleVoucherRef || '-'}</td>
        <td class="font-num text-center">${r.totalItems || 1}</td>
        <td class="font-num text-right font-bold text-danger">Rs ${Number(r.totalAmount || 0).toFixed(2)}</td>
        <td class="text-center" style="white-space: nowrap;">
          <button type="button" class="btn btn-secondary btn-sm" style="padding: 2px 8px; font-size: 11px;" onclick="window.SalesModule.reprintReturn('${r.id}')" title="Reprint Memo">🖨️ Memo</button>
          <button type="button" class="btn btn-primary btn-sm" style="padding: 2px 8px; font-size: 11px; margin-left: 4px; background: #dc2626; border-color: #dc2626;" onclick="window.SalesModule.editReturn('${r.id}')" title="Edit Return">✏️ Edit</button>
          <button type="button" class="btn btn-danger btn-sm" style="padding: 2px 8px; font-size: 11px; margin-left: 4px;" onclick="window.SalesModule.deleteReturnPrompt('${r.id}')" title="Delete Return">🗑️</button>
        </td>
      `;
      retEl.historyTableBody.appendChild(tr);
    });
  }

  // ========================================================
  // SALE RETURN MASTER TABLE & MODAL CONTROLS
  // ========================================================
  async function openAddReturnModal(returnToEdit = null) {
    if (!returnToEdit) {
      resetReturnForm();
      await loadNextReturnNo();
    }
    if (retEl.modalReturnVoucherNoDisplay) {
      retEl.modalReturnVoucherNoDisplay.textContent = retEl.voucherNo?.value || returnState.returnNo || 'SR-0001';
    }
    if (retEl.modalAddReturn) {
      retEl.modalAddReturn.classList.remove('hidden');
      setTimeout(() => retEl.productSearchInput?.focus(), 100);
    }
  }

  function closeAddReturnModal() {
    if (retEl.modalAddReturn) retEl.modalAddReturn.classList.add('hidden');
  }

  async function loadAndRenderReturnsTable() {
    try {
      let returns = [];
      if (window.salesReturnAPI?.getReturns) {
        returns = await window.salesReturnAPI.getReturns();
      } else {
        returns = window.appData?.sales_returns || [];
      }
      returnState.returnsList = Array.isArray(returns) ? returns : [];
      if (retEl.historyTableBody) {
        renderReturnHistoryList(returnState.returnsList);
      }
      applyReturnsFilter();
    } catch (err) {
      console.error('Failed to load returns list:', err);
    }
  }

  function applyReturnsFilter() {
    if (!retEl.returnsMasterTableBody) return;
    const q = (retEl.returnFilterSearch?.value || '').trim().toLowerCase();
    const dateVal = retEl.returnFilterDate?.value || '';
    const modeVal = retEl.returnFilterMode?.value || '';

    const filtered = (returnState.returnsList || []).filter(r => {
      if (q) {
        const rNo = (r.returnNo || '').toLowerCase();
        const ref = (r.saleVoucherRef || '').toLowerCase();
        const party = (r.partyTitle || '').toLowerCase();
        if (!rNo.includes(q) && !ref.includes(q) && !party.includes(q)) return false;
      }
      if (dateVal) {
        const rDate = (r.entryDate || '').slice(0, 10);
        if (rDate !== dateVal) return false;
      }
      if (modeVal) {
        const rMode = (r.refundMode || '').toLowerCase();
        if (rMode !== modeVal.toLowerCase()) return false;
      }
      return true;
    });

    renderReturnsMasterTable(filtered);
  }

  function resetReturnsFilters() {
    if (retEl.returnFilterSearch) retEl.returnFilterSearch.value = '';
    if (retEl.returnFilterDate) retEl.returnFilterDate.value = '';
    if (retEl.returnFilterMode) retEl.returnFilterMode.value = '';
    applyReturnsFilter();
  }

  function renderReturnsMasterTable(list) {
    if (!retEl.returnsMasterTableBody) return;
    retEl.returnsMasterTableBody.innerHTML = '';

    if (retEl.returnResultsCounter) {
      retEl.returnResultsCounter.textContent = `${list.length} Return${list.length === 1 ? '' : 's'}`;
    }

    if (!window.salesReturnPagination && window.createTablePagination) {
      window.salesReturnPagination = window.createTablePagination({
        container: '#salesReturnView .return-grid-container',
        tbody: retEl.returnsMasterTableBody,
        emptyStateEl: retEl.returnsEmptyState,
        onRenderPage: (slice, startIdx) => {
          retEl.returnsMasterTableBody.innerHTML = '';
          slice.forEach((r, idx) => {
            const globalSr = startIdx + idx + 1;
            const modeBadge = (r.refundMode === 'Cash')
              ? '<span class="badge-condition-good" style="background: #dcfce7; color: #166534;">Cash</span>'
              : '<span class="badge-price-pill" style="font-size: 11px; background: #e0f2fe; color: #0369a1;">Credit</span>';

            const menuId = `retMenu_${r.id || globalSr}`;

            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td class="text-center font-num text-secondary">${globalSr}</td>
              <td class="text-center font-num font-bold text-danger">${window.escapeHtml(r.returnNo || '-')}</td>
              <td class="text-center font-num">${r.entryDate || '-'}</td>
              <td class="text-center font-num font-bold text-primary">${window.escapeHtml(r.saleVoucherRef || '-')}</td>
              <td class="font-bold text-ellipsis" title="${window.escapeHtml(r.partyTitle || '-')}">${window.escapeHtml(r.partyTitle || 'Customer')}</td>
              <td class="text-center font-num font-bold">${r.totalItems || 1}</td>
              <td class="text-right font-num font-bold text-danger">Rs ${Number(r.totalAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              <td class="text-center">${modeBadge}</td>
              <td class="text-center">
                <div class="dots-wrapper">
                  <button type="button" class="btn-dots" onclick="window.toggleRowMenu(event, '${menuId}')" title="Actions">
                    ⋮
                  </button>
                  <div id="${menuId}" class="action-menu hidden">
                    <button type="button" class="action-item" onclick="window.SalesModule.reprintReturn('${r.id}')">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="6 9 6 2 18 2 18 9"></polyline>
                        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                        <rect x="6" y="14" width="12" height="8"></rect>
                      </svg>
                      <span>Print Return Memo</span>
                    </button>
                    <button type="button" class="action-item" onclick="window.SalesModule.editReturn('${r.id}')">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                      </svg>
                      <span>Edit Return</span>
                    </button>
                    <button type="button" class="action-item action-danger" onclick="window.SalesModule.deleteReturnPrompt('${r.id}')">
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                      </svg>
                      <span>Delete Return</span>
                    </button>
                  </div>
                </div>
              </td>
            `;
            retEl.returnsMasterTableBody.appendChild(tr);
          });
        }
      });
    }

    if (window.salesReturnPagination) {
      window.salesReturnPagination.setItems(list, false);
      return;
    }

    if (list.length === 0) {
      if (retEl.returnsEmptyState) retEl.returnsEmptyState.style.display = 'flex';
      return;
    }

    if (retEl.returnsEmptyState) retEl.returnsEmptyState.style.display = 'none';

    list.forEach((r, idx) => {
      const modeBadge = (r.refundMode === 'Cash')
        ? '<span class="badge-condition-good" style="background: #dcfce7; color: #166534;">Cash</span>'
        : '<span class="badge-price-pill" style="font-size: 11px; background: #e0f2fe; color: #0369a1;">Credit</span>';

      const menuId = `retMenu_${r.id || idx}`;

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="text-center font-num text-secondary">${idx + 1}</td>
        <td class="text-center font-num font-bold text-danger">${window.escapeHtml(r.returnNo || '-')}</td>
        <td class="text-center font-num">${r.entryDate || '-'}</td>
        <td class="text-center font-num font-bold text-primary">${window.escapeHtml(r.saleVoucherRef || '-')}</td>
        <td class="font-bold text-ellipsis" title="${window.escapeHtml(r.partyTitle || '-')}">${window.escapeHtml(r.partyTitle || 'Customer')}</td>
        <td class="text-center font-num font-bold">${r.totalItems || 1}</td>
        <td class="text-right font-num font-bold text-danger">Rs ${Number(r.totalAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="text-center">${modeBadge}</td>
        <td class="text-center">
          <div class="dots-wrapper">
            <button type="button" class="btn-dots" onclick="window.toggleRowMenu(event, '${menuId}')" title="Actions">
              ⋮
            </button>
            <div id="${menuId}" class="action-menu hidden">
              <button type="button" class="action-item" onclick="window.SalesModule.reprintReturn('${r.id}')">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 6 2 18 2 18 9"></polyline>
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                  <rect x="6" y="14" width="12" height="8"></rect>
                </svg>
                <span>Print Return Memo</span>
              </button>
              <button type="button" class="action-item" onclick="window.SalesModule.editReturn('${r.id}')">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                </svg>
                <span>Edit Return</span>
              </button>
              <button type="button" class="action-item action-danger" onclick="window.SalesModule.deleteReturnPrompt('${r.id}')">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6"></polyline>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                </svg>
                <span>Delete Return</span>
              </button>
            </div>
          </div>
        </td>
      `;
      retEl.returnsMasterTableBody.appendChild(tr);
    });
  }

  async function editReturn(id) {
    const ret = (returnState.returnsList || []).find(r => String(r.id) === String(id) || String(r.returnNo) === String(id));
    if (!ret) {
      if (window.showToast) window.showToast('Return record not found', 'error');
      return;
    }
    returnState.returnId = ret.id;
    returnState.returnNo = ret.returnNo;
    let items = [];
    try {
      items = typeof ret.itemsJson === 'string' ? JSON.parse(ret.itemsJson) : (ret.items || []);
    } catch (e) {
      items = [];
    }
    if (!items.length && window.salesReturnAPI?.getReturn) {
      try {
        const full = await window.salesReturnAPI.getReturn(id);
        if (full?.items?.length) items = full.items;
      } catch (_) {}
    }
    returnState.items = Array.isArray(items) ? [...items] : [];

    if (retEl.voucherNo) retEl.voucherNo.value = ret.returnNo || '';
    if (retEl.entryDate) retEl.entryDate.value = (ret.entryDate || '').slice(0, 10);
    if (retEl.originalBillRef) retEl.originalBillRef.value = ret.saleVoucherRef || '';
    if (retEl.refundMode) retEl.refundMode.value = ret.refundMode || 'Credit';

    // Properly restore party selection so it is not lost on edit
    if (ret.partyId && ret.partyId !== 'walk-in') {
      if (retEl.customerSelect) retEl.customerSelect.value = ret.partyId;
      selectReturnCustomer(ret.partyId);
    } else {
      if (retEl.customerSelect) retEl.customerSelect.value = '';
      selectReturnCustomer('');
    }

    const custName = document.getElementById('returnCustomerName');
    if (custName && ret.partyTitle) custName.value = ret.partyTitle;
    const custPhone = document.getElementById('returnCustomerPhone');
    if (custPhone && ret.customerPhone) custPhone.value = ret.customerPhone;
    const remInput = document.getElementById('returnRemarksInput');
    if (remInput) remInput.value = ret.description || '';

    // Reconstruct items listPrice and discount fields if missing
    let catalogGross = 0;
    let totalDiscAmt = 0;
    returnState.items.forEach(it => {
      const rate = Number(it.returnRate || 0);
      if (!it.listPrice) it.listPrice = rate;
      if (!it.discountType) it.discountType = 'percent';
      if (it.discountValue === undefined) it.discountValue = 0;
      if (it.discountPercent === undefined) it.discountPercent = 0;
      if (it.discountAmount === undefined) it.discountAmount = 0;
      if (it.netAmount === undefined) it.netAmount = Number(it.totalQty || 0) * rate;
      catalogGross += (Number(it.listPrice || 0) * Number(it.totalQty || 0));
      totalDiscAmt += Number(it.discountAmount || 0);
    });

    const savedTotal = Number(ret.totalAmount || 0);
    const deduction = Math.max(0, Math.round((catalogGross - savedTotal) * 100) / 100);
    const discInput = document.getElementById('returnSpecialDeduction');
    if (discInput) discInput.value = deduction;
    const discPctInput = document.getElementById('returnSpecialDiscountPercent');
    if (discPctInput) {
      const avgPct = catalogGross > 0 ? ((deduction / catalogGross) * 100) : 0;
      discPctInput.value = avgPct > 0 ? (Number.isInteger(avgPct) ? avgPct : Number(avgPct.toFixed(2))) : 0;
    }

    renderReturnItemsTable();
    updateReturnTotals();
    updateReturnSlipMeta();

    // Close Return History modal if open and switch to Return subview
    if (retEl.modalHistory) retEl.modalHistory.classList.add('hidden');
    switchSaleSubTab('return');
    const returnPage = document.getElementById('returnEntryPage');
    if (returnPage) returnPage.scrollTop = 0;
    if (window.showToast) window.showToast(`Return Voucher ${ret.returnNo} loaded for editing`, 'info');
  }

  function onActivateReturn() {
    populateReturnCustomers();
    initReturnPosCatalog();
    if (!returnState.returnNo) loadNextReturnNo();
  }

  function initReturnModule() {
    initReturnElements();
    initSubTabs();

    if (retEl.entryDate) retEl.entryDate.value = new Date().toISOString().slice(0, 10);

    // Modal controls for Add Sale Return
    if (retEl.btnOpenAddReturnModal) retEl.btnOpenAddReturnModal.addEventListener('click', () => openAddReturnModal());
    if (retEl.btnCloseAddReturnModal) retEl.btnCloseAddReturnModal.addEventListener('click', closeAddReturnModal);
    if (retEl.btnCancelAddReturnModal) retEl.btnCancelAddReturnModal.addEventListener('click', closeAddReturnModal);

    // Filter controls for Returns Master Table
    if (retEl.returnFilterSearch) retEl.returnFilterSearch.addEventListener('input', applyReturnsFilter);
    if (retEl.returnFilterDate) retEl.returnFilterDate.addEventListener('change', applyReturnsFilter);
    if (retEl.btnReturnFilterToday) {
      retEl.btnReturnFilterToday.addEventListener('click', () => {
        if (retEl.returnFilterDate) {
          retEl.returnFilterDate.value = new Date().toISOString().split('T')[0];
          applyReturnsFilter();
        }
      });
    }
    if (retEl.btnReturnFilterAll) {
      retEl.btnReturnFilterAll.addEventListener('click', () => {
        if (retEl.returnFilterDate) {
          retEl.returnFilterDate.value = '';
          applyReturnsFilter();
        }
      });
    }
    if (retEl.returnFilterMode) retEl.returnFilterMode.addEventListener('change', applyReturnsFilter);
    if (retEl.btnReturnResetFilters) retEl.btnReturnResetFilters.addEventListener('click', resetReturnsFilters);

    // Buttons
    if (retEl.btnNew) retEl.btnNew.addEventListener('click', resetReturnForm);
    if (retEl.btnSave) retEl.btnSave.addEventListener('click', saveSaleReturn);
    if (retEl.btnHistory) retEl.btnHistory.addEventListener('click', openReturnHistoryModal);
    if (retEl.btnPrint) {
      retEl.btnPrint.addEventListener('click', () => {
        if (returnState.items.length === 0) {
          if (window.appAlert) window.appAlert('Add returned items before printing.', 'Empty Return Slip');
          return;
        }
        let totalPieces = 0;
        let grossRefund = 0;
        returnState.items.forEach(it => {
          totalPieces += Number(it.totalQty || 0);
          grossRefund += Number(it.netAmount || 0);
        });
        const custNameInput = document.getElementById('returnCustomerName');
        const typedName = custNameInput?.value?.trim();
        const partyTitle = typedName || returnState.selectedCustomer?.name || returnState.selectedCustomer?.partyTitle || returnState.selectedCustomer?.title || 'Walk-in Customer';
        openReturnReceiptModal({
          returnNo: retEl.voucherNo?.value || 'SR-0001',
          entryDate: retEl.entryDate?.value || new Date().toISOString().slice(0, 10),
          partyTitle: partyTitle,
          saleVoucherRef: retEl.originalBillRef?.value || '',
          refundMode: retEl.refundMode?.value || 'Credit',
          totalPieces,
          totalAmount: grossRefund,
          items: returnState.items
        });
      });
    }

    // Party Type Selection
    if (retEl.partyTypeSelect) {
      retEl.partyTypeSelect.addEventListener('change', (e) => {
        selectReturnPartyType(e.target.value);
      });
    }

    // Refund Mode Selection
    if (retEl.refundMode) {
      retEl.refundMode.addEventListener('change', updateReturnTotals);
    }

    // Customer Selection & Quick Walk-In
    if (retEl.customerSelect) {
      retEl.customerSelect.addEventListener('change', (e) => {
        selectReturnCustomer(e.target.value);
      });
    }
    const btnQuickWalkIn = document.getElementById('btnReturnQuickWalkIn');
    if (btnQuickWalkIn) {
      btnQuickWalkIn.addEventListener('click', () => {
        if (retEl.customerSelect) retEl.customerSelect.value = '';
        selectReturnCustomer('');
      });
    }

    // Clear Return Slip
    const btnClearCart = document.getElementById('btnReturnClearCart');
    if (btnClearCart) {
      btnClearCart.addEventListener('click', async () => {
        if (returnState.items.length === 0) return;
        if (await (window.appConfirm ? window.appConfirm('Are you sure you want to clear all returned items?', 'Clear Return Slip') : Promise.resolve(true))) {
          returnState.items = [];
          renderReturnItemsTable();
          updateReturnTotals();
          if (window.showToast) window.showToast('Return slip cleared', 'info');
        }
      });
    }

    // Product Lookup (F1) buttons
    const btnReturnF1 = document.getElementById('btnReturnF1ProductLookup');
    if (btnReturnF1) {
      btnReturnF1.addEventListener('click', () => openProductLookupModal());
    }

    // Special Deduction & Discount Inputs
    const retSpecPct = document.getElementById('returnSpecialDiscountPercent');
    const retSpecAmt = document.getElementById('returnSpecialDeduction');
    if (retSpecPct) {
      retSpecPct.addEventListener('input', (e) => {
        const pct = Number(e.target.value) || 0;
        applyReturnSpecialDiscountToCart(pct, true, 'percent');
      });
    }
    if (retSpecAmt) {
      retSpecAmt.addEventListener('input', (e) => {
        let gross = 0;
        returnState.items.forEach(it => {
          const lp = Number(it.listPrice || it.returnRate || 0);
          gross += (lp * Number(it.totalQty || 0));
        });
        const amt = Number(e.target.value) || 0;
        const pct = gross > 0 ? (amt / gross) * 100 : 0;
        applyReturnSpecialDiscountToCart(pct, true, 'amount');
      });
    }

    // Product Selection dropdown
    if (retEl.productSelect) {
      retEl.productSelect.addEventListener('change', (e) => {
        const opt = e.target.selectedOptions[0];
        if (opt && opt.dataset.product) {
          try {
            selectReturnProduct(JSON.parse(opt.dataset.product));
          } catch (err) {}
        }
      });
    }

    // Product Code input
    if (retEl.itemCode) {
      retEl.itemCode.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const code = retEl.itemCode.value.trim().toLowerCase();
          const p = (window.appData?.products || []).find(x => String(x.code).toLowerCase() === code);
          if (p) selectReturnProduct(p);
        }
      });
    }

    // Search button (F1)
    if (retEl.btnFindProduct) {
      retEl.btnFindProduct.addEventListener('click', () => {
        openProductLookupModal();
      });
    }

    // Rate pills (Wholesale & Retail)
    if (retEl.wholesalePill) {
      retEl.wholesalePill.addEventListener('click', () => {
        if (returnState.selectedProduct) {
          if (retEl.rateInput) retEl.rateInput.value = Number(returnState.selectedProduct.wholesalePrice || 0).toFixed(2);
          updateReturnLineCalculations();
        }
      });
    }
    if (retEl.retailPill) {
      retEl.retailPill.addEventListener('click', () => {
        if (returnState.selectedProduct) {
          if (retEl.rateInput) retEl.rateInput.value = Number(returnState.selectedProduct.retailPrice || 0).toFixed(2);
          updateReturnLineCalculations();
        }
      });
    }

    // Quantity & Rate inputs
    if (retEl.packQty) retEl.packQty.addEventListener('input', updateReturnLineCalculations);
    if (retEl.unitQty) retEl.unitQty.addEventListener('input', updateReturnLineCalculations);
    if (retEl.rateInput) retEl.rateInput.addEventListener('input', updateReturnLineCalculations);

    // Add Item button & Enter
    if (retEl.btnAddItem) retEl.btnAddItem.addEventListener('click', addCurrentReturnItem);
    if (retEl.rateInput) {
      retEl.rateInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addCurrentReturnItem();
        }
      });
    }

    // Receipt Modal Close & Print
    if (retEl.btnCloseReceipt) {
      retEl.btnCloseReceipt.addEventListener('click', () => {
        if (retEl.modalReceipt) retEl.modalReceipt.classList.add('hidden');
      });
    }
    if (retEl.btnDoPrintReceipt) {
      retEl.btnDoPrintReceipt.addEventListener('click', () => {
        doPrintReturnBill();
      });
    }

    if (retEl.tplButtons) {
      retEl.tplButtons.forEach(btn => {
        btn.addEventListener('click', () => {
          const tpl = btn.dataset.tpl;
          if (!tpl) return;
          returnPrintStudioState.template = tpl;
          try {
            localStorage.setItem('sale_return_template', tpl);
          } catch (_) {}
          retEl.tplButtons.forEach(b => b.classList.toggle('active', b === btn));
          if (retEl.thermalWidthBox) {
            retEl.thermalWidthBox.style.display = (tpl === 'thermal') ? 'inline-flex' : 'none';
          }
          renderReturnPrintStudioPreview();
        });
      });
    }

    if (retEl.thermalWidthSelect) {
      retEl.thermalWidthSelect.addEventListener('change', (e) => {
        returnPrintStudioState.paperWidth = e.target.value;
        try {
          localStorage.setItem('sale_thermal_width', e.target.value);
        } catch (_) {}
        renderReturnPrintStudioPreview();
      });
    }

    // History Modal Close & Search
    if (retEl.btnCloseHistory) {
      retEl.btnCloseHistory.addEventListener('click', () => {
        if (retEl.modalHistory) retEl.modalHistory.classList.add('hidden');
        if (retEl.modalAddReturn) retEl.modalAddReturn.classList.add('hidden');
      });
    }
    if (retEl.historySearchInput) {
      retEl.historySearchInput.addEventListener('input', () => {
        const q = retEl.historySearchInput.value.trim().toLowerCase();
        const filtered = returnState.returnsList.filter(r =>
          (r.returnNo || '').toLowerCase().includes(q) ||
          (r.partyTitle || '').toLowerCase().includes(q) ||
          (r.saleVoucherRef || '').toLowerCase().includes(q)
        );
        renderReturnHistoryList(filtered);
      });
    }

    loadAndRenderReturnsTable();
  }

  function loadEstimateIntoBill(customerName, customerPhone, items = []) {
    switchSaleSubTab('sale');

    if (el.customerName) el.customerName.value = customerName || 'Walk-in Customer';
    if (el.customerPhone) el.customerPhone.value = customerPhone || '';

    saleState.items = [];

    const products = window.appData?.products || [];
    for (const item of items) {
      const p = products.find(prod => prod.id === item.productId || prod.code === item.productCode) || {
        id: item.productId || '',
        code: item.productCode || '',
        titleEng: item.productTitle || '',
        purchasePrice: 0,
        wholesalePrice: item.rate || 0,
        retailPrice: item.rate || 0,
        packSize: 1
      };

      const packSize = Number(p.packSize) || 1;
      const totalQty = Number(item.qty || item.totalQty || 1);
      const pQty = Math.floor(totalQty / packSize);
      const uQty = totalQty % packSize;
      const rate = Number(item.rate || item.salePrice || 0);
      const netAmount = totalQty * rate;

      saleState.items.push({
        id: `si-${Date.now()}-${saleState.items.length + 1}`,
        productId: p.id,
        productCode: p.code,
        productTitle: p.titleEng,
        packSize,
        packQty: pQty > 0 ? pQty : (packSize > 1 ? 0 : totalQty),
        unitQty: pQty > 0 ? uQty : (packSize > 1 ? totalQty : 0),
        totalQty,
        purchasePrice: Number(p.purchasePrice || 0),
        wholesalePrice: Number(p.wholesalePrice || 0),
        retailPrice: Number(p.retailPrice || 0),
        salePrice: rate,
        discountPercent: 0,
        discountAmount: 0,
        netAmount
      });
    }

    renderItemsTable();
    updateVoucherTotals();
    renderPosProductCatalog();
    updateSlipMeta();
    updateRightPanelVisibility();
    const countBadge = document.getElementById('posCartCountBadge');
    if (countBadge) countBadge.textContent = saleState.items.length;
  }

  // ========================================================
  // PUBLIC EXPORTS
  // ========================================================
  window.SalesModule = {
    init: () => {
      initSalesModule();
      initReturnModule();
    },
    loadEstimateIntoBill,
    setProfitMethod,
    getProfitMethod: () => saleState.profitMethod,
    renderA4SaleBill,
    renderThermalSaleBill,
    renderA4ReturnBill,
    renderThermalReturnBill,
    renderA4ReturnBill,
    renderThermalReturnBill,
    switchSubTab: switchSaleSubTab,
    openAddSaleModal,
    closeAddSaleModal,
    openAddReturnModal,
    closeAddReturnModal,
    loadAndRenderSalesTable,
    loadAndRenderReturnsTable,
    editSale,
    editReturn,
    onActivate: async () => {
      await loadPartyTypes();
      if (currentSaleSubTab === 'return') {
        onActivateReturn();
        await loadAndRenderReturnsTable();
      } else {
        populateProductDropdown();
        if (!saleState.voucherNo) await loadNextVoucherNo();
        await loadAndRenderSalesTable();
        renderPosProductCatalog();
        updateSlipMeta();
        updateRightPanelVisibility();
        const countBadge = document.getElementById('posCartCountBadge');
        if (countBadge) countBadge.textContent = saleState.items ? saleState.items.length : 0;
      }
    },
    refresh: () => {
      populateProductDropdown();
      loadPartyTypes();
      populateReturnProducts();
      loadAndRenderSalesTable();
      loadAndRenderReturnsTable();
      renderPosProductCatalog();
      updateSlipMeta();
      if (saleState.selectedProduct) {
        const fresh = (window.appData?.products || []).find(p => p.id === saleState.selectedProduct.id || p.code === saleState.selectedProduct.code);
        if (fresh) {
          saleState.selectedProduct = fresh;
          if (el.availableStock) {
            el.availableStock.textContent = `${fresh.stockQty || 0} ${fresh.unitName || ''}`;
            el.availableStock.className = (Number(fresh.stockQty) > 0) ? 'badge-price-pill bg-green-pill font-num' : 'badge-price-pill bg-danger-pill font-num';
          }
        }
      }
    },
    selectProduct: (p) => {
      if (currentSaleSubTab === 'return') {
        selectReturnProduct(p);
      } else {
        selectProduct(p);
      }
    },
    selectReturnProduct,
    openRateChoiceModal,
    closeRateChoiceModal,
    confirmRateChoice,
    openProductLookupModal,
    closeProductLookupModal,
    selectF1Product,
    setBillPricingMode,
    toggleItemRate,
    changeItemRate,
    changeItemQty,
    changeItemDisc,
    changeItemDiscAmt,
    applyDiscountPercentToAll,
    applySpecialDiscountToCart,
    editItemPurDisc,
    clearBillCart,
    resetVoucher,
    saveSaleVoucher,
    openReceiptModal,
    adjustCartItemQty,
    addProductToCart,
    stepInputQty: (productId, delta) => {
      const p = (window.appData?.products || []).find(pr => String(pr.id) === String(productId) || String(pr.code) === String(productId));
      const stock = p ? Number(p.stockQty || 0) : 0;
      const inSlipItem = (saleState.items || []).find(it => String(it.productId) === String(productId) || (p && String(it.productCode) === String(p.code)));
      const inSlipQty = inSlipItem ? Number(inSlipItem.totalQty || 0) : 0;
      const inp = document.getElementById(`pos-qty-${productId}`);
      if (inp) {
        let val = Number(inp.value) || 1;
        val = val + delta;
        if (val < 1) val = 1;
        inp.value = val;
      }
    },
    handleAddClick: (productId) => {
      const inp = document.getElementById(`pos-qty-${productId}`);
      const qty = inp ? (Number(inp.value) || 1) : 1;
      addProductToCart(productId, qty);
    },
    setRowRate: (productId, mode) => {
      posCatalogState.rowRates[productId] = mode;
      const cartItem = (saleState.items || []).find(it => String(it.productId) === String(productId));
      if (cartItem) {
        const p = (window.appData?.products || []).find(pr => String(pr.id) === String(productId));
        if (p) {
          const rp = Number(p.retailPrice || 0);
          const wp = Number(p.wholesalePrice || 0);
          cartItem.salePrice = mode === 'wholesale' ? (wp || rp) : (rp || wp);
          cartItem.netAmount = cartItem.totalQty * cartItem.salePrice;
          renderItemsTable();
          updateVoucherTotals();
          updateSlipMeta();
        }
      }
      renderPosProductCatalog();
    },
    showPosRightView,
    changeSlipPage: (delta) => {
      const pageSize = saleState.slipPageSize || 10;
      const totalPages = Math.ceil(saleState.items.length / pageSize) || 1;
      const newPage = (saleState.slipCurrentPage || 1) + delta;
      if (newPage >= 1 && newPage <= totalPages) {
        saleState.slipCurrentPage = newPage;
        renderItemsTable();
      }
    },
    changeReturnSlipPage: (delta) => {
      const pageSize = returnState.slipPageSize || 10;
      const totalPages = Math.ceil(returnState.items.length / pageSize) || 1;
      const newPage = (returnState.slipCurrentPage || 1) + delta;
      if (newPage >= 1 && newPage <= totalPages) {
        returnState.slipCurrentPage = newPage;
        renderReturnItemsTable();
      }
    },
    removeItem: removeSaleItem,
    removeReturnItem,
    adjustReturnCartItemQty,
    changeReturnItemDisc,
    toggleReturnItemDiscType,
    applyReturnSpecialDiscountToCart,
    syncReturnSpecialDiscountInputsFromCart,
    setReturnItemCondition,
    updateReturnItemRate,
    setReturnItemQty,
    openReturnHistoryModal,
    openHistoryModal,
    changeHistoryPage: changeSalesHistoryPage,
    setHistoryPage: setSalesHistoryPage,
    resetReturnForm,
    saveSaleReturn,
    showReturnPosRightView,
    handleReturnAddClick: (productId) => {
      const inp = document.getElementById(`return-pos-qty-${productId}`);
      const qty = inp ? (Number(inp.value) || 1) : 1;
      addReturnProductToCart(productId, qty);
    },
    stepReturnInputQty: (productId, delta) => {
      const inp = document.getElementById(`return-pos-qty-${productId}`);
      if (inp) {
        let val = Number(inp.value) || 1;
        val = Math.max(1, val + delta);
        inp.value = val;
      }
    },
    setReturnRowRate: (productId, mode) => {
      posReturnCatalogState.rowRates[productId] = mode;
      const cartItem = (returnState.items || []).find(it => String(it.productId) === String(productId));
      if (cartItem) {
        const p = (window.appData?.products || []).find(pr => String(pr.id) === String(productId));
        if (p) {
          const rp = Number(p.retailPrice || 0);
          const wp = Number(p.wholesalePrice || 0);
          cartItem.returnRate = mode === 'wholesale' ? (wp || rp) : (rp || wp);
          cartItem.netAmount = cartItem.totalQty * cartItem.returnRate;
          renderReturnItemsTable();
          updateReturnTotals();
          updateReturnSlipMeta();
        }
      }
      renderReturnPosProductCatalog();
    },
    reprintSale: (id) => {
      const s = saleState.salesList.find(x => String(x.id) === String(id));
      if (s) {
        let items = [];
        try { items = typeof s.itemsJson === 'string' ? JSON.parse(s.itemsJson) : (s.items || []); } catch (e) {}
        openReceiptModal({ ...s, items });
      }
    },
    reprintReturn: async (id) => {
      let r = (returnState.returnsList || []).find(x => String(x.id) === String(id) || String(x.returnNo) === String(id));
      if (!r && window.salesReturnAPI?.getReturn) {
        try { r = await window.salesReturnAPI.getReturn(id); } catch (_) {}
      }
      if (r) {
        let items = [];
        try { items = typeof r.itemsJson === 'string' ? JSON.parse(r.itemsJson) : (r.items || []); } catch (e) {}
        if (!items.length && window.salesReturnAPI?.getReturn) {
          try {
            const full = await window.salesReturnAPI.getReturn(id);
            if (full?.items?.length) items = full.items;
          } catch (_) {}
        }
        openReturnReceiptModal({ ...r, items });
      }
    },
    convertEstimateToPaid,
    openSaleHistoryPopupModal,
    deleteSalePrompt: async (id) => {
      const s = (saleState.salesList || []).find(x => String(x.id) === String(id));
      const isEst = (s && s.billStatus === 'Estimated');
      const msg = isEst
        ? `Are you sure you want to delete Estimated Bill ${s?.voucherNo || ''}?\n(No inventory was deducted for this estimate.)`
        : 'Are you sure you want to delete this sale voucher?\nItems stock will be restored back to inventory!';

      if (!(await (window.appConfirm ? window.appConfirm(msg, 'Delete Sale') : Promise.resolve(true)))) return;
      window.salesAPI?.deleteSale(id).then(async () => {
        if (window.showToast) window.showToast(isEst ? 'Estimated bill deleted' : 'Sale deleted and stock restored', 'success');
        if (window.reloadFromDatabase) await window.reloadFromDatabase();
        if (window.ReportsModule && window.ReportsModule.reloadMasterData) {
          window.ReportsModule.reloadMasterData().catch(() => {});
        }
        await loadAndRenderSalesTable();
        if (el.modalHistory && !el.modalHistory.classList.contains('hidden')) {
          filterAndRenderModalHistory();
        }
      }).catch(err => {
        if (window.appAlert) window.appAlert('Delete failed: ' + err.message, 'Delete Error');
      });
    },
    deleteReturnPrompt: async (id) => {
      if (!(await (window.appConfirm ? window.appConfirm('Are you sure you want to delete this sale return voucher?\nNote: Returned items stock will be deducted back from inventory!', 'Delete Sale Return') : Promise.resolve(true)))) return;
      window.salesReturnAPI?.deleteReturn(id).then(async () => {
        if (window.showToast) window.showToast('Sale return deleted and stock deducted', 'success');
        if (window.reloadFromDatabase) await window.reloadFromDatabase();
        if (window.ReportsModule && window.ReportsModule.reloadMasterData) {
          window.ReportsModule.reloadMasterData().catch(() => {});
        }
        await loadAndRenderReturnsTable();
      }).catch(err => {
        if (window.appAlert) window.appAlert('Delete failed: ' + err.message, 'Delete Error');
      });
    },
    renderA4SaleBill,
    renderThermalSaleBill,
    renderA4ReturnBill,
    renderThermalReturnBill
  };

  window.addEventListener('cloud-sync-remote-change', (event) => {
    const changedTables = event.detail?.tables || [];
    if (!changedTables.some((table) => [
      'accounts',
      'sales',
      'purchases',
      'sales_returns',
      'products',
    ].includes(table))) {
      return;
    }

    Promise.resolve(window.SalesModule.refresh()).catch((error) => {
      console.error('[Sales] Failed to refresh after cloud change:', error);
    });
  });

  // Auto initialize on DOM ready
  document.addEventListener('DOMContentLoaded', () => {
    window.SalesModule.init();
  });

})();

