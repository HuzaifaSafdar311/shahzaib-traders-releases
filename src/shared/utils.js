
// ========================================================
// Universal Shared Reporting & Formatting Helpers
// ========================================================
function cleanText(val, fallback = '-') {
  if (val === null || val === undefined) return fallback;
  const s = String(val).trim();
  if (s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return fallback;
  return s;
}

function formatMoney(val, includeCurrency = true) {
  if (val === null || val === undefined || val === '') return includeCurrency ? 'Rs. 0.00' : '0.00';
  const num = Number(val);
  if (isNaN(num)) return includeCurrency ? 'Rs. 0.00' : '0.00';
  const formatted = num.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return includeCurrency ? `Rs. ${formatted}` : formatted;
}

function formatNumber(val, decimals = 0) {
  if (val === null || val === undefined || val === '') return '0';
  const num = Number(val);
  if (isNaN(num)) return '0';
  return num.toLocaleString('en-PK', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function formatDate(dStr, fallback = '-') {
  if (!dStr) return fallback;
  try {
    const raw = String(dStr).slice(0, 10);
    const parts = raw.split('-');
    if (parts.length === 3 && parts[0].length === 4) {
      const yr = parts[0];
      const monIdx = parseInt(parts[1], 10) - 1;
      const day = parts[2].padStart(2, '0');
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      if (monIdx >= 0 && monIdx < 12) {
        return `${day}-${months[monIdx]}-${yr}`;
      }
    }
    const d = new Date(dStr);
    if (isNaN(d.getTime())) return String(dStr);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const day = String(d.getDate()).padStart(2, '0');
    const mon = months[d.getMonth()];
    const yr = d.getFullYear();
    return `${day}-${mon}-${yr}`;
  } catch (_) {
    return String(dStr);
  }
}

if (typeof window !== 'undefined') {
  window.cleanText = cleanText;
  window.formatMoney = formatMoney;
  window.formatNumber = formatNumber;
  window.formatDate = formatDate;
  window.formatPKR = formatMoney;
}

// Shared Utilities for Inventory & Vendors

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  const typeClass = type === 'error' ? 'toast-error' : (type === 'warning' ? 'toast-warning' : '');
  toast.className = `toast ${typeClass}`.trim();
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function getTodayString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getAdaptivePageSize(tabType = 'inventory') {
  let selector = '#inventoryView .table-container';
  if (tabType === 'vendors') selector = '#vendorView .table-container';

  let container = document.querySelector(selector);
  if (!container || container.clientHeight <= 0) {
    container = document.querySelector('.view-section.active .table-container') || document.querySelector('.table-container');
  }

  if (container && container.clientHeight > 140) {
    const thead = container.querySelector('thead');
    const headerHeight = thead && thead.offsetHeight > 0 ? thead.offsetHeight : 42;
    const availableHeight = container.clientHeight - headerHeight;
    const rowsThatFit = Math.floor(availableHeight / 43);
    return Math.max(rowsThatFit, 10);
  }

  if (window.innerHeight > 0) {
    const estimatedHeight = window.innerHeight - 250;
    const estimatedRows = Math.floor(estimatedHeight / 43);
    return Math.max(estimatedRows, 10);
  }

  return 12;
}

function renderPaginationNumbers(container, currentPage, totalPages, onPageClick) {
  if (!container) return;
  container.innerHTML = '';
  if (totalPages <= 1) return;

  const createBtn = (p, text = p, isCurrent = false) => {
    const btn = document.createElement('button');
    btn.className = `btn-page btn-page-num ${isCurrent ? 'active' : ''}`.trim();
    btn.textContent = text;
    btn.disabled = isCurrent;
    btn.addEventListener('click', () => onPageClick(p));
    return btn;
  };

  const createEllipsis = () => {
    const span = document.createElement('span');
    span.className = 'page-ellipsis';
    span.textContent = '...';
    return span;
  };

  if (totalPages <= 7) {
    for (let p = 1; p <= totalPages; p++) {
      container.appendChild(createBtn(p, p, p === currentPage));
    }
  } else {
    container.appendChild(createBtn(1, 1, currentPage === 1));

    if (currentPage > 3) container.appendChild(createEllipsis());

    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);

    for (let p = start; p <= end; p++) {
      container.appendChild(createBtn(p, p, p === currentPage));
    }

    if (currentPage < totalPages - 2) container.appendChild(createEllipsis());

    container.appendChild(createBtn(totalPages, totalPages, currentPage === totalPages));
  }
}

// Global 3-Dots Action Menu Helpers
window.toggleRowMenu = function(e, menuId) {
  e.stopPropagation();
  const targetMenu = document.getElementById(menuId);
  const isCurrentlyOpen = targetMenu && !targetMenu.classList.contains('hidden');

  closeAllActionMenus();

  if (targetMenu && !isCurrentlyOpen) {
    targetMenu.classList.remove('hidden');
    const wrapper = targetMenu.closest('.dots-wrapper');
    if (wrapper) {
      wrapper.classList.add('active');
      const row = wrapper.closest('tr');
      if (row) row.classList.add('menu-open');

      const rect = wrapper.getBoundingClientRect();
      const tableWrapper = wrapper.closest('.gi-table-wrapper, .table-container, .voucher-grid-container');
      const tableBounds = tableWrapper ? tableWrapper.getBoundingClientRect() : null;

      const spaceBelow = tableBounds 
        ? (tableBounds.bottom - rect.bottom) 
        : (window.innerHeight - rect.bottom);

      if (spaceBelow < 120) {
        wrapper.classList.add('drop-up');
      } else {
        wrapper.classList.remove('drop-up');
      }
    }
    const btn = targetMenu.previousElementSibling;
    if (btn) btn.classList.add('active');
  }
};

function closeAllActionMenus() {
  document.querySelectorAll('.action-menu').forEach(m => m.classList.add('hidden'));
  document.querySelectorAll('.btn-dots').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.dots-wrapper').forEach(w => {
    w.classList.remove('drop-up');
    w.classList.remove('active');
  });
  document.querySelectorAll('tr.menu-open').forEach(r => r.classList.remove('menu-open'));
}

