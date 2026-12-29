const crypto = require('crypto');
const { getDb, ensureSchema } = require('./db');
const { sendToTelegramUser, fmtPrice, escHtml } = require('./telegram');

const DEFAULT_PROMOS = [
  { code: 'DAYZ10', discount_type: 'percent', discount_value: 10, note: 'Приветственная скидка 10% от DAYZDROP CLUB' },
];

let defaultPromosSeeded = false;
async function ensureDefaultPromos() {
  if (defaultPromosSeeded) return;
  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();
  for (const p of DEFAULT_PROMOS) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO promo_codes (code, discount_type, discount_value, target_client_id, target_telegram_id, expires_at, max_uses, used_count, active, note, created_at)
            VALUES (?, ?, ?, '', '', '', 0, 0, 1, ?, ?)`,
      args: [p.code, p.discount_type, p.discount_value, p.note, now],
    }).catch(() => {});
  }
  defaultPromosSeeded = true;
}

function normalizeClientKey(clientId, telegramId) {
  const cleanClient = String(clientId || '').trim().slice(0, 80);
  const cleanTg = String(telegramId || '').replace(/\D/g, '').trim().slice(0, 32);
  if (cleanClient) return { clientId: cleanClient, telegramId: cleanTg };
  if (cleanTg) return { clientId: `tg_${cleanTg}`, telegramId: cleanTg };
  return { clientId: '', telegramId: '' };
}

function isPromoExpired(expiresAt) {
  if (!expiresAt) return false;
  const ts = Date.parse(expiresAt);
  return Number.isFinite(ts) && ts < Date.now();
}

async function getOrCreateWallet(clientId, { telegramId = '', username = '', customerName = '' } = {}) {
  const key = normalizeClientKey(clientId, telegramId);
  if (!key.clientId) return { clientId: '', telegramId: '', balance: 0, totalEarned: 0, totalSpent: 0 };
  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT OR IGNORE INTO club_wallets (client_id, telegram_id, username, customer_name, balance, total_earned, total_spent, updated_at)
          VALUES (?, ?, ?, ?, 0, 0, 0, ?)`,
    args: [key.clientId, key.telegramId, String(username || '').replace(/^@/, '').slice(0, 64), String(customerName || '').slice(0, 80), now],
  });
  if (key.telegramId || username || customerName) {
    await db.execute({
      sql: `UPDATE club_wallets SET
              telegram_id = CASE WHEN ? != '' THEN ? ELSE telegram_id END,
              username = CASE WHEN ? != '' THEN ? ELSE username END,
              customer_name = CASE WHEN ? != '' THEN ? ELSE customer_name END,
              updated_at = ?
            WHERE client_id = ?`,
      args: [
        key.telegramId, key.telegramId,
        String(username || '').replace(/^@/, '').slice(0, 64), String(username || '').replace(/^@/, '').slice(0, 64),
        String(customerName || '').slice(0, 80), String(customerName || '').slice(0, 80),
        now, key.clientId,
      ],
    });
  }
  const res = await db.execute({
    sql: `SELECT * FROM club_wallets WHERE client_id = ? LIMIT 1`,
    args: [key.clientId],
  });
  const r = res.rows?.[0];
  return {
    clientId: key.clientId,
    telegramId: String(r?.telegram_id || key.telegramId || ''),
    username: String(r?.username || ''),
    customerName: String(r?.customer_name || ''),
    balance: Math.max(0, Number(r?.balance) || 0),
    totalEarned: Math.max(0, Number(r?.total_earned) || 0),
    totalSpent: Math.max(0, Number(r?.total_spent) || 0),
    updatedAt: String(r?.updated_at || now),
  };
}

