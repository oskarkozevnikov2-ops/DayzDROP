const fs = require('fs');
const path = require('path');
const { getDb, ensureSchema } = require('./db');
const { sendToTelegramUser, fmtPrice, escHtml } = require('./telegram');

const DEFAULT_CART_REMINDER_SETTINGS = {
  enabled: true,
  delayHours: 24,
};

function getStorefrontUrl() {
  const raw = String(process.env.WEBAPP_URL || process.env.SITE_URL || '').trim().replace(/\/$/, '');
  if (!raw || !/^https:\/\//i.test(raw) || /localhost|127\.0\.0\.1|your-dayz-drop-site/i.test(raw)) return '';
  return raw;
}

function readSupabasePublicConfig() {
  const envUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const envKey = String(process.env.SUPABASE_ANON_KEY || '').trim();
  if (envUrl && envKey) return { url: envUrl, anonKey: envKey };
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', 'supabase-config.js'), 'utf8');
    const urlMatch = raw.match(/url\s*:\s*['"]([^'"]+)['"]/);
    const keyMatch = raw.match(/anonKey\s*:\s*['"]([^'"]+)['"]/);
    if (urlMatch && keyMatch) {
      return { url: urlMatch[1].trim().replace(/\/$/, ''), anonKey: keyMatch[1].trim() };
    }
  } catch { /* ignore */ }
  return null;
}

let cachedWeights = { ts: 0, map: new Map() };
async function fetchProductWeightsMap() {
  if (Date.now() - cachedWeights.ts < 5 * 60 * 1000 && cachedWeights.map.size) {
    return cachedWeights.map;
  }
  const cfg = readSupabasePublicConfig();
  if (!cfg) return cachedWeights.map;
  try {
    const headers = { apikey: cfg.anonKey };
    if (cfg.anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${cfg.anonKey}`;
    const res = await fetch(`${cfg.url}/rest/v1/products?select=id,weight_grams`, { headers });
    if (!res.ok) return cachedWeights.map;
    const rows = await res.json();
    const map = new Map();
    if (Array.isArray(rows)) {
      rows.forEach((r) => {
        const w = Number(r.weight_grams) || 0;
        if (r.id != null && w > 0) map.set(String(r.id), w);
      });
    }
    cachedWeights = { ts: Date.now(), map };
    return map;
  } catch {
    return cachedWeights.map;
  }
}

// ================= НАПОМИНАНИЯ О БРОШЕННОЙ КОРЗИНЕ =================

async function getCartReminderSettings() {
  await ensureSchema();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT value FROM store_settings WHERE key = 'cart_reminder_settings' LIMIT 1`,
  });
  if (res.rows && res.rows.length) {
    try {
      const parsed = JSON.parse(String(res.rows[0].value || '{}'));
      const dh = Number(parsed.delayHours);
      return {
        enabled: parsed.enabled !== false,
        delayHours: Number.isFinite(dh) && dh >= 1 && dh <= 168 ? dh : DEFAULT_CART_REMINDER_SETTINGS.delayHours,
      };
    } catch { /* fallback */ }
  }
  return { ...DEFAULT_CART_REMINDER_SETTINGS };
}

async function saveCartReminderSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const dh = Number(input.delayHours);
  const next = {
    enabled: input.enabled !== false,
    delayHours: Number.isFinite(dh) && dh >= 1 && dh <= 168 ? Math.round(dh) : DEFAULT_CART_REMINDER_SETTINGS.delayHours,
  };
  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO store_settings (key, value, updated_at) VALUES ('cart_reminder_settings', ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    args: [JSON.stringify(next), now],
  });
  return next;
}

