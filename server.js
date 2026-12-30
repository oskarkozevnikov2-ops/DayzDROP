require('dotenv').config();

const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { spawn } = require('child_process');
const express = require('express');
const { getDb, ensureSchema } = require('./lib/db');
const {
  createOrder,
  attachOrderReceipt,
  listCustomerOrders,
  listAllOrders,
  updateOrder,
  deleteOrder,
  OrderValidationError,
} = require('./lib/orders');
const {
  getPaymentSettings,
  savePaymentSettings,
  registerSubscriber,
  listSubscribersStats,
  syncFavorite,
  sendBroadcast,
  notifyPriceDrop,
  listBroadcastLogs,
} = require('./lib/features');
const {
  getClubProfile,
  validatePromoCode,
  adjustClubBonus,
  createPromoCode,
  deletePromoCode,
  getAdminClubOverview,
  saveReferralSettings,
  applyReferralCode,
} = require('./lib/club');
const {
  saveCartReminderSettings,
  syncAbandonedCart,
  sendCartReminderManual,
  processDueAbandonedCarts,
  listAbandonedCartsAdmin,
  getSalesAnalytics,
} = require('./lib/growth');
const { verifyAdminAuthHeader } = require('./lib/admin-auth');
const { notifyFindRequest, notifyChatMessage } = require('./lib/telegram');

const app = express();
app.disable('x-powered-by');
const PORT = Number(process.env.PORT) || 3000;

// Сжатие текстовых ответов (Brotli / Gzip) для ускорения загрузки HTML/CSS/JS/JSON
const COMPRESSIBLE_RE = /^(?:text\/|application\/(?:javascript|json|xml)|image\/svg\+xml)/i;
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '');
  const enc = /\bbr\b/i.test(accept) ? 'br' : (/\bgzip\b/i.test(accept) ? 'gzip' : '');
  if (!enc || req.method === 'HEAD') return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const chunks = [];
  let decided = false;
  let passthrough = false;

  const shouldCompress = () => {
    if (res.getHeader('Content-Encoding')) return false;
    const ct = String(res.getHeader('Content-Type') || '');
    return COMPRESSIBLE_RE.test(ct);
  };

  res.write = (chunk, encoding, cb) => {
    if (!decided) {
      decided = true;
      if (!shouldCompress()) passthrough = true;
    }
    if (passthrough) return origWrite(chunk, encoding, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    if (typeof cb === 'function') cb();
    return true;
  };

  res.end = (chunk, encoding, cb) => {
    if (typeof encoding === 'function') { cb = encoding; encoding = undefined; }
    if (!decided) {
      decided = true;
      if (!shouldCompress()) passthrough = true;
    }
    if (passthrough) return origEnd(chunk, encoding, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    const raw = Buffer.concat(chunks);
    if (raw.length < 1024) {
      res.setHeader('Content-Length', raw.length);
      return origEnd(raw, cb);
    }
    const compress = enc === 'br'
      ? (buf, done) => zlib.brotliCompress(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }, done)
      : (buf, done) => zlib.gzip(buf, { level: 6 }, done);

    compress(raw, (err, compressed) => {
      if (err || !compressed || compressed.length >= raw.length) {
        res.setHeader('Content-Length', raw.length);
        return origEnd(raw, cb);
      }
      res.setHeader('Content-Encoding', enc);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', compressed.length);
      origEnd(compressed, cb);
    });
  };
  next();
});

app.use(express.json({ limit: '1mb' }));

// Обработка некорректного JSON в теле запроса
app.use((err, _req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный формат JSON' });
  }
  next(err);
});

// Блокируем прямой доступ к серверным и секретным файлам при раздаче статики
const BLOCKED_PREFIXES = ['/lib/', '/node_modules/', '/src/', '/.git/'];
const BLOCKED_FILES = new Set([
  '/.env',
  '/.env.example',
  '/.gitignore',
  '/local.db',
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
    const telegramId = String(req.query.telegramId || '').trim();
    if (clientId || telegramId) {
      const orders = await listCustomerOrders(clientId, telegramId);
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
    const order = await updateOrder(req.body?.orderId, {
      orderStatus: req.body?.orderStatus,
      paymentStatus: req.body?.paymentStatus,
      paymentNote: req.body?.paymentNote,
    });
    res.json({ ok: true, order });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Ошибка обновления статуса: ' + err.message });
  }
});

// Прикрепление чека оплаты к существующему заказу покупателем
app.post('/api/orders/receipt', async (req, res) => {
  try {
    const { orderId, clientId, receiptUrl } = req.body || {};
    const order = await attachOrderReceipt(orderId, clientId, receiptUrl);
    res.json({ ok: true, order });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Ошибка сохранения чека: ' + err.message });
  }
});

// Реквизиты для перевода (публичное чтение + сохранение админом)
app.get('/api/payment-settings', async (_req, res) => {
  try {
    const settings = await getPaymentSettings();
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка загрузки реквизитов: ' + err.message });
  }
});

app.put('/api/payment-settings', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const settings = await savePaymentSettings(req.body);
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сохранения реквизитов: ' + err.message });
  }
});

