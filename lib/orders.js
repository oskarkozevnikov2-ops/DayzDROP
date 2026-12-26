const crypto = require('crypto');
const { getDb, ensureSchema } = require('./db');
const { notifyNewOrder } = require('./telegram');

const ALLOWED_PAYMENT_METHODS = new Set(['card', 'payme', 'click', 'cash']);
const ALLOWED_ORDER_STATUSES = new Set(['new', 'processing', 'shipped', 'delivered', 'cancelled']);
const PROMO_DISCOUNTS = { DAYZ10: 0.1, OSKAR10: 0.1 };

const toSafeAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

class OrderValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function parseOrderRow(row, includePrivate = false) {
  let items = [];
  try {
    const parsed = typeof row.items === 'string' ? JSON.parse(row.items) : row.items;
    if (Array.isArray(parsed)) items = parsed;
  } catch { /* ignore */ }

  const base = {
    id: String(row.id || ''),
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    deliveryAddress: String(row.delivery_address || ''),
    items,
    subtotal: Number(row.subtotal) || 0,
    discount: Number(row.discount) || 0,
    total: Number(row.total) || 0,
    promoCode: String(row.promo_code || ''),
    paymentMethod: String(row.payment_method || ''),
    paymentStatus: String(row.payment_status || ''),
    orderStatus: ALLOWED_ORDER_STATUSES.has(row.order_status) ? row.order_status : 'new',
    telegramUsername: String(row.telegram_username || ''),
    createdAt: String(row.created_at || ''),
  };

  if (includePrivate) {
    base.clientId = String(row.client_id || '');
    base.cardLast4 = String(row.card_last4 || '');
    base.walletPhone = String(row.wallet_phone || '');
  }
  return base;
}

async function createOrder(rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const name = String(body.name || '').trim().slice(0, 80);
  const phone = String(body.phone || '').trim().slice(0, 30);
  const address = String(body.address || '').trim().slice(0, 200);
  const paymentMethod = String(body.paymentMethod || '').trim();
  const clientId = String(body.clientId || '').trim().slice(0, 80);
  const telegramUsername = String(body.telegramUsername || '').replace(/^@/, '').trim().slice(0, 64);

  if (!name || !phone || !address) {
    throw new OrderValidationError('Заполните имя, телефон и адрес доставки');
  }
  if (phone.replace(/\D/g, '').length < 7) {
    throw new OrderValidationError('Укажите корректный номер телефона');
  }
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    throw new OrderValidationError('Некорректный способ оплаты');
  }

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
  const items = rawItems
    .filter((it) => it && typeof it === 'object')
    .map((it) => ({
      productId: String(it.productId || '').slice(0, 80),
      title: String(it.title || '').slice(0, 160),
      brand: String(it.brand || '').slice(0, 80),
      size: String(it.size || '').slice(0, 24),
      color: String(it.color || '').slice(0, 60),
      image: String(it.image || '').slice(0, 500),
      qty: Math.max(1, Math.min(999, Math.trunc(Number(it.qty) || 1))),
      price: toSafeAmount(it.price),
    }));
  if (!items.length) {
    throw new OrderValidationError('Корзина пуста');
  }

  const walletPhone = String(body.walletPhone || '').trim().slice(0, 30);
  const cardLast4 = String(body.cardLast4 || '').replace(/\D/g, '').slice(-4);
  if ((paymentMethod === 'payme' || paymentMethod === 'click') && walletPhone.replace(/\D/g, '').length < 7) {
    throw new OrderValidationError('Укажите корректный номер телефона для оплаты');
  }
  if (paymentMethod === 'card' && cardLast4 && cardLast4.length !== 4) {
    throw new OrderValidationError('Некорректные данные банковской карты');
  }

  const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
  const rawPromo = String(body.promoCode || '').trim().toUpperCase().slice(0, 32);
  const promoRate = Object.prototype.hasOwnProperty.call(PROMO_DISCOUNTS, rawPromo) ? PROMO_DISCOUNTS[rawPromo] : 0;
  const promoCode = promoRate > 0 ? rawPromo : '';
  const discount = promoRate > 0 ? Math.round(subtotal * promoRate) : 0;
  const total = Math.max(0, subtotal - discount);

  const paymentStatus = paymentMethod === 'cash' ? 'Оплата при получении' : 'Оплачено успешно';
  const orderStatus = 'new';
  const createdAt = new Date().toISOString();

  await ensureSchema();
  const db = getDb();
  let orderId = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    orderId = '#DD-' + crypto.randomInt(10000, 100000);
    try {
      await db.execute({
        sql: `INSERT INTO orders (
          id, customer_name, customer_phone, delivery_address, items,
          subtotal, discount, total, promo_code, payment_method,
          payment_status, order_status, client_id, telegram_username,
          card_last4, wallet_phone, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          orderId, name, phone, address, JSON.stringify(items),
          subtotal, discount, total, promoCode, paymentMethod,
          paymentStatus, orderStatus, clientId, telegramUsername,
          cardLast4, walletPhone, createdAt,
        ],
      });

      await notifyNewOrder({
        orderId,
        name,
        phone,
        address,
        items,
        subtotal,
        discount,
        total,
        promoCode,
        paymentMethod,
        paymentStatus,
        telegramUsername,
      }).catch(() => {});

      return {
        ok: true,
        orderId,
        orderStatus,
        paymentStatus,
        createdAt,
        subtotal,
        discount,
        total,
      };
    } catch (err) {
      const msg = String(err && err.message || '');
      if (/unique|primary key/i.test(msg) && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('Не удалось сгенерировать уникальный номер заказа');
}

async function listCustomerOrders(clientId) {
  const cleanId = String(clientId || '').trim();
  if (!cleanId || cleanId.length < 4 || cleanId.length > 80) {
    return [];
  }
  await ensureSchema();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT * FROM orders WHERE client_id = ? ORDER BY created_at DESC LIMIT 30`,
    args: [cleanId],
  });
  return (res.rows || []).map((r) => parseOrderRow(r, false));
}