document.addEventListener('click', closeAllActionMenus);

// Expose on window for modular script access
window.showToast = showToast;
window.getTodayString = getTodayString;
window.escapeHtml = escapeHtml;
window.getAdaptivePageSize = getAdaptivePageSize;
window.renderPaginationNumbers = renderPaginationNumbers;
window.closeAllActionMenus = closeAllActionMenus;

/**
 * Universal Searchable Product Dropdown Component
 * Enables typing and real-time auto-suggestions for product titles across the entire application.
 */
function setupSearchableProductDropdown({
  inputEl,
  dropdownEl,
  codeEl,
  selectEl,
  getProducts,
  onSelect,
  onClear,
  nextFocusEl,
  compactRateOnly = false
}) {
  if (!inputEl || !dropdownEl) return null;

  let activeIndex = -1;
  let currentFiltered = [];

  function fetchProducts() {
    if (typeof getProducts === 'function') return getProducts() || [];
    return window.appData?.products || [];
  }

  function renderList(query = '') {
    const q = (query || '').trim().toLowerCase();
    const all = fetchProducts();

    if (!q) {
      currentFiltered = all.slice(0, 30);
    } else {
      currentFiltered = all.filter(p => {
        const titleEng = (p.titleEng || '').toLowerCase();
        const titleUrdu = (p.titleUrdu || '').toLowerCase();
        const code = String(p.code || '').toLowerCase();
        const barcode = String(p.barcode || '').toLowerCase();
        return titleEng.includes(q) || code.includes(q) || titleUrdu.includes(q) || barcode.includes(q);
      }).slice(0, 40);
    }

    if (currentFiltered.length === 0) {
      dropdownEl.innerHTML = `<div class="typeahead-no-results">No products matching "<strong>${escapeHtml(query)}</strong>"</div>`;
      dropdownEl.classList.remove('hidden');
      activeIndex = -1;
      return;
    }

    dropdownEl.innerHTML = currentFiltered.map((p, idx) => {
      const stock = Number(p.stockQty) || 0;
      const unit = p.unitName || 'Pcs';
      const tp = Number(p.purchasePrice || p.tradePrice || 0).toFixed(2);
      const rp = Number(p.retailPrice || 0).toFixed(2);

      if (compactRateOnly) {
        const stockClass = stock <= 0 ? 'rate-stock-out' : (stock <= 5 ? 'rate-stock-low' : 'rate-stock-in');
        const unitLabel = unit ? ` ${escapeHtml(unit)}` : '';
        return `
          <div class="typeahead-item" data-index="${idx}" style="padding: 8px 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
            <div class="typeahead-item-main" style="flex: 1; min-width: 0; padding-right: 8px;">
              <div class="typeahead-item-title font-bold" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13.5px; color: #0f172a;" title="${escapeHtml(p.titleEng || 'Unnamed Product')}">
                ${escapeHtml(p.titleEng || 'Unnamed Product')}
              </div>
            </div>
            <div class="typeahead-item-rates" style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
              <span class="typeahead-rate-pill rate-stock ${stockClass}" title="Available Stock: ${stock}${unitLabel}">Stock: ${stock}${unitLabel}</span>
              <span class="typeahead-rate-pill rate-tp">TP: Rs. ${tp}</span>
              <span class="typeahead-rate-pill rate-rp">RP: Rs. ${rp}</span>
            </div>
          </div>
        `;
      }

      return `
        <div class="typeahead-item" data-index="${idx}">
          <div class="typeahead-item-main">
            <div class="typeahead-item-title">${escapeHtml(p.titleEng || 'Unnamed Product')}</div>
            <div class="typeahead-item-sub">
              <span class="typeahead-badge-code">Code: ${escapeHtml(p.code)}</span>
              <span class="typeahead-stock ${stock <= 0 ? 'text-danger' : 'text-success'}">Stock: ${stock} ${escapeHtml(unit)}</span>
            </div>
          </div>
          <div class="typeahead-item-rates">
            <span class="typeahead-rate-pill rate-tp">TP: Rs. ${tp}</span>
            <span class="typeahead-rate-pill rate-rp">RP: Rs. ${rp}</span>
          </div>
        </div>
      `;
    }).join('');

    dropdownEl.classList.remove('hidden');
    activeIndex = -1;

    // Attach click events
    const items = dropdownEl.querySelectorAll('.typeahead-item');
    items.forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(item.dataset.index, 10);
        if (currentFiltered[idx]) {
          selectProduct(currentFiltered[idx]);
        }
      });
      item.addEventListener('mouseenter', () => {
        items.forEach(i => i.classList.remove('selected'));
        item.classList.add('selected');
        activeIndex = parseInt(item.dataset.index, 10);
      });
    });
  }

  function selectProduct(prod) {
    if (!prod) return;
    inputEl.value = prod.titleEng || prod.titleUrdu || '';
    if (codeEl) codeEl.value = prod.code || '';
    if (selectEl) {
      selectEl.value = prod.code || prod.id || '';
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
    closeDropdown();

    if (typeof onSelect === 'function') {
      onSelect(prod);
    }

    if (nextFocusEl) {
      const target = typeof nextFocusEl === 'function' ? nextFocusEl() : nextFocusEl;
      if (target && typeof target.focus === 'function') {
        setTimeout(() => target.focus(), 50);
      }
    }
  }

  function closeDropdown() {
    dropdownEl.classList.add('hidden');
    dropdownEl.innerHTML = '';
    activeIndex = -1;
  }

  inputEl.addEventListener('input', () => {
    renderList(inputEl.value);
  });

  inputEl.addEventListener('click', (e) => {
    e.stopPropagation();
    renderList(inputEl.value);
  });

  inputEl.addEventListener('mousedown', (e) => {
    e.stopPropagation();
  });

  dropdownEl.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  dropdownEl.addEventListener('mousedown', (e) => {
    e.stopPropagation();
  });

  inputEl.addEventListener('keydown', (e) => {
    if (dropdownEl.classList.contains('hidden')) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        renderList(inputEl.value);
        e.preventDefault();
      }
      return;
    }

    const items = dropdownEl.querySelectorAll('.typeahead-item');
    if (!items.length) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIndex = (activeIndex + 1) % items.length;
      updateHighlight(items);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      updateHighlight(items);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && currentFiltered[activeIndex]) {
        selectProduct(currentFiltered[activeIndex]);
      } else if (currentFiltered.length > 0) {
        selectProduct(currentFiltered[0]);
      }
    } else if (e.key === 'Escape') {
      closeDropdown();
    }
  });

  function updateHighlight(items) {
    items.forEach((item, idx) => {
      if (idx === activeIndex) {
        item.classList.add('selected');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('selected');
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (!inputEl.contains(e.target) && !dropdownEl.contains(e.target)) {
      closeDropdown();
    }
  });

  return {
    setProduct: (prod) => {
      if (prod) {
        inputEl.value = prod.titleEng || prod.titleUrdu || '';
      } else {
        inputEl.value = '';
      }
    },
    clear: () => {
      inputEl.value = '';
      closeDropdown();
      if (typeof onClear === 'function') onClear();
    },
    close: closeDropdown,
    refresh: () => {
      if (!dropdownEl.classList.contains('hidden')) {
        renderList(inputEl.value);
      }
    }
  };
}
window.setupSearchableProductDropdown = setupSearchableProductDropdown;


/**
 * Universal Adaptive Table Pagination Controller
 * Manages slice rendering, auto page sizing, and footer controls.
 */
function createTablePagination({
  container,
  tbody,
  emptyStateEl,
  fixedPageSize,
  onRenderPage
}) {
  let allItems = [];
  let currentPage = 1;

  function getContainer() {
    return typeof container === 'string' ? document.querySelector(container) : container;
  }
  function getTbody() {
    return typeof tbody === 'string' ? document.querySelector(tbody) : tbody;
  }
  function getEmptyState() {
    return typeof emptyStateEl === 'string' ? document.querySelector(emptyStateEl) : emptyStateEl;
  }

  function ensureFooter() {
    const c = getContainer();
    if (!c) return null;
    let footer = c.querySelector('.table-footer.pagination-footer');
    if (!footer) {
      footer = document.createElement('div');
      footer.className = 'table-footer pagination-footer';
      footer.innerHTML = `
        <div class="pagination-info">Showing 0 of 0 entries</div>
        <div class="pagination-controls">
          <button type="button" class="btn-page btn-page-nav btn-prev" title="Previous Page">
            <svg class="page-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="15 18 9 12 15 6"></polyline></svg>
            Prev
          </button>
          <div class="pagination-numbers"></div>
          <button type="button" class="btn-page btn-page-nav btn-next" title="Next Page">
            Next
            <svg class="page-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="9 18 15 12 9 6"></polyline></svg>
          </button>
        </div>
      `;
      c.appendChild(footer);

      const prevBtn = footer.querySelector('.btn-prev');
      const nextBtn = footer.querySelector('.btn-next');

      if (prevBtn) {
        prevBtn.onclick = (e) => {
          e.stopPropagation();
          if (currentPage > 1) {
            currentPage--;
            render();
          }
        };
      }

      if (nextBtn) {
        nextBtn.onclick = (e) => {
          e.stopPropagation();
          const pageSize = calculateSize();
          const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
          if (currentPage < totalPages) {
            currentPage++;
            render();
          }
        };
      }
    }
    return footer;
  }

  function calculateSize() {
    if (typeof fixedPageSize === 'number' && fixedPageSize > 0) return fixedPageSize;
    if (typeof fixedPageSize === 'function') return fixedPageSize();
    const c = getContainer();
    let clientH = c ? c.clientHeight : 0;
    if (!clientH || clientH < 200) {
      const vh = window.innerHeight || 800;
      clientH = Math.max(300, vh - 280);
    }
    const thead = c ? c.querySelector('thead') : null;
    const headerH = thead && thead.offsetHeight > 0 ? thead.offsetHeight : 44;
    const footerH = 50;
    // 16px safety margin guarantees table rows NEVER cause vertical scroll
    const availableH = Math.max(100, clientH - headerH - footerH - 16);
    // Standard table row height with padding and borders is ~52px
    const rowH = 52;
    const rows = Math.floor(availableH / rowH);
    return Math.max(rows, 5);
  }

  function render() {
    const footer = ensureFooter();
    if (!footer) return;

    const infoEl = footer.querySelector('.pagination-info');
    const prevBtn = footer.querySelector('.btn-prev');
    const nextBtn = footer.querySelector('.btn-next');
    const numbersEl = footer.querySelector('.pagination-numbers');

    const total = allItems.length;
    const pageSize = calculateSize();
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const tb = getTbody();
    const emp = getEmptyState();

    if (total === 0) {
      if (tb) tb.innerHTML = '';
      if (emp) emp.classList.remove('hidden');
      infoEl.textContent = 'Showing 0 of 0 entries';
      footer.style.display = 'none';
      return;
    }

    if (emp) emp.classList.add('hidden');
    footer.style.display = 'flex';

    const startIdx = (currentPage - 1) * pageSize;
    const pageItems = allItems.slice(startIdx, startIdx + pageSize);

    if (onRenderPage) {
      onRenderPage(pageItems, startIdx, total);
    }

    const endIdx = Math.min(startIdx + pageSize, total);
    if (infoEl) {
      infoEl.textContent = totalPages > 1 
        ? `Showing ${startIdx + 1} to ${endIdx} of ${total} entries (Page ${currentPage} of ${totalPages})`
        : `Showing ${startIdx + 1} to ${endIdx} of ${total} entries`;
    }

    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= totalPages;

    if (window.renderPaginationNumbers) {
      window.renderPaginationNumbers(numbersEl, currentPage, totalPages, (targetPage) => {
        currentPage = targetPage;
        render();
      });
    }
  }

  window.addEventListener('resize', () => {
    const c = getContainer();
    if (c && c.offsetParent !== null && allItems.length > 0) {
      render();
    }
  });

  return {
    setItems(items, targetPage = false) {
      allItems = Array.isArray(items) ? items : [];
      const pageSize = calculateSize();
      const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
      if (targetPage === 'last') {
        currentPage = totalPages;
      } else if (typeof targetPage === 'number') {
        currentPage = Math.max(1, Math.min(targetPage, totalPages));
      } else if (targetPage === true) {
        currentPage = 1;
      } else {
        if (currentPage > totalPages) currentPage = totalPages;
        if (currentPage < 1) currentPage = 1;
      }
      render();
    },
    goToPage(p) {
      const pageSize = calculateSize();
      const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
      currentPage = Math.max(1, Math.min(p, totalPages));
      render();
    },
    nextPage() {
      const pageSize = calculateSize();
      const totalPages = Math.max(1, Math.ceil(allItems.length / pageSize));
      if (currentPage < totalPages) {
        currentPage++;
        render();
      }
    },
    prevPage() {
      if (currentPage > 1) {
        currentPage--;
        render();
      }
    },
    getCurrentPage() { return currentPage; },
    getTotalPages() {
      const pageSize = calculateSize();
      return Math.max(1, Math.ceil(allItems.length / pageSize));
    },
    getPageSize() { return calculateSize(); },
    refresh() { render(); }
  };
}

window.createTablePagination = createTablePagination;

// ========================================================
// GLOBAL PROGRAM-WIDE FONT SIZE & ZOOM SCALING (WORD-STYLE)
// ========================================================
window.applyGlobalFontScale = function (percent, save = true) {
  const p = Math.max(75, Math.min(170, Math.round(Number(percent) || 100)));
  const factor = p / 100;

  // 1. Electron Chromium native webFrame zoom
  if (window.displayAPI && typeof window.displayAPI.setZoomFactor === 'function') {
    try {
      window.displayAPI.setZoomFactor(factor);
    } catch (_) {}
  }

  // 2. CSS documentElement zoom (ensures instant redraw across all views)
  try {
    document.documentElement.style.zoom = factor;
    document.documentElement.dataset.fontScale = String(p);
  } catch (_) {}

  // 3. Save to localStorage & database
  if (save) {
    try {
      localStorage.setItem('app_font_scale_percent', String(p));
      if (window.settingsAPI && typeof window.settingsAPI.saveSettings === 'function') {
        window.settingsAPI.saveSettings({ appFontSizePercent: String(p) });
      }
    } catch (_) {}
  }

  // 4. Notify any active settings UI elements
  if (window.dispatchEvent) {
    window.dispatchEvent(new CustomEvent('app-font-scale-changed', { detail: { percent: p, factor } }));
  }

  return p;
};

window.getGlobalFontScale = function () {
  try {
    const saved = localStorage.getItem('app_font_scale_percent');
    if (saved) return Number(saved);
  } catch (_) {}
  return 100;
};

// Auto-apply saved font scale immediately upon loading
(function initGlobalFontScale() {
  try {
    const saved = localStorage.getItem('app_font_scale_percent');
    if (saved) {
      window.applyGlobalFontScale(Number(saved), false);
    }
  } catch (_) {}
})();

// Keyboard Shortcuts: Ctrl + Plus/Minus/0 for quick font zoom
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && !e.shiftKey && !e.altKey) {
    if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') {
      e.preventDefault();
      const cur = window.getGlobalFontScale();
      const next = Math.min(160, cur + 5);
      window.applyGlobalFontScale(next, true);
      if (typeof window.showToast === 'function') {
        window.showToast(`Font Size: ${next}%`, 'info');
      }
    } else if (e.key === '-' || e.code === 'NumpadSubtract') {
      e.preventDefault();
      const cur = window.getGlobalFontScale();
      const next = Math.max(75, cur - 5);
      window.applyGlobalFontScale(next, true);
      if (typeof window.showToast === 'function') {
        window.showToast(`Font Size: ${next}%`, 'info');
      }
    } else if (e.key === '0' || e.code === 'Numpad0') {
      e.preventDefault();
      window.applyGlobalFontScale(100, true);
      if (typeof window.showToast === 'function') {
        window.showToast('Font Size Reset: 100%', 'info');
      }
    }
  }
});

