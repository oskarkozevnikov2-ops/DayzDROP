const crypto = require('crypto');
const { getDb, ensureSchema } = require('./db');
const { sendToTelegramUser, buildProductReplyMarkup, fmtPrice, escHtml } = require('./telegram');

const DEFAULT_PAYMENT_SETTINGS = {
  uzcardCard: process.env.UZCARD_HUMO_CARD || '8600 0000 0000 0000',
  visaCard: process.env.VISA_CARD || '4000 0000 0000 0000',
  cardHolder: process.env.PAYMENT_CARD_HOLDER || 'OSKAR KOZEVNIKOV',
  bankNote: 'Проверка платежа обычно занимает до 30 минут. Это ориентировочное время — заказ подтверждается вручную после проверки перевода.',
};

async function getPaymentSettings() {
  await ensureSchema();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT value FROM store_settings WHERE key = 'payment_requisites' LIMIT 1`,
  });
  if (res.rows && res.rows.length) {
    try {
      const parsed = JSON.parse(String(res.rows[0].value || '{}'));
      return {
        uzcardCard: String(parsed.uzcardCard || DEFAULT_PAYMENT_SETTINGS.uzcardCard).trim(),
        visaCard: String(parsed.visaCard || DEFAULT_PAYMENT_SETTINGS.visaCard).trim(),
        cardHolder: String(parsed.cardHolder || DEFAULT_PAYMENT_SETTINGS.cardHolder).trim(),
        bankNote: String(parsed.bankNote || DEFAULT_PAYMENT_SETTINGS.bankNote).trim(),
      };
    } catch { /* fallback */ }
  }
  return { ...DEFAULT_PAYMENT_SETTINGS };
}

async function savePaymentSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const next = {
    uzcardCard: String(input.uzcardCard || '').trim().slice(0, 40) || DEFAULT_PAYMENT_SETTINGS.uzcardCard,
    visaCard: String(input.visaCard || '').trim().slice(0, 40) || DEFAULT_PAYMENT_SETTINGS.visaCard,
    cardHolder: String(input.cardHolder || '').trim().slice(0, 80) || DEFAULT_PAYMENT_SETTINGS.cardHolder,
    bankNote: String(input.bankNote || '').trim().slice(0, 300) || DEFAULT_PAYMENT_SETTINGS.bankNote,
  };
  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO store_settings (key, value, updated_at) VALUES ('payment_requisites', ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    args: [JSON.stringify(next), now],
  });
  return next;
}

async function registerSubscriber(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const tgId = String(input.telegramId || '').replace(/\D/g, '').trim().slice(0, 32);
  if (!tgId) return { ok: false, skipped: true };
  const clientId = String(input.clientId || '').trim().slice(0, 80);
  const username = String(input.username || '').replace(/^@/, '').trim().slice(0, 64);
  const firstName = String(input.firstName || '').trim().slice(0, 80);
  const lastName = String(input.lastName || '').trim().slice(0, 80);
  const phone = String(input.phone || '').trim().slice(0, 30);
  const now = new Date().toISOString();

  await ensureSchema();
  const db = getDb();
  await db.execute({
    sql: `INSERT INTO subscribers (telegram_id, client_id, username, first_name, last_name, phone, subscribed, last_seen_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT(telegram_id) DO UPDATE SET
            client_id = CASE WHEN excluded.client_id != '' THEN excluded.client_id ELSE subscribers.client_id END,
            username = CASE WHEN excluded.username != '' THEN excluded.username ELSE subscribers.username END,
            first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE subscribers.first_name END,
            last_name = CASE WHEN excluded.last_name != '' THEN excluded.last_name ELSE subscribers.last_name END,
            phone = CASE WHEN excluded.phone != '' THEN excluded.phone ELSE subscribers.phone END,
            last_seen_at = excluded.last_seen_at`,
    args: [tgId, clientId, username, firstName, lastName, phone, now, now],
  });
  return { ok: true, telegramId: tgId };
}

async function listSubscribersStats() {
  await ensureSchema();
  const db = getDb();
  const res = await db.execute(`SELECT telegram_id, client_id, username, first_name, last_name, phone, subscribed, last_seen_at FROM subscribers ORDER BY last_seen_at DESC LIMIT 500`);
  const rows = res.rows || [];
  return {
    total: rows.length,
    active: rows.filter((r) => Number(r.subscribed) !== 0).length,
    subscribers: rows.map((r) => ({
      telegramId: String(r.telegram_id || ''),
      clientId: String(r.client_id || ''),
      username: String(r.username || ''),
      firstName: String(r.first_name || ''),
      lastName: String(r.last_name || ''),
      phone: String(r.phone || ''),
      subscribed: Number(r.subscribed) !== 0,
      lastSeenAt: String(r.last_seen_at || ''),
    })),
  };
}

async function syncFavorite(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const clientId = String(input.clientId || '').trim().slice(0, 80);
  const telegramId = String(input.telegramId || '').replace(/\D/g, '').trim().slice(0, 32);
  const productId = String(input.productId || '').trim().slice(0, 120);
  const action = input.action === 'remove' ? 'remove' : 'add';
  const productTitle = String(input.productTitle || '').trim().slice(0, 160);
  const priceNum = Number(input.price);
  const lastPrice = Number.isFinite(priceNum) && priceNum >= 0 ? priceNum : 0;

  if (!clientId || !productId) return { ok: false, error: 'Не указаны clientId или productId' };

  await ensureSchema();
  const db = getDb();
  if (action === 'remove') {
    await db.execute({
      sql: `DELETE FROM user_favorites WHERE client_id = ? AND product_id = ?`,
      args: [clientId, productId],
    });
    return { ok: true, action: 'remove' };
  }

  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO user_favorites (client_id, telegram_id, product_id, product_title, last_price, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(client_id, product_id) DO UPDATE SET
            telegram_id = CASE WHEN excluded.telegram_id != '' THEN excluded.telegram_id ELSE user_favorites.telegram_id END,
            product_title = CASE WHEN excluded.product_title != '' THEN excluded.product_title ELSE user_favorites.product_title END,
            last_price = CASE WHEN excluded.last_price > 0 THEN excluded.last_price ELSE user_favorites.last_price END`,
    args: [clientId, telegramId, productId, productTitle, lastPrice, now],
  });
  return { ok: true, action: 'add' };
}