async function listAllOrders() {
  await ensureSchema();
  const db = getDb();
  const res = await db.execute(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 200`);
  return (res.rows || []).map((r) => parseOrderRow(r, true));
}

async function updateOrderStatus(orderId, nextStatus) {
  const id = String(orderId || '').trim();
  const status = String(nextStatus || '').trim();
  if (!id) throw new OrderValidationError('Не указан номер заказа');
  if (!ALLOWED_ORDER_STATUSES.has(status)) throw new OrderValidationError('Некорректный статус заказа');

  await ensureSchema();
  const db = getDb();
  await db.execute({
    sql: `UPDATE orders SET order_status = ? WHERE id = ?`,
    args: [status, id],
  });
  const check = await db.execute({
    sql: `SELECT * FROM orders WHERE id = ? LIMIT 1`,
    args: [id],
  });
  if (!check.rows || !check.rows.length) {
    throw new OrderValidationError('Заказ не найден', 404);
  }
  return parseOrderRow(check.rows[0], true);
}

async function deleteOrder(orderId) {
  const id = String(orderId || '').trim();
  if (!id) throw new OrderValidationError('Не указан номер заказа');
  await ensureSchema();
  const db = getDb();
  const check = await db.execute({
    sql: `SELECT id FROM orders WHERE id = ? LIMIT 1`,
    args: [id],
  });
  if (!check.rows || !check.rows.length) {
    throw new OrderValidationError('Заказ не найден', 404);
  }
  await db.execute({
    sql: `DELETE FROM orders WHERE id = ?`,
    args: [id],
  });
  return { ok: true, deletedId: id };
}

module.exports = {
  createOrder,
  listCustomerOrders,
  listAllOrders,
  updateOrderStatus,
  deleteOrder,
  OrderValidationError,
};