// ========================================================
// UNIFIED ISOLATED PRINT ENGINE (SHAHZAIB TRADERS)
// Prevents document overlapping & thermal continuous paper spooling
// ========================================================
function printIsolatedHtml(htmlContent, options = {}) {
  const { template = 'thermal', paperWidth = '80mm', title = 'Shahzaib Traders' } = options;
  const isA4 = (template === 'a4');
  const is58 = (paperWidth === '58mm' || template === '58mm');
  const paperW = isA4 ? '210mm' : (is58 ? '58mm' : '80mm');

  let iframe = document.getElementById('globalIsolatedPrintFrame');
  if (!iframe) {
    iframe = document.createElement('iframe');
    iframe.id = 'globalIsolatedPrintFrame';
    iframe.style.position = 'fixed';
    iframe.style.top = '-9999px';
    iframe.style.left = '-9999px';
    iframe.style.width = isA4 ? '210mm' : paperW;
    iframe.style.height = isA4 ? '297mm' : 'auto';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.zIndex = '-99999';
    document.body.appendChild(iframe);
  } else {
    iframe.style.width = isA4 ? '210mm' : paperW;
    iframe.style.height = isA4 ? '297mm' : 'auto';
  }

  const iframeDoc = iframe.contentWindow.document;
  iframeDoc.open();

  let pageRule = '';
  let containerStyles = '';

  if (isA4) {
    pageRule = `@page { size: A4 portrait; margin: 0; }`;
    containerStyles = `
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 210mm !important;
        height: 297mm !important;
        max-height: 297mm !important;
        overflow: hidden !important;
        background: #ffffff !important;
        color: #000000 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .invoice-container, .invoice-container.invoice-a4, .acc-print-container.acc-print-a4 {
        width: 210mm !important;
        height: 297mm !important;
        max-height: 297mm !important;
        min-height: 297mm !important;
        padding: 10mm 14mm 8mm 14mm !important;
        box-sizing: border-box !important;
        box-shadow: none !important;
        margin: 0 !important;
        color: #000000 !important;
        font-weight: 600;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        page-break-after: avoid !important;
        page-break-inside: avoid !important;
        overflow: hidden !important;
      }
    `;
  } else {
    // Thermal continuous paper roll: clamp strictly to content height to prevent continuous roll feeding!
    pageRule = `@page { size: ${is58 ? '58mm' : '80mm'} auto; margin: 0mm; }`;
    containerStyles = `
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: ${is58 ? '58mm' : '80mm'} !important;
        min-height: auto !important;
        height: max-content !important;
        max-height: max-content !important;
        background: #ffffff !important;
        color: #000000 !important;
        visibility: visible !important;
        opacity: 1 !important;
        overflow: hidden !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body * {
        visibility: visible !important;
        opacity: 1 !important;
      }
      .sale-doc-thermal, .thermal-slip-paper, .acc-thermal-slip, .acc-print-thermal-80mm, .acc-print-thermal-58mm {
        width: ${is58 ? '48mm' : '74mm'} !important;
        max-width: ${is58 ? '48mm' : '74mm'} !important;
        min-width: ${is58 ? '48mm' : '74mm'} !important;
        margin: 0 auto !important;
        padding: 2mm 1mm 3mm 1mm !important;
        box-shadow: none !important;
        box-sizing: border-box !important;
        page-break-after: avoid !important;
        page-break-inside: avoid !important;
        page-break-before: avoid !important;
        break-after: avoid !important;
        break-inside: avoid !important;
        visibility: visible !important;
        opacity: 1 !important;
        overflow: hidden !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif !important;
        font-size: ${is58 ? '9px' : '10.5px'} !important;
        font-weight: 600 !important;
        color: #000000 !important;
        line-height: 1.25 !important;
      }
      .sale-doc-thermal *, .thermal-slip-paper *, .acc-thermal-slip * {
        visibility: visible !important;
        opacity: 1 !important;
      }
    `;
  }

  const baseTag = document.baseURI ? `<base href="${document.baseURI}">` : '';

  iframeDoc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  ${baseTag}
  <title>${title}</title>
  <link rel="stylesheet" href="shared/styles.css">
  <link rel="stylesheet" href="sales/sales.css">
  <link rel="stylesheet" href="accounts/accounts.css">
  <style>
    ${pageRule}
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @media print {
      html, body {
        visibility: visible !important;
        background: #ffffff !important;
        color: #000000 !important;
        opacity: 1 !important;
      }
      body, body * {
        visibility: visible !important;
        opacity: 1 !important;
      }
    }
    @media screen {
      html, body, body * {
        visibility: visible !important;
      }
    }
    /* Accounts Thermal Styles Standalone Support */
    .acc-thermal-slip {
      width: 100%;
      box-sizing: border-box;
      color: #000;
      padding: 2px;
      line-height: 1.3;
    }
    .acc-thermal-header {
      text-align: center;
      border-bottom: 1px dashed #000;
      padding-bottom: 4px;
      margin-bottom: 5px;
    }
    .acc-thermal-title {
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .acc-thermal-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 3px;
      font-size: 11px;
    }
    .acc-thermal-total {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      padding: 4px 0;
      margin: 6px 0;
    }
    .acc-thermal-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10px;
      margin: 4px 0;
    }
    .acc-thermal-table th {
      border-bottom: 1px solid #000;
      padding: 2px;
      text-align: left;
    }
    .acc-thermal-table td {
      padding: 2px;
    }
    .acc-thermal-desc {
      max-width: 90px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .acc-thermal-closing {
      display: flex;
      justify-content: space-between;
      font-weight: bold;
      font-size: 12px;
      margin-top: 4px;
    }
    ${containerStyles}
  </style>
</head>
<body>
  ${htmlContent}
</body>
</html>`);
  iframeDoc.close();

  let hasTriggered = false;
  const triggerPrint = () => {
    if (hasTriggered) return;
    hasTriggered = true;

    setTimeout(() => {
      const prevFocused = document.activeElement;
      const restoreFocus = () => {
        try {
          window.focus();
          if (prevFocused && prevFocused !== document.body && document.contains(prevFocused) && typeof prevFocused.focus === 'function') {
            prevFocused.focus();
          }
        } catch (_) {}
      };
      try {
        if (iframe.contentWindow) {
          iframe.contentWindow.addEventListener('afterprint', restoreFocus, { once: true });
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
          setTimeout(restoreFocus, 350);
        }
      } catch (err) {
        console.error('Isolated print encountered error:', err);
        restoreFocus();
        if (typeof window.showToast === 'function') {
          window.showToast('Printing error: ' + (err.message || 'Printer not responding'), 'error');
        }
      }
    }, 120);
  };

  // Wait for images if any
  const imgs = iframeDoc.querySelectorAll('img');
  if (imgs.length > 0) {
    let loaded = 0;
    const onDone = () => {
      loaded++;
      if (loaded >= imgs.length) {
        triggerPrint();
      }
    };
    imgs.forEach(img => {
      if (img.complete) {
        loaded++;
      } else {
        img.addEventListener('load', onDone, { once: true });
        img.addEventListener('error', onDone, { once: true });
      }
    });
    if (loaded >= imgs.length) {
      triggerPrint();
    } else {
      setTimeout(triggerPrint, 350);
    }
  } else {
    setTimeout(triggerPrint, 120);
  }
}
window.printIsolatedHtml = printIsolatedHtml;

// ========================================================
// NON-BLOCKING IN-APP DIALOGS (Replaces native alert/confirm/prompt
// which break Electron Windows keyboard focus on close)
// ========================================================
function createInAppDialog({ title = 'Notice', message = '', mode = 'alert', defaultValue = '', confirmText = 'OK', cancelText = 'Cancel', confirmClass = 'btn-primary' }) {
  return new Promise((resolve) => {
    const prevFocused = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.style.zIndex = '99999';

    const card = document.createElement('div');
    card.className = 'modal-card modal-card-sm';
    card.style.maxWidth = '440px';

    const header = document.createElement('div');
    header.className = 'modal-header';
    const h3 = document.createElement('h3');
    h3.className = 'modal-title';
    h3.textContent = title;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'modal-close-btn';
    closeBtn.innerHTML = '&times;';
    header.append(h3, closeBtn);

    const body = document.createElement('div');
    body.className = 'modal-body';
    const p = document.createElement('p');
    p.className = 'confirm-text';
    p.style.whiteSpace = 'pre-line';
    p.textContent = String(message ?? '');
    body.appendChild(p);

    let inputEl = null;
    if (mode === 'prompt') {
      inputEl = document.createElement('input');
      inputEl.type = 'text';
      inputEl.className = 'form-control';
      inputEl.style.marginTop = '10px';
      inputEl.value = defaultValue == null ? '' : String(defaultValue);
      body.appendChild(inputEl);
    }

    const footer = document.createElement('div');
    footer.className = 'modal-footer';
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = `btn ${confirmClass || 'btn-primary'}`;
    okBtn.textContent = confirmText;

    let cancelBtn = null;
    if (mode !== 'alert') {
      cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn btn-secondary';
      cancelBtn.textContent = cancelText;
      footer.appendChild(cancelBtn);
    }
    footer.appendChild(okBtn);

    card.append(header, body, footer);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      try {
        window.focus();
        if (prevFocused && prevFocused !== document.body && document.contains(prevFocused) && typeof prevFocused.focus === 'function') {
          prevFocused.focus();
        }
      } catch (_) {}
      resolve(val);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(mode === 'prompt' ? null : (mode === 'confirm' ? false : undefined));
      } else if (e.key === 'Enter' && document.activeElement !== cancelBtn) {
        e.preventDefault();
        e.stopPropagation();
        finish(mode === 'prompt' ? inputEl.value : (mode === 'confirm' ? true : undefined));
      }
    };

    document.addEventListener('keydown', onKey, true);
    closeBtn.addEventListener('click', () => finish(mode === 'prompt' ? null : (mode === 'confirm' ? false : undefined)));
    if (cancelBtn) cancelBtn.addEventListener('click', () => finish(mode === 'prompt' ? null : false));
    okBtn.addEventListener('click', () => finish(mode === 'prompt' ? inputEl.value : (mode === 'confirm' ? true : undefined)));

    setTimeout(() => {
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
      } else {
        okBtn.focus();
      }
    }, 10);
  });
}

window.appAlert = (message, title = 'Notice') =>
  createInAppDialog({ title, message, mode: 'alert', confirmText: 'OK' });

window.appConfirm = (message, title = 'Confirm Action', confirmText = 'Confirm', confirmClass = 'btn-primary') =>
  createInAppDialog({ title, message, mode: 'confirm', confirmText, cancelText: 'Cancel', confirmClass });

window.appPrompt = (message, defaultValue = '', title = 'Input Required') =>
  createInAppDialog({ title, message, mode: 'prompt', defaultValue, confirmText: 'OK', cancelText: 'Cancel' });

window.openConfirmModal = function ({
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  confirmClass = 'btn-danger',
  onConfirm = null,
  onCancel = null
} = {}) {
  createInAppDialog({ title, message, mode: 'confirm', confirmText, cancelText, confirmClass }).then((ok) => {
    if (ok) {
      if (typeof onConfirm === 'function') onConfirm();
    } else if (typeof onCancel === 'function') {
      onCancel();
    }
  });
};

window.showAppAlert = window.appAlert;
window.showAppConfirm = window.appConfirm;
window.showAppPrompt = window.appPrompt;

// Global renderer safety net so unexpected async errors don't silently freeze UI flows
window.addEventListener('unhandledrejection', (e) => {
  console.error('[Renderer UnhandledRejection]', e.reason);
});
window.addEventListener('error', (e) => {
  console.error('[Renderer Error]', e.error || e.message);
});