async function sendBroadcast({ title = '', message = '', photoUrl = '', productId = '' }) {
  const cleanMsg = String(message || '').trim().slice(0, 3500);
  const cleanTitle = String(title || '').trim().slice(0, 120);
  const cleanPhoto = String(photoUrl || '').trim().slice(0, 1000);
  const cleanProductId = String(productId || '').trim().slice(0, 120);
  if (!cleanMsg) throw new Error('Введите текст рассылки');

  await ensureSchema();
  const db = getDb();
  const subRes = await db.execute(`SELECT telegram_id FROM subscribers WHERE subscribed != 0`);
  const targets = (subRes.rows || []).map((r) => String(r.telegram_id || '').trim()).filter(Boolean);

  const formattedText = [
    cleanTitle ? `<b>${escHtml(cleanTitle)}</b>\n` : '',
    escHtml(cleanMsg),
  ].filter(Boolean).join('');
  const replyMarkup = cleanProductId ? buildProductReplyMarkup(cleanProductId) : null;

  let sentCount = 0;
  let failedCount = 0;
  for (const tgId of targets) {
    const res = await sendToTelegramUser(tgId, formattedText, { photoUrl: cleanPhoto, replyMarkup });
    if (res.ok) sentCount++;
    else failedCount++;
  }

  const id = 'bc_' + crypto.randomBytes(6).toString('hex');
  const createdAt = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO broadcast_logs (id, kind, title, message, photo_url, product_id, total_targets, sent_count, failed_count, created_at)
          VALUES (?, 'broadcast', ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, cleanTitle, cleanMsg, cleanPhoto, cleanProductId, targets.length, sentCount, failedCount, createdAt],
  });

  return { ok: true, id, totalTargets: targets.length, sentCount, failedCount, createdAt };
}