async function syncAbandonedCart(raw) {
  const body = raw && typeof raw === 'object' ? raw : {};
  const clientId = String(body.clientId || '').trim().slice(0, 80);
  const rawTg = String(body.telegramId || '').replace(/\D/g, '').trim().slice(0, 32);
  const keyId = clientId || (rawTg ? `tg_${rawTg}` : '');
  if (!keyId) return { ok: false, skipped: true };

  const username = String(body.username || '').replace(/^@/, '').trim().slice(0, 64);
  const customerName = String(body.customerName || '').trim().slice(0, 80);
  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
  const items = rawItems
    .filter((it) => it && typeof it === 'object' && (Number(it.qty) || 0) > 0)
    .map((it) => ({
      productId: String(it.productId || '').slice(0, 80),
      title: String(it.title || 'Товар').slice(0, 140),
      size: String(it.size || '').slice(0, 24),
      color: String(it.color || '').slice(0, 60),
      qty: Math.max(1, Math.min(99, Math.trunc(Number(it.qty) || 1))),
      price: Math.max(0, Number(it.price) || 0),
      image: String(it.image || '').slice(0, 500),
    }));

  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();

  if (!items.length) {
    await db.execute({
      sql: `UPDATE abandoned_carts SET items = '[]', item_count = 0, subtotal = 0, reminded = 0, updated_at = ? WHERE client_id = ?`,
      args: [now, keyId],
    });
    return { ok: true, itemCount: 0 };
  }

  let resolvedTg = rawTg;
  if (!resolvedTg) {
    const subRes = await db.execute({
      sql: `SELECT telegram_id FROM subscribers WHERE client_id = ? LIMIT 1`,
      args: [keyId],
    });
    resolvedTg = String(subRes.rows?.[0]?.telegram_id || '').trim();
  }

  const itemCount = items.reduce((s, it) => s + it.qty, 0);
  const subtotal = items.reduce((s, it) => s + it.price * it.qty, 0);
  const itemsJson = JSON.stringify(items);

  // Сбрасываем reminded = 0 только если состав корзины реально изменился
  const prevRes = await db.execute({
    sql: `SELECT items, reminded FROM abandoned_carts WHERE client_id = ? LIMIT 1`,
    args: [keyId],
  });
  const prevRow = prevRes.rows?.[0];
  const sameItems = prevRow && String(prevRow.items || '') === itemsJson;
  const nextReminded = sameItems ? Number(prevRow.reminded) || 0 : 0;

  await db.execute({
    sql: `INSERT INTO abandoned_carts (client_id, telegram_id, username, customer_name, items, item_count, subtotal, reminded, reminded_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?)
          ON CONFLICT(client_id) DO UPDATE SET
            telegram_id = CASE WHEN excluded.telegram_id != '' THEN excluded.telegram_id ELSE abandoned_carts.telegram_id END,
            username = CASE WHEN excluded.username != '' THEN excluded.username ELSE abandoned_carts.username END,
            customer_name = CASE WHEN excluded.customer_name != '' THEN excluded.customer_name ELSE abandoned_carts.customer_name END,
            items = excluded.items,
            item_count = excluded.item_count,
            subtotal = excluded.subtotal,
            reminded = excluded.reminded,
            updated_at = excluded.updated_at`,
    args: [keyId, resolvedTg, username, customerName, itemsJson, itemCount, subtotal, nextReminded, now],
  });

  return { ok: true, itemCount, subtotal };
}

async function clearAbandonedCart(clientId, telegramId = '') {
  const cleanClient = String(clientId || '').trim();
  const cleanTg = String(telegramId || '').replace(/\D/g, '').trim();
  if (!cleanClient && !cleanTg) return;
  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `UPDATE abandoned_carts SET items = '[]', item_count = 0, subtotal = 0, reminded = 0, updated_at = ?
          WHERE (client_id = ? AND ? != '') OR (telegram_id = ? AND ? != '')`,
    args: [now, cleanClient, cleanClient, cleanTg, cleanTg],
  }).catch(() => {});
}

