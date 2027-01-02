const { getDb, ensureSchema } = require('./db');
const { getSupabasePublicConfig } = require('./admin-auth');
const {
  notifyNewOrder,
  notifyReceiptUploaded,
  notifyCustomerOrderUpdate,
} = require('./telegram');
const {
  validatePromoCode,
  recordPromoUsage,
  getOrCreateWallet,
  adjustClubBonus,
  rewardReferrerForOrder,
} = require('./club');
const { clearAbandonedCart } = require('./growth');

const ALLOWED_PAYMENT_METHODS = new Set(['uzcard_humo', 'visa', 'card', 'payme', 'click', 'cash']);
const ALLOWED_DELIVERY_METHODS = new Set(['standard', 'express']);
const ALLOWED_ORDER_STATUSES = new Set(['new', 'processing', 'shipped', 'delivered', 'cancelled']);
const ALLOWED_PAYMENT_STATUSES = new Set([
  'pending_payment',
  'pending_verification',
  'paid',
  'rejected',
  'cash_on_delivery',
]);
const PAYMENT_STATUS_LABELS = {
  pending_payment: 'Ожидает оплаты',
  pending_verification: 'Ожидает подтверждения',
  paid: 'Оплачено',
  rejected: 'Отклонено',
  cash_on_delivery: 'Оплата при получении',
};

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

async function fetchServerVerifiedCatalogPrices(productIds, findCodes, clientId) {
  const cfg = getSupabasePublicConfig();
  if (!cfg || !cfg.url || !cfg.anonKey) {
    throw new Error('Сервер каталога временно недоступен');
  }
  const baseHeaders = { apikey: cfg.anonKey };
  if (cfg.anonKey.startsWith('eyJ')) baseHeaders.Authorization = `Bearer ${cfg.anonKey}`;

  const productsById = new Map();
  if (productIds.length) {
    const cleanIds = Array.from(new Set(productIds.map((id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '')).filter(Boolean)));
    if (cleanIds.length) {
      const res = await fetch(
        `${cfg.url}/rest/v1/products?select=id,brand,title,price,in_stock,availability_status,color_statuses&id=in.(${cleanIds.join(',')})`,
        { headers: baseHeaders }
      );
      if (!res.ok) throw new Error('Не удалось проверить актуальные цены товаров');
      const rows = await res.json();
      if (Array.isArray(rows)) {
        rows.forEach((r) => productsById.set(String(r.id), r));
      }
    }
  }

  const offersByCode = new Map();
  if (findCodes.length && clientId) {
    for (const rawCode of Array.from(new Set(findCodes))) {
      const code = String(rawCode || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!code) continue;
      const res = await fetch(
        `${cfg.url}/rest/v1/find_requests?select=request_code,offer&request_code=eq.${encodeURIComponent(code)}&limit=1`,
        { headers: { ...baseHeaders, 'x-client-id': clientId } }
      );
      if (!res.ok) continue;
      const rows = await res.json();
      const offer = rows?.[0]?.offer;
      if (offer && typeof offer === 'object' && Number(offer.price) > 0) {
        offersByCode.set(code, offer);
      }
    }
  }

  return { productsById, offersByCode };
}

function normalizePaymentStatus(raw) {
  const s = String(raw || '').trim();
  if (ALLOWED_PAYMENT_STATUSES.has(s)) return s;
  if (/ожидает подтвержд/i.test(s)) return 'pending_verification';
  if (/оплачено/i.test(s)) return 'paid';
  if (/отклон/i.test(s)) return 'rejected';
  if (/при получении/i.test(s)) return 'cash_on_delivery';
  return 'pending_payment';
}

function parseOrderRow(row, includePrivate = false) {
  let items = [];
  try {
    const parsed = typeof row.items === 'string' ? JSON.parse(row.items) : row.items;
    if (Array.isArray(parsed)) items = parsed;
  } catch { /* ignore */ }

  const payCode = normalizePaymentStatus(row.payment_status);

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
    bonusUsed: Number(row.bonus_used) || 0,
    deliveryMethod: ALLOWED_DELIVERY_METHODS.has(row.delivery_method) ? row.delivery_method : 'standard',
    paymentMethod: String(row.payment_method || ''),
    paymentStatus: payCode,
    paymentStatusLabel: PAYMENT_STATUS_LABELS[payCode] || String(row.payment_status || ''),
    orderStatus: ALLOWED_ORDER_STATUSES.has(row.order_status) ? row.order_status : 'new',
    telegramUsername: String(row.telegram_username || ''),
    receiptUrl: String(row.receipt_url || ''),
    paymentNote: String(row.payment_note || ''),
    createdAt: String(row.created_at || ''),
  };

  if (includePrivate) {
    base.clientId = String(row.client_id || '');
    base.telegramId = String(row.telegram_id || '');
    base.cardLast4 = String(row.card_last4 || '');
    base.walletPhone = String(row.wallet_phone || '');
  }
  return base;
}