async function notifyPriceDrop({ productId, productTitle = '', oldPrice = 0, newPrice = 0, photoUrl = '' }) {
  const pid = String(productId || '').trim();
  const prev = Number(oldPrice) || 0;
  const next = Number(newPrice) || 0;
  if (!pid || next <= 0 || prev <= next) {
    return { ok: true, skipped: true, sentCount: 0, totalTargets: 0 };
  }

  await ensureSchema();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT uf.client_id, uf.telegram_id, s.telegram_id AS sub_tg_id
          FROM user_favorites uf
          LEFT JOIN subscribers s ON s.client_id = uf.client_id AND s.subscribed != 0
          WHERE uf.product_id = ?`,
    args: [pid],
  });

  const seenTg = new Set();
  const rows = res.rows || [];
  for (const r of rows) {
    const tgId = String(r.telegram_id || r.sub_tg_id || '').replace(/\D/g, '').trim();
    if (tgId) seenTg.add(tgId);
  }
  const targets = Array.from(seenTg);

  const safeTitle = String(productTitle || 'Товар').trim();
  const msg = [
    `🔥 <b>Цена на товар из вашего избранного списка снизилась!</b>`,
    ``,
    `<b>${escHtml(safeTitle)}</b>`,
    `Раньше — <s>${escHtml(fmtPrice(prev))}</s>`,
    `Сейчас — <b>${escHtml(fmtPrice(next))}</b>`,
    ``,
    `Успейте заказать по новой цене.`,
  ].join('\n');
  const replyMarkup = buildProductReplyMarkup(pid);

  let sentCount = 0;
  let failedCount = 0;
  for (const tgId of targets) {
    const sent = await sendToTelegramUser(tgId, msg, { photoUrl, replyMarkup });
    if (sent.ok) sentCount++;
    else failedCount++;
  }

  await db.execute({
    sql: `UPDATE user_favorites SET last_price = ? WHERE product_id = ?`,
    args: [next, pid],
  });

  if (targets.length > 0) {
    const id = 'pd_' + crypto.randomBytes(6).toString('hex');
    await db.execute({
      sql: `INSERT INTO broadcast_logs (id, kind, title, message, photo_url, product_id, total_targets, sent_count, failed_count, created_at)
            VALUES (?, 'price_drop', ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        `Снижение цены: ${safeTitle}`,
        `Раньше — ${fmtPrice(prev)}, сейчас — ${fmtPrice(next)}`,
        String(photoUrl || '').slice(0, 1000),
        pid,
        targets.length,
        sentCount,
        failedCount,
        new Date().toISOString(),
      ],
    });
  }

  return { ok: true, totalTargets: targets.length, sentCount, failedCount };
}

async function listBroadcastLogs() {
  await ensureSchema();
  const db = getDb();
  const res = await db.execute(`SELECT * FROM broadcast_logs ORDER BY created_at DESC LIMIT 40`);
  return (res.rows || []).map((r) => ({
    id: String(r.id || ''),
    kind: String(r.kind || 'broadcast'),
    title: String(r.title || ''),
    message: String(r.message || ''),
    photoUrl: String(r.photo_url || ''),
    productId: String(r.product_id || ''),
    totalTargets: Number(r.total_targets) || 0,
    sentCount: Number(r.sent_count) || 0,
    failedCount: Number(r.failed_count) || 0,
    createdAt: String(r.created_at || ''),
  }));
}

module.exports = {
  getPaymentSettings,
  savePaymentSettings,
  registerSubscriber,
  listSubscribersStats,
  syncFavorite,
  sendBroadcast,
  notifyPriceDrop,
  listBroadcastLogs,
};
