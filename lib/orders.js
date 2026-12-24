const crypto = require('crypto');
const { getDb, ensureSchema } = require('./db');

const ALLOWED_PAYMENT_METHODS = new Set(['card', 'payme', 'click', 'cash']);
const PROMO_DISCOUNTS = { DAYZ10: 0.1, OSKAR10: 0.1 };

const toSafeAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

class OrderValidationError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 400;
  }
}

async function createOrder(rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const name = String(body.name || '').trim().slice(0, 80);
  const phone = String(body.phone || '').trim().slice(0, 30);
  const address = String(body.address || '').trim().slice(0, 200);
  const paymentMethod = String(body.paymentMethod || '').trim();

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
          payment_status, card_last4, wallet_phone, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          orderId, name, phone, address, JSON.stringify(items),
          subtotal, discount, total, promoCode, paymentMethod,
          paymentStatus, cardLast4, walletPhone, createdAt,
        ],
      });
      return { ok: true, orderId, paymentStatus, createdAt, subtotal, discount, total };
    } catch (err) {
      const msg = String(err && err.message || '');
      if (/unique|primary key/i.test(msg) && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error('Не удалось сгенерировать уникальный номер заказа');
}

module.exports = {
  createOrder,
  OrderValidationError,
};