async function deliverCartReminderRow(row) {
  const db = getDb();
  let tgId = String(row.telegram_id || '').replace(/\D/g, '').trim();
  if (!tgId && row.client_id) {
    const subRes = await db.execute({
      sql: `SELECT telegram_id FROM subscribers WHERE client_id = ? AND subscribed != 0 LIMIT 1`,
      args: [String(row.client_id)],
    });
    tgId = String(subRes.rows?.[0]?.telegram_id || '').replace(/\D/g, '').trim();
  }
  if (!tgId) return { ok: false, error: 'У клиента не привязан Telegram' };

  let items = [];
  try {
    const parsed = JSON.parse(String(row.items || '[]'));
    if (Array.isArray(parsed)) items = parsed;
  } catch { /* ignore */ }
  if (!items.length) return { ok: false, error: 'Корзина уже пуста' };

  const lines = items.slice(0, 5).map((it, idx) => {
    const meta = [it.color, it.size].filter(Boolean).join(', ');
    return `${idx + 1}. <b>${escHtml(it.title || 'Товар')}</b>${meta ? ` (${escHtml(meta)})` : ''} × ${it.qty}`;
  });
  if (items.length > 5) lines.push(`...и ещё ${items.length - 5} поз.`);

  const greeting = row.customer_name ? `${escHtml(row.customer_name)}, вы` : 'Вы';
  const msg = [
    `🛒 <b>${greeting} оставили товары в корзине DayzDrop</b>`,
    ``,
    ...lines,
    ``,
    `💰 Сумма корзины: <b>${escHtml(fmtPrice(row.subtotal || 0))}</b>`,
    `Позиции в ограниченном количестве — вернитесь в приложение, чтобы завершить оформление заказа.`,
  ].join('\n');

  const webUrl = getStorefrontUrl();
  const replyMarkup = webUrl
    ? { inline_keyboard: [[{ text: '🛍 Вернуться к корзине DayzDrop', url: webUrl }]] }
    : null;
  const firstPhoto = items.find((it) => /^https?:\/\//i.test(String(it.image || '')))?.image || '';

  const sent = await sendToTelegramUser(tgId, msg, { photoUrl: firstPhoto, replyMarkup });
  if (!sent.ok) return { ok: false, error: sent.description || 'Не удалось отправить в Telegram' };

  const now = new Date().toISOString();
  await db.execute({
    sql: `UPDATE abandoned_carts SET reminded = 1, reminded_at = ?, telegram_id = ? WHERE client_id = ?`,
    args: [now, tgId, String(row.client_id)],
  });
  return { ok: true, telegramId: tgId };
}

async function sendCartReminderManual(clientId) {
  const cleanId = String(clientId || '').trim();
  if (!cleanId) throw new Error('Не указан clientId корзины');
  await ensureSchema();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT * FROM abandoned_carts WHERE client_id = ? AND item_count > 0 LIMIT 1`,
    args: [cleanId],
  });
  const row = res.rows?.[0];
  if (!row) throw new Error('Активная корзина не найдена');
  const out = await deliverCartReminderRow(row);
  if (!out.ok) throw new Error(out.error || 'Не удалось отправить напоминание');
  return out;
}

async function processDueAbandonedCarts() {
  const settings = await getCartReminderSettings();
  if (!settings.enabled) return { processed: 0, sent: 0 };
  const cutoffIso = new Date(Date.now() - settings.delayHours * 3600 * 1000).toISOString();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT ac.*, COALESCE(NULLIF(ac.telegram_id, ''), s.telegram_id, '') AS resolved_tg
          FROM abandoned_carts ac
          LEFT JOIN subscribers s ON s.client_id = ac.client_id AND s.subscribed != 0
          WHERE ac.item_count > 0 AND ac.reminded = 0 AND ac.updated_at <= ?
          ORDER BY ac.updated_at ASC LIMIT 30`,
    args: [cutoffIso],
  });
  const rows = res.rows || [];
  let sent = 0;
  for (const r of rows) {
    if (!r.resolved_tg) continue;
    const out = await deliverCartReminderRow({ ...r, telegram_id: r.resolved_tg }).catch(() => ({ ok: false }));
    if (out.ok) sent++;
  }
  return { processed: rows.length, sent };
}

async function listAbandonedCartsAdmin() {
  await ensureSchema();
  const [settings, res] = await Promise.all([
    getCartReminderSettings(),
    getDb().execute(`SELECT ac.*, COALESCE(NULLIF(ac.telegram_id, ''), s.telegram_id, '') AS resolved_tg,
                            COALESCE(NULLIF(ac.username, ''), s.username, '') AS resolved_username,
                            COALESCE(NULLIF(ac.customer_name, ''), TRIM(s.first_name || ' ' || s.last_name), '') AS resolved_name
                     FROM abandoned_carts ac
                     LEFT JOIN subscribers s ON s.client_id = ac.client_id
                     WHERE ac.item_count > 0
                     ORDER BY ac.updated_at DESC LIMIT 100`),
  ]);

  const carts = (res.rows || []).map((r) => {
    let items = [];
    try {
      const parsed = JSON.parse(String(r.items || '[]'));
      if (Array.isArray(parsed)) items = parsed;
    } catch { /* ignore */ }
    return {
      clientId: String(r.client_id || ''),
      telegramId: String(r.resolved_tg || ''),
      username: String(r.resolved_username || ''),
      customerName: String(r.resolved_name || ''),
      items,
      itemCount: Number(r.item_count) || 0,
      subtotal: Number(r.subtotal) || 0,
      reminded: Number(r.reminded) !== 0,
      remindedAt: String(r.reminded_at || ''),
      updatedAt: String(r.updated_at || ''),
    };
  });

  return {
    settings,
    carts,
    stats: {
      activeCount: carts.length,
      withTelegramCount: carts.filter((c) => Boolean(c.telegramId)).length,
      remindedCount: carts.filter((c) => c.reminded).length,
      potentialRevenue: carts.reduce((s, c) => s + c.subtotal, 0),
    },
  };
}

// ================= АНАЛИТИКА ПРОДАЖ =================

