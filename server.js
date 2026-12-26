require('dotenv').config();

const path = require('path');
const express = require('express');
const { getDb, ensureSchema } = require('./lib/db');
const {
  createOrder,
  listCustomerOrders,
  listAllOrders,
  updateOrderStatus,
  deleteOrder,
  OrderValidationError,
} = require('./lib/orders');
const { verifyAdminAuthHeader } = require('./lib/admin-auth');
const { notifyFindRequest, notifyChatMessage } = require('./lib/telegram');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '1mb' }));

// Обработка некорректного JSON в теле запроса
app.use((err, _req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный формат JSON' });
  }
  next(err);
});

// Блокируем прямой доступ к серверным и секретным файлам при раздаче статики
const BLOCKED_PREFIXES = ['/lib/', '/netlify/', '/.netlify/', '/node_modules/', '/src/', '/.git/'];
const BLOCKED_FILES = new Set([
  '/.env',
  '/.env.example',
  '/.gitignore',
  '/.netlifyignore',
  '/local.db',
  '/netlify.toml',
  '/vercel.json',
  '/render.yaml',
  '/package.json',
  '/package-lock.json',
  '/readme.md',
  '/server.js',
  '/turso-schema.sql',
  '/supabase-schema.sql',
  '/tailwind.config.js',
]);

app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (
    BLOCKED_FILES.has(reqPath) ||
    reqPath.startsWith('/.env') ||
    BLOCKED_PREFIXES.some((p) => reqPath.startsWith(p) || reqPath === p.slice(0, -1)) ||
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

// Оформление, список и обновление статусов заказов в Turso / SQLite
app.get('/api/orders', async (req, res) => {
  try {
    const clientId = String(req.query.clientId || '').trim();
    if (clientId) {
      const orders = await listCustomerOrders(clientId);
      return res.json({ ok: true, orders });
    }
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const orders = await listAllOrders();
    res.json({ ok: true, orders });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка загрузки заказов: ' + err.message });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const result = await createOrder(req.body);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Ошибка сохранения заказа: ' + err.message });
  }
});

app.patch('/api/orders', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const order = await updateOrderStatus(req.body?.orderId, req.body?.orderStatus);
    res.json({ ok: true, order });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Ошибка обновления статуса: ' + err.message });
  }
});

app.delete('/api/orders', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const orderId = String(req.query.orderId || req.body?.orderId || '').trim();
    const result = await deleteOrder(orderId);
    res.json(result);
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Ошибка удаления заказа: ' + err.message });
  }
});

// Уведомления в Telegram о сообщениях в чат и запросах поиска по фото
app.post('/api/notify', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const type = String(body.type || '').trim();
    if (type === 'find') {
      const out = await notifyFindRequest(body);
      return res.json({ ok: true, ...out });
    }
    if (type === 'chat') {
      const out = await notifyChatMessage(body);
      return res.json({ ok: true, ...out });
    }
    res.status(400).json({ error: 'Unknown notification type' });
  } catch (err) {
    res.status(500).json({ error: err.message });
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