// Регистрация подписчика Telegram для рассылок и уведомлений о скидках
app.post('/api/subscribers', async (req, res) => {
  try {
    const out = await registerSubscriber(req.body);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/subscribers', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const stats = await listSubscribersStats();
    res.json({ ok: true, ...stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Синхронизация избранного для автоматических уведомлений о снижении цены
app.post('/api/favorites', async (req, res) => {
  try {
    const out = await syncFavorite(req.body);
    if (!out.ok) return res.status(400).json(out);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Массовые рассылки и история отправок (только для администратора)
app.get('/api/broadcasts', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const [logs, stats] = await Promise.all([listBroadcastLogs(), listSubscribersStats()]);
    res.json({ ok: true, logs, totalSubscribers: stats.total, activeSubscribers: stats.active });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/broadcasts', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const result = await sendBroadcast(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Ошибка отправки рассылки' });
  }
});

// Персональные уведомления пользователям о снижении цены товара из избранного
app.post('/api/price-drop', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) {
      return res.status(401).json({ error: 'Требуется авторизация администратора' });
    }
    const result = await notifyPriceDrop(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Ошибка отправки уведомлений о скидке' });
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

// DAYZDROP CLUB: личный кабинет (бонусы, промокоды, история) и управление из админки
app.get('/api/club/profile', async (req, res) => {
  try {
    const clientId = String(req.query.clientId || '').trim();
    const telegramId = String(req.query.telegramId || '').trim();
    const username = String(req.query.telegramUsername || '').trim();
    const customerName = String(req.query.customerName || '').trim();
    const profile = await getClubProfile(clientId, telegramId, { username, customerName });
    res.json({ ok: true, ...profile });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка загрузки DAYZDROP CLUB: ' + err.message });
  }
});

app.post('/api/club/validate-promo', async (req, res) => {
  try {
    const { code, clientId, telegramId, subtotal } = req.body || {};
    const result = await validatePromoCode(code, { clientId, telegramId, subtotal });
    res.json(result);
  } catch (err) {
    res.status(500).json({ valid: false, error: err.message });
  }
});

app.get('/api/admin/club', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const data = await getAdminClubOverview();
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/club/bonus', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const out = await adjustClubBonus(req.body || {});
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/club/promos', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const out = await createPromoCode(req.body || {});
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/club/promos', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const code = String(req.query.code || req.body?.code || '').trim();
    const out = await deletePromoCode(code);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Реферальная программа DAYZDROP CLUB
app.post('/api/club/referral', async (req, res) => {
  try {
    const out = await applyReferralCode(req.body || {});
    if (!out.ok) return res.status(400).json(out);
    res.json(out);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.put('/api/admin/club/referral-settings', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const settings = await saveReferralSettings(req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Брошенные корзины: синхронизация с витрины и управление напоминаниями в Telegram
app.post('/api/cart/sync', async (req, res) => {
  try {
    const out = await syncAbandonedCart(req.body || {});
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/abandoned-carts', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const data = await listAbandonedCartsAdmin();
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/abandoned-carts/settings', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const settings = await saveCartReminderSettings(req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/abandoned-carts/remind', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const out = await sendCartReminderManual(req.body?.clientId);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Аналитика продаж для админ-панели
app.get('/api/admin/analytics', async (req, res) => {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    const days = req.query.days === 'all' ? 'all' : (Number(req.query.days) || 30);
    const data = await getSalesAnalytics({ days });
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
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

// Короткий маршрут /admin -> admin.html
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// Раздача статики с кэшированием ассетов и быстрой проверкой ETag
app.use(express.static(path.join(__dirname), {
  index: 'index.html',
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    if (/[\\/]assets[\\/]/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    } else {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

let botChild = null;
let isShuttingDown = false;

function startEmbeddedTelegramBot() {
  const shouldRun = process.env.RUN_BOT === 'true';
  const hasToken = Boolean((process.env.ORDER_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || '').trim());
  const botEntry = path.join(__dirname, 'bot', 'src', 'index.js');
  if (!shouldRun || !hasToken || !fs.existsSync(botEntry)) return;

  const launch = () => {
    if (isShuttingDown) return;
    console.log('Запуск встроенного Telegram-бота...');
    const child = spawn(process.execPath, [botEntry], {
      cwd: path.join(__dirname, 'bot'),
      env: { ...process.env, PORT: '' },
      stdio: 'inherit',
    });
    botChild = child;
    child.on('exit', (code, signal) => {
      if (botChild === child) botChild = null;
      if (isShuttingDown) return;
      console.warn(`Telegram-бот остановился (code=${code}, signal=${signal}). Перезапуск через 5с...`);
      setTimeout(launch, 5000);
    });
  };
  launch();
}

const stopEmbeddedBot = () => {
  isShuttingDown = true;
  if (botChild) {
    try { botChild.kill('SIGTERM'); } catch { /* ignore */ }
  }
  process.exit(0);
};
process.once('SIGINT', stopEmbeddedBot);
process.once('SIGTERM', stopEmbeddedBot);

ensureSchema()
  .then(() => {
    app.listen(PORT, () => {
      const target = process.env.TURSO_DATABASE_URL ? 'Turso' : 'local.db (локальный SQLite)';
      console.log(`Dayz Drop запущен: http://localhost:${PORT} [Заказы/Оплата: ${target}, Товары: Supabase]`);
      startEmbeddedTelegramBot();
      // Автоматическая проверка брошенных корзин каждые 15 минут
      setInterval(() => {
        processDueAbandonedCarts().catch(() => {});
      }, 15 * 60 * 1000);
    });
  })
  .catch((err) => {
    console.error('Не удалось инициализировать схему БД:', err);
    process.exit(1);
  });
