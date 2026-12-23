const crypto = require('crypto');
const { getDb, ensureSchema } = require('../../lib/db');

const ALLOWED_PAYMENT_METHODS = new Set(['card', 'payme', 'click', 'cash']);

exports.handler = async (event) => {
  const headers = { 'Content-Type': 'application/json' };

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: 'Method Not Allowed' }),
    };
  }

  try {
    await ensureSchema();
    const body = JSON.parse(event.body || '{}');
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = String(body.phone || '').trim().slice(0, 30);
    const address = String(body.address || '').trim().slice(0, 200);
    const paymentMethod = String(body.paymentMethod || '').trim();

    if (!name || !phone || !address) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Заполните имя, телефон и адрес доставки' }),
      };
    }
    if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Некорректный способ оплаты' }),
      };
    }

    const toSafeAmount = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
    const items = rawItems
      .filter((it) => it && typeof it === 'object')
      .map((it) => ({
        productId: String(it.productId || '').slice(0, 80),
        title: String(it.title || '').slice(0, 160),
        brand: String(it.brand || '').slice(0, 80),
        size: String(it.size || '').slice(0, 24),
        qty: Math.max(1, Math.min(999, Math.trunc(Number(it.qty) || 1))),
        price: toSafeAmount(it.price),
      }));
    if (!items.length) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Корзина пуста' }),
      };
    }

    const subtotal = toSafeAmount(body.subtotal);
    const discount = toSafeAmount(body.discount);
    const total = toSafeAmount(body.total);
    const promoCode = String(body.promoCode || '').trim().slice(0, 32);
    const walletPhone = String(body.walletPhone || '').trim().slice(0, 30);
    const cardLast4 = String(body.cardLast4 || '').replace(/\D/g, '').slice(-4);
    const paymentStatus = paymentMethod === 'cash' ? 'Оплата при получении' : 'Оплачено успешно';
    const orderId = '#DD-' + crypto.randomInt(10000, 99999);
    const createdAt = new Date().toISOString();

    await getDb().execute({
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

    return {
      statusCode: 201,
      headers,
      body: JSON.stringify({ ok: true, orderId, paymentStatus, createdAt }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Ошибка сохранения заказа: ' + err.message }),
    };
  }
};
