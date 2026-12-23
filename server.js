require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { getDb, ensureSchema } = require('./lib/db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_PAYMENT_METHODS = new Set(['card', 'payme', 'click', 'cash']);

app.use(express.json({ limit: '1mb' }));

// Блокируем прямой доступ к серверным и секретным файлам при раздаче статики
const BLOCKED_PREFIXES = ['/lib/', '/node_modules/', '/src/', '/.git/'];
const BLOCKED_FILES = new Set([
  '/.env',
  '/.env.example',
  '/.gitignore',
  '/.netlifyignore',
  '/local.db',
  '/package.json',
  '/package-lock.json',
  '/server.js',
  '/turso-schema.sql',
  '/supabase-schema.sql',
  '/tailwind.config.js',
]);

const toSafeAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (
    BLOCKED_FILES.has(reqPath) ||
    BLOCKED_PREFIXES.some((p) => reqPath.startsWith(p)) ||
    reqPath.endsWith('.db') ||
    reqPath.endsWith('.sql')
  ) {
    return res.status(404).end();
  }
  next();
});

// Проверка подключения к Turso / SQLite
app.get('/api/health', async (_req, res) => {
  try {
    await ensureSchema();
    await getDb().execute('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Оформление заказа и фиксация оплаты в Turso
app.post('/api/orders', async (req, res) => {
  try {
    await ensureSchema();
    const body = req.body || {};
    const name = String(body.name || '').trim().slice(0, 80);
    const phone = String(body.phone || '').trim().slice(0, 30);
    const address = String(body.address || '').trim().slice(0, 200);
    const paymentMethod = String(body.paymentMethod || '').trim();

    if (!name || !phone || !address) {
      return res.status(400).json({ error: 'Заполните имя, телефон и адрес доставки' });
    }
    if (!ALLOWED_PAYMENT_METHODS.has(paymentMethod)) {
      return res.status(400).json({ error: 'Некорректный способ оплаты' });
    }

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
      return res.status(400).json({ error: 'Корзина пуста' });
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

    res.status(201).json({
      ok: true,
      orderId,
      paymentStatus,
      createdAt,
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сохранения заказа: ' + err.message });
  }
});

// Раздача статики (index.html, admin.html, script.js, supabase-config.js, style.css, tailwind.css)
app.use(express.static(path.join(__dirname), { index: 'index.html' }));

ensureSchema()
  .then(() => {
    app.listen(PORT, () => {
      const target = process.env.TURSO_DATABASE_URL ? 'Turso' : 'local.db (локальный SQLite)';
      console.log(`Dayz Drop запущен: http://localhost:${PORT} [Заказы/Оплата: ${target}, Товары: Supabase]`);
    });
  })
  .catch((err) => {
    console.error('Не удалось инициализировать схему БД:', err);
    process.exit(1);
  });