async function getClubProfile(clientId, telegramId = '') {
  const key = normalizeClientKey(clientId, telegramId);
  await ensureDefaultPromos();
  if (!key.clientId) {
    return {
      wallet: { clientId: '', balance: 0, totalEarned: 0, totalSpent: 0 },
      transactions: [],
      availablePromos: [],
      usedPromos: [],
      ordersCount: 0,
      totalOrdersSum: 0,
    };
  }
  const db = getDb();
  const wallet = await getOrCreateWallet(key.clientId, { telegramId: key.telegramId });

  const [txRes, promoRes, usedRes, ordRes] = await Promise.all([
    db.execute({
      sql: `SELECT * FROM bonus_transactions WHERE client_id = ? OR (? != '' AND telegram_id = ?) ORDER BY created_at DESC LIMIT 50`,
      args: [key.clientId, key.telegramId, key.telegramId],
    }),
    db.execute({
      sql: `SELECT * FROM promo_codes WHERE active != 0 AND (
              (target_client_id = '' AND target_telegram_id = '')
              OR target_client_id = ?
              OR (? != '' AND target_telegram_id = ?)
            ) ORDER BY created_at DESC`,
      args: [key.clientId, key.telegramId, key.telegramId],
    }),
    db.execute({
      sql: `SELECT * FROM promo_usages WHERE client_id = ? ORDER BY used_at DESC LIMIT 50`,
      args: [key.clientId],
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS cnt, COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total ELSE 0 END), 0) AS total_sum
            FROM orders WHERE client_id = ? OR (? != '' AND telegram_id = ?)`,
      args: [key.clientId, key.telegramId, key.telegramId],
    }),
  ]);

  const usedSet = new Set((usedRes.rows || []).map((u) => String(u.code || '').toUpperCase()));
  const availablePromos = (promoRes.rows || [])
    .filter((p) => {
      if (isPromoExpired(p.expires_at)) return false;
      const maxU = Number(p.max_uses) || 0;
      const usedC = Number(p.used_count) || 0;
      if (maxU > 0 && usedC >= maxU) return false;
      const isPersonal = Boolean(p.target_client_id || p.target_telegram_id);
      if (isPersonal && usedSet.has(String(p.code || '').toUpperCase())) return false;
      return true;
    })
    .map((p) => ({
      code: String(p.code || ''),
      discountType: p.discount_type === 'fixed' ? 'fixed' : 'percent',
      discountValue: Number(p.discount_value) || 0,
      expiresAt: String(p.expires_at || ''),
      isPersonal: Boolean(p.target_client_id || p.target_telegram_id),
      note: String(p.note || ''),
    }));

  const usedPromos = (usedRes.rows || []).map((u) => ({
    code: String(u.code || ''),
    orderId: String(u.order_id || ''),
    discountAmount: Number(u.discount_amount) || 0,
    usedAt: String(u.used_at || ''),
  }));

  const transactions = (txRes.rows || []).map((t) => ({
    id: String(t.id || ''),
    amount: Number(t.amount) || 0,
    kind: String(t.kind || 'earn'),
    reason: String(t.reason || ''),
    orderId: String(t.order_id || ''),
    createdAt: String(t.created_at || ''),
  }));

  return {
    wallet,
    transactions,
    availablePromos,
    usedPromos,
    ordersCount: Number(ordRes.rows?.[0]?.cnt) || 0,
    totalOrdersSum: Number(ordRes.rows?.[0]?.total_sum) || 0,
  };
}

async function validatePromoCode(rawCode, { clientId = '', telegramId = '', subtotal = 0 } = {}) {
  const code = String(rawCode || '').trim().toUpperCase().slice(0, 32);
  if (!code) return { valid: false, error: 'Введите промокод' };
  await ensureDefaultPromos();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT * FROM promo_codes WHERE UPPER(code) = ? LIMIT 1`,
    args: [code],
  });
  const row = res.rows?.[0];
  if (!row || Number(row.active) === 0) {
    return { valid: false, error: 'Промокод не найден или неактивен' };
  }
  if (isPromoExpired(row.expires_at)) {
    return { valid: false, error: 'Срок действия промокода истёк' };
  }
  const maxU = Number(row.max_uses) || 0;
  const usedC = Number(row.used_count) || 0;
  if (maxU > 0 && usedC >= maxU) {
    return { valid: false, error: 'Лимит использований промокода исчерпан' };
  }
  const key = normalizeClientKey(clientId, telegramId);
  const tClient = String(row.target_client_id || '').trim();
  const tTg = String(row.target_telegram_id || '').trim();
  if ((tClient || tTg) && key.clientId !== tClient && (!key.telegramId || key.telegramId !== tTg)) {
    return { valid: false, error: 'Этот промокод выдан персонально другому покупателю' };
  }
  if (key.clientId && (tClient || tTg)) {
    const usedCheck = await db.execute({
      sql: `SELECT id FROM promo_usages WHERE UPPER(code) = ? AND client_id = ? LIMIT 1`,
      args: [code, key.clientId],
    });
    if (usedCheck.rows && usedCheck.rows.length) {
      return { valid: false, error: 'Вы уже использовали этот промокод' };
    }
  }
  const safeSub = Math.max(0, Number(subtotal) || 0);
  const discountType = row.discount_type === 'fixed' ? 'fixed' : 'percent';
  const discountValue = Math.max(0, Number(row.discount_value) || 0);
  const discountAmount = discountType === 'fixed'
    ? Math.min(safeSub, Math.round(discountValue))
    : Math.round(safeSub * Math.min(100, discountValue) / 100);

  return {
    valid: true,
    code: String(row.code),
    discountType,
    discountValue,
    discountAmount,
    expiresAt: String(row.expires_at || ''),
    note: String(row.note || ''),
  };
}