async function generateSequentialOrderId(db) {
  await db.execute({
    sql: `INSERT OR IGNORE INTO order_counters (name, value) VALUES ('orders', 0)`,
  });
  await db.execute({
    sql: `UPDATE order_counters SET value = value + 1 WHERE name = 'orders'`,
  });
  const res = await db.execute({
    sql: `SELECT value FROM order_counters WHERE name = 'orders' LIMIT 1`,
  });
  const seq = Number(res.rows?.[0]?.value) || 1;
  return `DD-${String(seq).padStart(5, '0')}`;
}

async function createOrder(rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const name = String(body.name || '').trim().slice(0, 80);
  const phone = String(body.phone || '').trim().slice(0, 30);
  const address = String(body.address || '').trim().slice(0, 200);
  const paymentMethod = String(body.paymentMethod || '').trim();
  const deliveryMethod = ALLOWED_DELIVERY_METHODS.has(String(body.deliveryMethod || '').trim())
    ? String(body.deliveryMethod).trim()
    : 'standard';
  const clientId = String(body.clientId || '').trim().slice(0, 80);
  const telegramId = String(body.telegramId || '').replace(/\D/g, '').trim().slice(0, 32);
  const telegramUsername = String(body.telegramUsername || '').replace(/^@/, '').trim().slice(0, 64);
  const receiptUrl = String(body.receiptUrl || '').trim().slice(0, 1000);

  if (!name || !phone || !address) {
    throw new OrderValidationError('Заполните имя, телефон и адрес доставки');
  }
  if (phone.replace(/\D/g, '').length < 7) {
    throw new OrderValidationError('Укажите корректный номер телефона');
  }
  if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
    throw new OrderValidationError('Некорректный способ оплаты');
  }
  if (receiptUrl && !/^https?:\/\//i.test(receiptUrl)) {
    throw new OrderValidationError('Некорректная ссылка на чек оплаты');
  }

  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 50) {
    throw new OrderValidationError('Корзина пуста или превышает лимит позиций');
  }
  if (body.bonusUsed !== undefined && Number(body.bonusUsed) < 0) {
    throw new OrderValidationError('Некорректная сумма бонусов');
  }

  const parsedDraft = [];
  const normalIds = [];
  const findCodes = [];

  for (const rawIt of body.items) {
    if (!rawIt || typeof rawIt !== 'object') {
      throw new OrderValidationError('Некорректный формат позиции заказа');
    }
    const qtyNum = Number(rawIt.qty);
    if (!Number.isInteger(qtyNum) || qtyNum <= 0 || qtyNum > 50) {
      throw new OrderValidationError('Количество каждого товара должно быть целым числом от 1 до 50');
    }
    const pid = String(rawIt.productId || '').trim().slice(0, 80);
    if (!pid) throw new OrderValidationError('Не указан идентификатор товара');

    if (pid.startsWith('find-')) {
      findCodes.push(pid.slice('find-'.length));
    } else {
      normalIds.push(pid);
    }

    parsedDraft.push({
      productId: pid,
      size: String(rawIt.size || '').trim().slice(0, 24),
      color: String(rawIt.color || '').trim().slice(0, 60),
      image: String(rawIt.image || '').trim().slice(0, 500),
      qty: qtyNum,
    });
  }

  // Строгий серверный расчёт цены по базе Supabase (никогда не доверяем цене из HTML/запроса клиента)
  const { productsById, offersByCode } = await fetchServerVerifiedCatalogPrices(normalIds, findCodes, clientId);
  const items = parsedDraft.map((it) => {
    if (it.productId.startsWith('find-')) {
      const code = it.productId.slice('find-'.length);
      const offer = offersByCode.get(code);
      if (!offer) {
        throw new OrderValidationError(`Предложение #${code} не найдено или недоступно`);
      }
      const offerPrice = toSafeAmount(offer.price);
      if (offerPrice <= 0) throw new OrderValidationError('Некорректная цена предложения');
      const brand = String(offer.brand || 'DAYZDROP FIND').trim().slice(0, 80);
      const rawTitle = String(offer.title || 'Найденный товар').trim().slice(0, 160);
      const title = brand && !rawTitle.toLowerCase().includes(brand.toLowerCase()) ? `${brand} • ${rawTitle}` : rawTitle;
      return {
        productId: it.productId,
        title,
        brand,
        size: it.size,
        color: it.color || String(offer.color || '').slice(0, 60),
        image: String(offer.image_url || it.image || '').slice(0, 500),
        qty: it.qty,
        price: offerPrice,
      };
    }

    const dbProd = productsById.get(it.productId);
    if (!dbProd) {
      throw new OrderValidationError('Один из товаров в корзине больше не существует в каталоге');
    }
    const baseAvail = String(dbProd.availability_status || (dbProd.in_stock === false ? 'out_of_stock' : 'in_stock'));
    let colorSt = baseAvail;
    if (it.color && dbProd.color_statuses && typeof dbProd.color_statuses === 'object') {
      if (dbProd.color_statuses[it.color]) colorSt = String(dbProd.color_statuses[it.color]);
    }
    if (dbProd.in_stock === false || colorSt === 'out_of_stock') {
      throw new OrderValidationError(`Товар «${dbProd.title || it.productId}» сейчас нет в наличии`);
    }
    const verifiedPrice = toSafeAmount(dbProd.price);
    if (verifiedPrice <= 0) {
      throw new OrderValidationError(`Некорректная цена товара «${dbProd.title || it.productId}»`);
    }
    const brand = String(dbProd.brand || '').trim().slice(0, 80);
    const rawTitle = String(dbProd.title || 'Товар').trim().slice(0, 160);
    const title = brand && !rawTitle.toLowerCase().includes(brand.toLowerCase()) ? `${brand} • ${rawTitle}` : rawTitle;
    return {
      productId: it.productId,
      title,
      brand,
      size: it.size,
      color: it.color,
      image: it.image,
      qty: it.qty,
      price: verifiedPrice,
    };
  });

  const walletPhone = String(body.walletPhone || '').trim().slice(0, 30);
  const cardLast4 = String(body.cardLast4 || '').replace(/\D/g, '').slice(-4);

  const subtotal = items.reduce((sum, it) => sum + it.price * it.qty, 0);
  const rawPromo = String(body.promoCode || '').trim().toUpperCase().slice(0, 32);
  let promoCode = '';
  let discount = 0;
  if (rawPromo) {
    const promoCheck = await validatePromoCode(rawPromo, { clientId, telegramId, subtotal });
    if (!promoCheck.valid) {
      throw new OrderValidationError(promoCheck.error || 'Промокод недействителен');
    }
    promoCode = promoCheck.code;
    discount = promoCheck.discountAmount;
  }

  let bonusUsed = 0;
  const requestedBonus = Math.max(0, Math.round(Number(body.bonusUsed) || 0));
  if (requestedBonus > 0 && (clientId || telegramId)) {
    const wallet = await getOrCreateWallet(clientId, { telegramId, username: telegramUsername, customerName: name });
    const afterPromo = Math.max(0, subtotal - discount);
    bonusUsed = Math.min(requestedBonus, Math.floor(wallet.balance), afterPromo);
  }
  const total = Math.max(0, subtotal - discount - bonusUsed);

  let paymentStatus = 'pending_payment';
  if (paymentMethod === 'cash') paymentStatus = 'cash_on_delivery';
  else if (receiptUrl) paymentStatus = 'pending_verification';

  const orderStatus = 'new';
  const createdAt = new Date().toISOString();

  await ensureSchema();
  const db = getDb();

  let orderId = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    orderId = await generateSequentialOrderId(db);
    try {
      await db.execute({
        sql: `INSERT INTO orders (
          id, customer_name, customer_phone, delivery_address, items,
          subtotal, discount, total, promo_code, bonus_used, delivery_method, payment_method,
          payment_status, order_status, client_id, telegram_id, telegram_username,
          receipt_url, payment_note, card_last4, wallet_phone, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`,
        args: [
          orderId, name, phone, address, JSON.stringify(items),
          subtotal, discount, total, promoCode, bonusUsed, deliveryMethod, paymentMethod,
          paymentStatus, orderStatus, clientId, telegramId, telegramUsername,
          receiptUrl, cardLast4, walletPhone, createdAt,
        ],
      });

      if (promoCode) {
        await recordPromoUsage(promoCode, clientId || (telegramId ? `tg_${telegramId}` : ''), orderId, discount, telegramId).catch(() => {});
      }
      if (bonusUsed > 0) {
        await adjustClubBonus({
          clientId,
          telegramId,
          username: telegramUsername,
          customerName: name,
          amount: -bonusUsed,
          reason: `Оплата заказа ${orderId}`,
          orderId,
          notifyUser: false,
        }).catch(() => {});
      }

      await clearAbandonedCart(clientId, telegramId).catch(() => {});

      const notifyRes = await notifyNewOrder({
        orderId,
        name,
        phone,
        address,
        items,
        subtotal,
        discount,
        bonusUsed,
        total,
        promoCode,
        deliveryMethod,
        paymentMethod,
        paymentStatus: PAYMENT_STATUS_LABELS[paymentStatus] || paymentStatus,
        paymentStatusCode: paymentStatus,
        orderStatus,
        telegramUsername,
        receiptUrl,
      }).catch(() => null);

      if (notifyRes?.firstMessage?.messageId) {
        await db.execute({
          sql: `UPDATE orders SET admin_chat_id = ?, admin_message_id = ? WHERE id = ?`,
          args: [notifyRes.firstMessage.chatId, notifyRes.firstMessage.messageId, orderId],
        }).catch(() => {});
      }

      return {
        ok: true,
        orderId,
        orderStatus,
        deliveryMethod,
        paymentStatus,
        paymentStatusLabel: PAYMENT_STATUS_LABELS[paymentStatus] || paymentStatus,
        receiptUrl,
        createdAt,
        subtotal,
        discount,
        bonusUsed,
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

async function attachOrderReceipt(orderId, clientId, receiptUrl, telegramId = '') {
  const id = String(orderId || '').trim();
  const cleanClientId = String(clientId || '').trim();
  const cleanTg = String(telegramId || '').replace(/\D/g, '').trim();
  const cleanUrl = String(receiptUrl || '').trim().slice(0, 1000);
  if (!id) throw new OrderValidationError('Не указан номер заказа');
  if (!cleanClientId && !cleanTg) {
    throw new OrderValidationError('Нет доступа к этому заказу', 403);
  }
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    throw new OrderValidationError('Загрузите корректное изображение чека');
  }

  await ensureSchema();
  const db = getDb();
  const check = await db.execute({
    sql: `SELECT * FROM orders WHERE id = ? LIMIT 1`,
    args: [id],
  });
  if (!check.rows || !check.rows.length) {
    throw new OrderValidationError('Заказ не найден', 404);
  }
  const row = check.rows[0];
  const rowClient = String(row.client_id || '').trim();
  const rowTg = String(row.telegram_id || '').replace(/\D/g, '').trim();
  const matchClient = Boolean(cleanClientId && rowClient && rowClient === cleanClientId);
  const matchTg = Boolean(cleanTg && rowTg && rowTg === cleanTg);
  if (!matchClient && !matchTg) {
    throw new OrderValidationError('Нет доступа к этому заказу', 403);
  }

  await db.execute({
    sql: `UPDATE orders SET receipt_url = ?, payment_status = 'pending_verification', payment_note = '' WHERE id = ?`,
    args: [cleanUrl, id],
  });

  const updated = parseOrderRow({
    ...row,
    receipt_url: cleanUrl,
    payment_status: 'pending_verification',
    payment_note: '',
  }, true);

  await notifyReceiptUploaded(updated).catch(() => {});
  return parseOrderRow({
    ...row,
    receipt_url: cleanUrl,
    payment_status: 'pending_verification',
    payment_note: '',
  }, false);
}

async function listCustomerOrders(clientId, telegramId = '') {
  const cleanId = String(clientId || '').trim();
  const cleanTg = String(telegramId || '').replace(/\D/g, '').trim();
  const validClient = cleanId.length >= 12 && cleanId.length <= 80 && !cleanId.startsWith('tg_') ? cleanId : (cleanTg && cleanId === `tg_${cleanTg}` ? cleanId : '');
  if (!validClient && !cleanTg) {
    return [];
  }
  await ensureSchema();
  const db = getDb();
  const res = await db.execute({
    sql: `SELECT * FROM orders WHERE (client_id = ? AND ? != '') OR (telegram_id = ? AND ? != '') ORDER BY created_at DESC LIMIT 50`,
    args: [validClient, validClient, cleanTg, cleanTg],
  });
  return (res.rows || []).map((r) => parseOrderRow(r, false));
}

async function listAllOrders() {
  await ensureSchema();
  const db = getDb();
  const res = await db.execute(`SELECT * FROM orders ORDER BY created_at DESC LIMIT 300`);
  return (res.rows || []).map((r) => parseOrderRow(r, true));
}

async function updateOrder(orderId, { orderStatus, paymentStatus, paymentNote } = {}) {
  const id = String(orderId || '').trim();
  if (!id) throw new OrderValidationError('Не указан номер заказа');

  await ensureSchema();
  const db = getDb();
  const prevRes = await db.execute({
    sql: `SELECT * FROM orders WHERE id = ? LIMIT 1`,
    args: [id],
  });
  if (!prevRes.rows || !prevRes.rows.length) {
    throw new OrderValidationError('Заказ не найден', 404);
  }
  const prevRow = prevRes.rows[0];
  const prevOrderStatus = String(prevRow.order_status || 'new');
  const prevPayStatus = normalizePaymentStatus(prevRow.payment_status);

  const updates = [];
  const args = [];
  let nextOrderStatus = prevOrderStatus;
  let nextPayStatus = prevPayStatus;
  let nextNote = String(prevRow.payment_note || '');

  if (orderStatus !== undefined) {
    const st = String(orderStatus || '').trim();
    if (!ALLOWED_ORDER_STATUSES.has(st)) throw new OrderValidationError('Некорректный статус заказа');
    updates.push('order_status = ?');
    args.push(st);
    nextOrderStatus = st;
  }

  if (paymentStatus !== undefined) {
    const pst = String(paymentStatus || '').trim();
    if (!ALLOWED_PAYMENT_STATUSES.has(pst)) throw new OrderValidationError('Некорректный статус оплаты');
    updates.push('payment_status = ?');
    args.push(pst);
    nextPayStatus = pst;
    if (pst === 'paid' && prevOrderStatus === 'new' && orderStatus === undefined) {
      updates.push('order_status = ?');
      args.push('processing');
      nextOrderStatus = 'processing';
    }
  }

  if (paymentNote !== undefined) {
    nextNote = String(paymentNote || '').trim().slice(0, 300);
    updates.push('payment_note = ?');
    args.push(nextNote);
  }

  if (!updates.length) {
    return parseOrderRow(prevRow, true);
  }

  args.push(id);
  await db.execute({
    sql: `UPDATE orders SET ${updates.join(', ')} WHERE id = ?`,
    args,
  });

  const updated = parseOrderRow({
    ...prevRow,
    order_status: nextOrderStatus,
    payment_status: nextPayStatus,
    payment_note: nextNote,
  }, true);

  if (nextPayStatus !== prevPayStatus && (nextPayStatus === 'paid' || nextPayStatus === 'rejected')) {
    await notifyCustomerOrderUpdate(updated, {
      kind: nextPayStatus === 'paid' ? 'payment_paid' : 'payment_rejected',
      note: nextNote,
    }).catch(() => {});
  } else if (nextOrderStatus !== prevOrderStatus) {
    await notifyCustomerOrderUpdate(updated, { kind: 'order_status' }).catch(() => {});
  }

  if (nextPayStatus === 'paid' || nextOrderStatus === 'delivered') {
    await rewardReferrerForOrder({
      clientId: updated.clientId,
      telegramId: updated.telegramId,
      orderId: id,
    }).catch(() => {});
  }

  return updated;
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
  PAYMENT_STATUS_LABELS,
  createOrder,
  attachOrderReceipt,
  listCustomerOrders,
  listAllOrders,
  updateOrder,
  updateOrderStatus: (id, status) => updateOrder(id, { orderStatus: status }),
  deleteOrder,
  OrderValidationError,
};
