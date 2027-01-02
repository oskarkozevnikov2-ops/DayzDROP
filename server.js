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
const { notifyFindRequest, notifyChatMessage, resolveVerifiedCustomerIdentity } = require('./lib/telegram');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;

// Базовые заголовки безопасности HTTP
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org");
  const p = req.path.toLowerCase();
  if (p === '/admin' || p === '/admin.html') {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Лёгкий in-memory rate-limiter для защиты API от брутфорса, спама и накруток
function createRateLimiter({ windowMs = 60_000, max = 30, message = 'Слишком много запросов, подождите минуту' } = {}) {
  const hits = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits.entries()) {
      if (v.resetAt <= now) hits.delete(k);
    }
  }, Math.max(30_000, windowMs));
  cleanup.unref?.();

  return (req, res, next) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    const rec = hits.get(ip);
    if (!rec || rec.resetAt <= now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      return next();
    }
    rec.count += 1;
    if (rec.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((rec.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

const strictWriteLimiter = createRateLimiter({ windowMs: 60_000, max: 15 });
const promoAndRefLimiter = createRateLimiter({ windowMs: 60_000, max: 20, message: 'Слишком много попыток проверки кода, подождите минуту' });
const notifySpamLimiter = createRateLimiter({ windowMs: 60_000, max: 10, message: 'Слишком частая отправка уведомлений, подождите минуту' });
const generalApiLimiter = createRateLimiter({ windowMs: 60_000, max: 90 });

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

// Блокируем прямой доступ к серверным, бот-файлам, конфигам и любым скрытым (.env / .git) путям
const BLOCKED_PREFIXES = ['/lib/', '/bot/', '/data/', '/scripts/', '/node_modules/', '/src/'];
const BLOCKED_EXTENSIONS = ['.db', '.sqlite', '.sqlite3', '.sql', '.md', '.yaml', '.yml', '.toml', '.lock', '.log', '.env'];
const BLOCKED_FILES = new Set([
  '/package.json',
  '/package-lock.json',
  '/server.js',
  '/tailwind.config.js',
  '/postcss.config.js',
]);

app.use((req, res, next) => {
  let reqPath = req.path;
  try { reqPath = decodeURIComponent(req.path); } catch { return res.status(400).end(); }
  const lower = reqPath.toLowerCase();
  const segments = lower.split('/').filter(Boolean);
  const hasDotSegment = segments.some((seg) => seg.startsWith('.') && seg !== '.well-known');

  if (
    hasDotSegment ||
    BLOCKED_FILES.has(lower) ||
    BLOCKED_PREFIXES.some((p) => lower.startsWith(p) || lower === p.slice(0, -1)) ||
    BLOCKED_EXTENSIONS.some((ext) => lower.endsWith(ext))
  ) {
    return res.status(404).end();
  }
  next();
});

app.use('/api/', generalApiLimiter);

async function requireAdmin(req, res, next) {
  try {
    const adminUser = await verifyAdminAuthHeader(req.headers.authorization);
    if (!adminUser) return res.status(401).json({ error: 'Требуется авторизация администратора' });
    req.adminUser = adminUser;
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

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
    const rawClientId = String(req.query.clientId || '').trim();
    const rawTelegramId = String(req.query.telegramId || '').trim();
    if (rawClientId || rawTelegramId) {
      const ident = resolveVerifiedCustomerIdentity(req, rawClientId);
      if (!ident.clientId && !ident.telegramId) {
        return res.status(403).json({ error: 'Недостаточно прав для просмотра чужих заказов' });
      }
      const orders = await listCustomerOrders(ident.clientId, ident.telegramId);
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

app.post('/api/orders', strictWriteLimiter, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ident = resolveVerifiedCustomerIdentity(req, body.clientId);
    const result = await createOrder({
      ...body,
      clientId: ident.clientId,
      telegramId: ident.telegramId,
      telegramUsername: ident.verifiedTelegram?.username || body.telegramUsername || '',
    });
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    res.status(500).json({ error: 'Ошибка сохранения заказа: ' + err.message });
  }
});

app.patch('/api/orders', requireAdmin, async (req, res) => {
  try {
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

// Прикрепление чека оплаты к существующему заказу покупателем (с защитой от IDOR)
app.post('/api/orders/receipt', strictWriteLimiter, async (req, res) => {
  try {
    const { orderId, clientId, receiptUrl } = req.body || {};
    const ident = resolveVerifiedCustomerIdentity(req, clientId);
    const order = await attachOrderReceipt(orderId, ident.clientId, receiptUrl, ident.telegramId);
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

app.put('/api/payment-settings', requireAdmin, async (req, res) => {
  try {
    const settings = await savePaymentSettings(req.body);
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сохранения реквизитов: ' + err.message });
  }
});

// Регистрация подписчика Telegram для рассылок и уведомлений о скидках (только по подписанному initData)
app.post('/api/subscribers', strictWriteLimiter, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ident = resolveVerifiedCustomerIdentity(req, body.clientId);
    if (!ident.telegramId) {
      return res.json({ ok: false, skipped: true });
    }
    const out = await registerSubscriber({
      ...body,
      clientId: ident.clientId,
      telegramId: ident.telegramId,
      username: ident.verifiedTelegram?.username || body.username || '',
      firstName: ident.verifiedTelegram?.firstName || body.firstName || '',
      lastName: ident.verifiedTelegram?.lastName || body.lastName || '',
    });
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/subscribers', requireAdmin, async (_req, res) => {
  try {
    const stats = await listSubscribersStats();
    res.json({ ok: true, ...stats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Синхронизация избранного для автоматических уведомлений о снижении цены
app.post('/api/favorites', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ident = resolveVerifiedCustomerIdentity(req, body.clientId);
    const out = await syncFavorite({
      ...body,
      clientId: ident.clientId,
      telegramId: ident.telegramId,
    });
    if (!out.ok) return res.status(400).json(out);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Массовые рассылки и история отправок (только для администратора)
app.get('/api/broadcasts', requireAdmin, async (_req, res) => {
  try {
    const [logs, stats] = await Promise.all([listBroadcastLogs(), listSubscribersStats()]);
    res.json({ ok: true, logs, totalSubscribers: stats.total, activeSubscribers: stats.active });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/broadcasts', requireAdmin, async (req, res) => {
  try {
    const result = await sendBroadcast(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Ошибка отправки рассылки' });
  }
});

// Персональные уведомления пользователям о снижении цены товара из избранного
app.post('/api/price-drop', requireAdmin, async (req, res) => {
  try {
    const result = await notifyPriceDrop(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Ошибка отправки уведомлений о скидке' });
  }
});

app.delete('/api/orders', requireAdmin, async (req, res) => {
  try {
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
    const ident = resolveVerifiedCustomerIdentity(req, req.query.clientId);
    const username = String(ident.verifiedTelegram?.username || req.query.telegramUsername || '').trim();
    const customerName = String(req.query.customerName || '').trim();
    const profile = await getClubProfile(ident.clientId, ident.telegramId, { username, customerName });
    res.json({ ok: true, ...profile });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка загрузки DAYZDROP CLUB: ' + err.message });
  }
});

app.post('/api/club/validate-promo', promoAndRefLimiter, async (req, res) => {
  try {
    const { code, clientId, subtotal } = req.body || {};
    const ident = resolveVerifiedCustomerIdentity(req, clientId);
    const result = await validatePromoCode(code, {
      clientId: ident.clientId,
      telegramId: ident.telegramId,
      subtotal,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ valid: false, error: err.message });
  }
});

app.get('/api/admin/club', requireAdmin, async (_req, res) => {
  try {
    const data = await getAdminClubOverview();
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/club/bonus', requireAdmin, async (req, res) => {
  try {
    const out = await adjustClubBonus(req.body || {});
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/club/promos', requireAdmin, async (req, res) => {
  try {
    const out = await createPromoCode(req.body || {});
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/club/promos', requireAdmin, async (req, res) => {
  try {
    const code = String(req.query.code || req.body?.code || '').trim();
    const out = await deletePromoCode(code);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Реферальная программа DAYZDROP CLUB
app.post('/api/club/referral', promoAndRefLimiter, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ident = resolveVerifiedCustomerIdentity(req, body.clientId);
    const out = await applyReferralCode({
      ...body,
      clientId: ident.clientId,
      telegramId: ident.telegramId,
      username: ident.verifiedTelegram?.username || body.username || '',
    });
    if (!out.ok) return res.status(400).json(out);
    res.json(out);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.put('/api/admin/club/referral-settings', requireAdmin, async (req, res) => {
  try {
    const settings = await saveReferralSettings(req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Брошенные корзины: синхронизация с витрины и управление напоминаниями в Telegram
app.post('/api/cart/sync', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const ident = resolveVerifiedCustomerIdentity(req, body.clientId);
    const out = await syncAbandonedCart({
      ...body,
      clientId: ident.clientId,
      telegramId: ident.telegramId,
      username: ident.verifiedTelegram?.username || body.username || '',
    });
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/abandoned-carts', requireAdmin, async (_req, res) => {
  try {
    const data = await listAbandonedCartsAdmin();
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/abandoned-carts/settings', requireAdmin, async (req, res) => {
  try {
    const settings = await saveCartReminderSettings(req.body || {});
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/admin/abandoned-carts/remind', requireAdmin, async (req, res) => {
  try {
    const out = await sendCartReminderManual(req.body?.clientId);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Аналитика продаж для админ-панели
app.get('/api/admin/analytics', requireAdmin, async (req, res) => {
  try {
    const days = req.query.days === 'all' ? 'all' : (Number(req.query.days) || 30);
    const data = await getSalesAnalytics({ days });
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Уведомления в Telegram о сообщениях в чат и запросах поиска по фото
app.post('/api/notify', notifySpamLimiter, async (req, res) => {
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