async function getSalesAnalytics({ days = 30 } = {}) {
  await ensureSchema();
  const db = getDb();
  const [ordersRes, weightsMap] = await Promise.all([
    db.execute(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 1000`),
    fetchProductWeightsMap(),
  ]);

  const allOrders = ordersRes.rows || [];
  const periodDays = days === 'all' ? 0 : Math.max(1, Math.min(365, Number(days) || 30));
  const cutoffTs = periodDays > 0 ? Date.now() - periodDays * 86400 * 1000 : 0;

  const filtered = allOrders.filter((r) => {
    if (!cutoffTs) return true;
    const ts = Date.parse(String(r.created_at || ''));
    return Number.isFinite(ts) ? ts >= cutoffTs : true;
  });

  let revenue = 0;
  let confirmedRevenue = 0;
  let totalDiscount = 0;
  let totalBonusUsed = 0;
  let totalItemsSold = 0;
  let totalWeightGrams = 0;
  let cancelledCount = 0;
  let deliveredCount = 0;
  let expressCount = 0;
  let standardCount = 0;

  const customerOrdersCount = new Map();
  const productStats = new Map();
  const paymentCounts = { uzcard_humo: 0, visa: 0, cash: 0, other: 0 };
  const dailyMap = new Map();

  const chartDays = periodDays > 0 ? Math.min(periodDays, 30) : 14;
  for (let i = chartDays - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400 * 1000);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { date: key, revenue: 0, orders: 0 });
  }

  for (const r of filtered) {
    const status = String(r.order_status || 'new');
    const payStatus = String(r.payment_status || '');
    const isCancelled = status === 'cancelled';
    const orderTotal = Math.max(0, Number(r.total) || 0);
    const dayKey = String(r.created_at || '').slice(0, 10);

    if (isCancelled) {
      cancelledCount++;
      continue;
    }

    revenue += orderTotal;
    totalDiscount += Math.max(0, Number(r.discount) || 0);
    totalBonusUsed += Math.max(0, Number(r.bonus_used) || 0);
    if (status === 'delivered') deliveredCount++;
    if (status === 'delivered' || payStatus === 'paid' || /оплачено/i.test(payStatus)) {
      confirmedRevenue += orderTotal;
    }

    if (String(r.delivery_method || 'standard') === 'express') expressCount++;
    else standardCount++;

    const pm = String(r.payment_method || '');
    if (pm === 'uzcard_humo' || pm === 'card') paymentCounts.uzcard_humo++;
    else if (pm === 'visa') paymentCounts.visa++;
    else if (pm === 'cash') paymentCounts.cash++;
    else paymentCounts.other++;

    const custKey = String(r.telegram_id || r.client_id || r.customer_phone || '').trim();
    if (custKey) customerOrdersCount.set(custKey, (customerOrdersCount.get(custKey) || 0) + 1);

    if (dayKey && dailyMap.has(dayKey)) {
      const slot = dailyMap.get(dayKey);
      slot.revenue += orderTotal;
      slot.orders += 1;
    }

    let items = [];
    try {
      const parsed = typeof r.items === 'string' ? JSON.parse(r.items) : r.items;
      if (Array.isArray(parsed)) items = parsed;
    } catch { /* ignore */ }

    for (const it of items) {
      const qty = Math.max(1, Number(it.qty) || 1);
      const price = Math.max(0, Number(it.price) || 0);
      const pid = String(it.productId || it.title || 'item');
      const title = String(it.title || 'Товар').trim();
      totalItemsSold += qty;
      const unitWeight = weightsMap.get(String(it.productId || '')) || 0;
      totalWeightGrams += unitWeight * qty;

      const prev = productStats.get(pid) || { productId: pid, title, qty: 0, revenue: 0, weightGrams: unitWeight };
      prev.qty += qty;
      prev.revenue += price * qty;
      productStats.set(pid, prev);
    }
  }

  const activeOrdersCount = filtered.length - cancelledCount;
  const avgOrderValue = activeOrdersCount > 0 ? Math.round(revenue / activeOrdersCount) : 0;
  const uniqueCustomers = customerOrdersCount.size;
  const repeatCustomers = Array.from(customerOrdersCount.values()).filter((c) => c >= 2).length;

  return {
    hasRealOrders: allOrders.length > 0,
    periodDays: periodDays || 'all',
    summary: {
      totalOrders: filtered.length,
      activeOrders: activeOrdersCount,
      deliveredOrders: deliveredCount,
      cancelledOrders: cancelledCount,
      revenue,
      confirmedRevenue,
      avgOrderValue,
      totalDiscount,
      totalBonusUsed,
      totalItemsSold,
      totalWeightGrams,
      uniqueCustomers,
      repeatCustomers,
      expressOrders: expressCount,
      standardOrders: standardCount,
    },
    paymentCounts,
    dailySeries: Array.from(dailyMap.values()),
    topProducts: Array.from(productStats.values())
      .sort((a, b) => (b.qty - a.qty) || (b.revenue - a.revenue))
      .slice(0, 8),
  };
}

module.exports = {
  getCartReminderSettings,
  saveCartReminderSettings,
  syncAbandonedCart,
  clearAbandonedCart,
  sendCartReminderManual,
  processDueAbandonedCarts,
  listAbandonedCartsAdmin,
  getSalesAnalytics,
};
