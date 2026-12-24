require('dotenv').config();

const path = require('path');
const express = require('express');
const { getDb, ensureSchema } = require('./lib/db');
const { createOrder, OrderValidationError } = require('./lib/orders');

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

// Оформление заказа и фиксация оплаты в Turso
app.post('/api/orders', async (req, res) => {
  try {
    const result = await createOrder(req.body);
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(400).json({ error: err.message });
    }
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
