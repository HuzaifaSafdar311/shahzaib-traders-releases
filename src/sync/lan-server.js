const http = require('http');
const os = require('os');
const path = require('path');

let server = null;
let activePort = null;
let dbRef = null;

function getLanIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

/**
 * Strictly sanitize product fields for employee mobile app:
 * Exposes Retail Price, Wholesale Price, and Stock Qty only.
 * Never exposes purchasePrice, effectiveCost, averageCost, profitMargin, or discount costs.
 */
function sanitizeProductForEmployee(p) {
  const retail = Number(p.retailPrice) || 0;
  const wholesale = Number(p.wholesalePrice) || 0;
  const listP = Number(p.listPrice) || retail;
  return {
    id: String(p.id || ''),
    code: String(p.code || ''),
    barcode: String(p.barcode || ''),
    titleEng: String(p.titleEng || ''),
    titleUrdu: String(p.titleUrdu || ''),
    categoryName: String(p.categoryName || ''),
    subCategoryName: String(p.subCategoryName || ''),
    unitName: String(p.unitName || p.packingType || 'Pcs'),
    packingType: String(p.packingType || 'Piece'),
    packSize: Number(p.packSize) || 1,
    retailPrice: retail,
    wholesalePrice: wholesale,
    listPrice: listP,
    stockQty: Number(p.stockQty) || 0,
    minStock: Number(p.minStock) || 0,
    location: String(p.location || ''),
    inActive: Number(p.inActive) === 1 ? 1 : 0,
    updatedAt: p.updatedAt || p.createdAt || ''
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function handleRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed (read-only employee API)' });
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (_) {
    sendJson(res, 400, { ok: false, error: 'Invalid URL' });
    return;
  }

  const pathname = parsedUrl.pathname;

  try {
    if (pathname === '/api/health' || pathname === '/') {
      const allProducts = dbRef ? dbRef.getAllProducts() : [];
      const activeProducts = allProducts.filter(p => Number(p.inActive) !== 1);
      let storeName = 'Shahzaib Traders';
      try {
        const settings = dbRef?.getAppSettings ? dbRef.getAppSettings() : null;
        if (settings && (settings.storeName || settings.receiptHeaderTitle)) {
          storeName = settings.storeName || settings.receiptHeaderTitle;
        }
      } catch (_) {}

      const info = getLanInfo();
      sendJson(res, 200, {
        ok: true,
        storeName,
        productCount: allProducts.length,
        activeCount: activeProducts.length,
        port: info.port,
        urls: info.urls,
        timestamp: new Date().toISOString()
      });
      return;
    }

    if (pathname === '/api/products') {
      const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
      const category = (parsedUrl.searchParams.get('category') || '').trim().toLowerCase();
      const includeInactive = parsedUrl.searchParams.get('includeInactive') === '1';

      let list = dbRef ? dbRef.getAllProducts() : [];
      if (!includeInactive) {
        list = list.filter(p => Number(p.inActive) !== 1);
      }

      if (category && category !== 'all') {
        list = list.filter(p => String(p.categoryName || '').trim().toLowerCase() === category);
      }

      if (q) {
        list = list.filter(p =>
          String(p.titleEng || '').toLowerCase().includes(q) ||
          String(p.titleUrdu || '').toLowerCase().includes(q) ||
          String(p.code || '').toLowerCase().includes(q) ||
          String(p.barcode || '').toLowerCase().includes(q) ||
          String(p.categoryName || '').toLowerCase().includes(q)
        );
      }

      const sanitized = list.map(sanitizeProductForEmployee);
      sendJson(res, 200, {
        ok: true,
        count: sanitized.length,
        updatedAt: new Date().toISOString(),
        products: sanitized
      });
      return;
    }

    if (pathname === '/api/price-updates') {
      const since = (parsedUrl.searchParams.get('since') || '').trim();
      const updatedProds = dbRef?.getProductsWithPriceUpdates ? dbRef.getProductsWithPriceUpdates(since) : [];
      const sanitized = updatedProds.map(sanitizeProductForEmployee);
      sendJson(res, 200, {
        ok: true,
        count: sanitized.length,
        since: since || 'all',
        timestamp: new Date().toISOString(),
        products: sanitized
      });
      return;
    }

    if (pathname === '/api/categories') {
      const cats = dbRef?.getAllProductCategories ? dbRef.getAllProductCategories() : [];
      sendJson(res, 200, {
        ok: true,
        categories: cats.map(c => ({ id: String(c.id), name: String(c.name || '') }))
      });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Endpoint not found' });
  } catch (err) {
    console.error('[LAN Sync Server] Request error:', err);
    sendJson(res, 500, { ok: false, error: err.message || 'Internal server error' });
  }
}

function tryListen(srv, port, maxAttempts = 5) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const attemptPort = (p) => {
      const onError = (err) => {
        if (err.code === 'EADDRINUSE' && attempt < maxAttempts) {
          attempt++;
          attemptPort(p + 1);
        } else {
          reject(err);
        }
      };
      srv.once('error', onError);
      srv.listen(p, '0.0.0.0', () => {
        srv.removeListener('error', onError);
        activePort = p;
        resolve(p);
      });
    };
    attemptPort(port);
  });
}

async function startLanServer(databaseModule, preferredPort = 3456) {
  if (server && server.listening) {
    return getLanInfo();
  }
  dbRef = databaseModule;
  server = http.createServer(handleRequest);
  const port = await tryListen(server, preferredPort);
  const info = getLanInfo();
  console.log(`[LAN Sync] Employee stock/price server listening on port ${port}:`, info.urls.join(', '));
  return info;
}

function stopLanServer() {
  if (server) {
    try {
      server.close();
    } catch (_) {}
    server = null;
    activePort = null;
  }
}

function getLanInfo() {
  const ips = getLanIPv4Addresses();
  const port = activePort || 3456;
  return {
    running: Boolean(server && server.listening),
    port,
    ips,
    urls: ips.map(ip => `http://${ip}:${port}`)
  };
}

// Allow running standalone for quick testing: node src/sync/lan-server.js
if (require.main === module) {
  const db = require('../database/db');
  const dbPath = path.resolve(__dirname, '../../inventory.db');
  db.initDatabase(dbPath);
  startLanServer(db, Number(process.env.LAN_SYNC_PORT) || 3456).catch((err) => {
    console.error('Failed to start LAN server:', err);
    process.exit(1);
  });
}

module.exports = {
  startLanServer,
  stopLanServer,
  getLanInfo,
  sanitizeProductForEmployee
};