async function recordPromoUsage(code, clientId, orderId, discountAmount) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return;
  await ensureSchema();
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute({
    sql: `UPDATE promo_codes SET used_count = used_count + 1 WHERE UPPER(code) = ?`,
    args: [cleanCode],
  });
  await db.execute({
    sql: `INSERT INTO promo_usages (id, code, client_id, order_id, discount_amount, used_at) VALUES (?, ?, ?, ?, ?, ?)`,
    args: ['pu_' + crypto.randomBytes(6).toString('hex'), cleanCode, String(clientId || ''), String(orderId || ''), Math.max(0, Number(discountAmount) || 0), now],
  });
}

async function adjustClubBonus({ clientId = '', telegramId = '', username = '', customerName = '', amount = 0, reason = '', orderId = '', notifyUser = true }) {
  const key = normalizeClientKey(clientId, telegramId);
  if (!key.clientId) throw new Error('Укажите пользователя (clientId или Telegram ID)');
  const delta = Math.round(Number(amount) || 0);
  if (!delta) throw new Error('Сумма бонусов должна отличаться от нуля');

  const wallet = await getOrCreateWallet(key.clientId, { telegramId: key.telegramId, username, customerName });
  const nextBalance = Math.max(0, wallet.balance + delta);
  const actualDelta = nextBalance - wallet.balance;
  if (actualDelta === 0 && delta < 0) throw new Error('Недостаточно бонусов на балансе');

  const nextEarned = actualDelta > 0 ? wallet.totalEarned + actualDelta : wallet.totalEarned;
  const nextSpent = actualDelta < 0 ? wallet.totalSpent + Math.abs(actualDelta) : wallet.totalSpent;
  const kind = orderId
    ? (actualDelta > 0 ? 'earn' : 'spend')
    : (actualDelta > 0 ? 'admin_grant' : 'admin_deduct');
  const now = new Date().toISOString();

  const db = getDb();
  await db.execute({
    sql: `UPDATE club_wallets SET balance = ?, total_earned = ?, total_spent = ?, updated_at = ? WHERE client_id = ?`,
    args: [nextBalance, nextEarned, nextSpent, now, key.clientId],
  });
  const txId = 'btx_' + crypto.randomBytes(6).toString('hex');
  await db.execute({
    sql: `INSERT INTO bonus_transactions (id, client_id, telegram_id, amount, kind, reason, order_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [txId, key.clientId, wallet.telegramId || key.telegramId, actualDelta, kind, String(reason || '').slice(0, 200), String(orderId || ''), now],
  });

  const targetTg = wallet.telegramId || key.telegramId;
  if (notifyUser && targetTg && !orderId) {
    const msg = actualDelta > 0
      ? [
          `🎁 <b>DAYZDROP CLUB: начислены бонусы!</b>`,
          `Вам начислено <b>+${escHtml(fmtPrice(actualDelta))}</b>`,
          reason ? `📝 ${escHtml(reason)}` : '',
          `💎 Текущий баланс: <b>${escHtml(fmtPrice(nextBalance))}</b>`,
        ].filter(Boolean).join('\n')
      : [
          `💎 <b>DAYZDROP CLUB: списание бонусов</b>`,
          `Списано: <b>−${escHtml(fmtPrice(Math.abs(actualDelta)))}</b>`,
          reason ? `📝 ${escHtml(reason)}` : '',
          `Остаток на балансе: <b>${escHtml(fmtPrice(nextBalance))}</b>`,
        ].filter(Boolean).join('\n');
    await sendToTelegramUser(targetTg, msg).catch(() => {});
  }

  return {
    ok: true,
    clientId: key.clientId,
    balance: nextBalance,
    delta: actualDelta,
    txId,
  };
}

async function createPromoCode({ code, discountType = 'percent', discountValue = 10, targetClientId = '', targetTelegramId = '', expiresAt = '', maxUses = 0, note = '' }) {
  const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
  if (cleanCode.length < 3) throw new Error('Промокод должен содержать минимум 3 символа (латиница/цифры)');
  const type = discountType === 'fixed' ? 'fixed' : 'percent';
  const val = Number(discountValue) || 0;
  if (val <= 0 || (type === 'percent' && val > 90)) {
    throw new Error(type === 'percent' ? 'Процент скидки должен быть от 1 до 90%' : 'Укажите корректную сумму скидки');
  }
  const key = normalizeClientKey(targetClientId, targetTelegramId);
  const cleanExpires = String(expiresAt || '').trim().slice(0, 40);
  const cleanMaxUses = Math.max(0, Math.trunc(Number(maxUses) || 0));
  const cleanNote = String(note || '').trim().slice(0, 200);
  const now = new Date().toISOString();

  await ensureSchema();
  const db = getDb();
  await db.execute({
    sql: `INSERT INTO promo_codes (code, discount_type, discount_value, target_client_id, target_telegram_id, expires_at, max_uses, used_count, active, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
          ON CONFLICT(code) DO UPDATE SET
            discount_type = excluded.discount_type,
            discount_value = excluded.discount_value,
            target_client_id = excluded.target_client_id,
            target_telegram_id = excluded.target_telegram_id,
            expires_at = excluded.expires_at,
            max_uses = excluded.max_uses,
            active = 1,
            note = excluded.note`,
    args: [cleanCode, type, val, key.clientId, key.telegramId, cleanExpires, cleanMaxUses, cleanNote, now],
  });

  if (key.telegramId) {
    const discLabel = type === 'fixed' ? fmtPrice(val) : `${val}%`;
    const expLine = cleanExpires ? `\n⏳ Действует до: ${escHtml(cleanExpires)}` : '';
    const msg = [
      `🎟 <b>Персональный промокод DAYZDROP CLUB!</b>`,
      `Промокод: <code>${escHtml(cleanCode)}</code>`,
      `Скидка: <b>${escHtml(discLabel)}</b>${expLine}`,
      cleanNote ? `📝 ${escHtml(cleanNote)}` : '',
      `\nПримените его при оформлении следующего заказа в приложении!`,
    ].filter(Boolean).join('\n');
    await sendToTelegramUser(key.telegramId, msg).catch(() => {});
  }

  return { ok: true, code: cleanCode };
}

async function deletePromoCode(code) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new Error('Не указан промокод');
  await ensureSchema();
  const db = getDb();
  await db.execute({
    sql: `DELETE FROM promo_codes WHERE UPPER(code) = ?`,
    args: [cleanCode],
  });
  return { ok: true, deletedCode: cleanCode };
}

async function getAdminClubOverview() {
  await ensureDefaultPromos();
  const db = getDb();
  const [walletsRes, subsRes, ordersRes, promosRes, txRes] = await Promise.all([
    db.execute(`SELECT * FROM club_wallets ORDER BY balance DESC, updated_at DESC LIMIT 200`),
    db.execute(`SELECT telegram_id, client_id, username, first_name, last_name, phone FROM subscribers ORDER BY last_seen_at DESC LIMIT 200`),
    db.execute(`SELECT client_id, telegram_id, telegram_username, customer_name, customer_phone, COUNT(*) AS orders_count, SUM(CASE WHEN order_status != 'cancelled' THEN total ELSE 0 END) AS spent FROM orders WHERE client_id != '' GROUP BY client_id LIMIT 200`),
    db.execute(`SELECT * FROM promo_codes ORDER BY created_at DESC LIMIT 100`),
    db.execute(`SELECT * FROM bonus_transactions ORDER BY created_at DESC LIMIT 40`),
  ]);

  const membersMap = new Map();
  const upsertMember = (cid, patch) => {
    if (!cid) return;
    const prev = membersMap.get(cid) || {
      clientId: cid,
      telegramId: '',
      username: '',
      name: '',
      phone: '',
      balance: 0,
      totalEarned: 0,
      totalSpent: 0,
      ordersCount: 0,
      ordersTotal: 0,
    };
    membersMap.set(cid, {
      ...prev,
      telegramId: patch.telegramId || prev.telegramId,
      username: patch.username || prev.username,
      name: patch.name || prev.name,
      phone: patch.phone || prev.phone,
      balance: patch.balance !== undefined ? patch.balance : prev.balance,
      totalEarned: patch.totalEarned !== undefined ? patch.totalEarned : prev.totalEarned,
      totalSpent: patch.totalSpent !== undefined ? patch.totalSpent : prev.totalSpent,
      ordersCount: patch.ordersCount !== undefined ? patch.ordersCount : prev.ordersCount,
      ordersTotal: patch.ordersTotal !== undefined ? patch.ordersTotal : prev.ordersTotal,
    });
  };

  (subsRes.rows || []).forEach((s) => {
    const cid = String(s.client_id || (s.telegram_id ? `tg_${s.telegram_id}` : ''));
    const fullName = [s.first_name, s.last_name].filter(Boolean).join(' ').trim();
    upsertMember(cid, {
      telegramId: String(s.telegram_id || ''),
      username: String(s.username || ''),
      name: fullName,
      phone: String(s.phone || ''),
    });
  });

  (ordersRes.rows || []).forEach((o) => {
    upsertMember(String(o.client_id || ''), {
      telegramId: String(o.telegram_id || ''),
      username: String(o.telegram_username || ''),
      name: String(o.customer_name || ''),
      phone: String(o.customer_phone || ''),
      ordersCount: Number(o.orders_count) || 0,
      ordersTotal: Number(o.spent) || 0,
    });
  });

  (walletsRes.rows || []).forEach((w) => {
    upsertMember(String(w.client_id || ''), {
      telegramId: String(w.telegram_id || ''),
      username: String(w.username || ''),
      name: String(w.customer_name || ''),
      balance: Number(w.balance) || 0,
      totalEarned: Number(w.total_earned) || 0,
      totalSpent: Number(w.total_spent) || 0,
    });
  });

  return {
    members: Array.from(membersMap.values()).sort((a, b) => (b.balance - a.balance) || (b.ordersCount - a.ordersCount)),
    promos: (promosRes.rows || []).map((p) => ({
      code: String(p.code || ''),
      discountType: p.discount_type === 'fixed' ? 'fixed' : 'percent',
      discountValue: Number(p.discount_value) || 0,
      targetClientId: String(p.target_client_id || ''),
      targetTelegramId: String(p.target_telegram_id || ''),
      expiresAt: String(p.expires_at || ''),
      maxUses: Number(p.max_uses) || 0,
      usedCount: Number(p.used_count) || 0,
      active: Number(p.active) !== 0,
      note: String(p.note || ''),
      createdAt: String(p.created_at || ''),
    })),
    transactions: (txRes.rows || []).map((t) => ({
      id: String(t.id || ''),
      clientId: String(t.client_id || ''),
      telegramId: String(t.telegram_id || ''),
      amount: Number(t.amount) || 0,
      kind: String(t.kind || ''),
      reason: String(t.reason || ''),
      orderId: String(t.order_id || ''),
      createdAt: String(t.created_at || ''),
    })),
  };
}

module.exports = {
  getOrCreateWallet,
  getClubProfile,
  validatePromoCode,
  recordPromoUsage,
  adjustClubBonus,
  createPromoCode,
  deletePromoCode,
  getAdminClubOverview,
};
