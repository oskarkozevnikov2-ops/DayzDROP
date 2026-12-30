import { createClient } from '@libsql/client/web';
import { config } from './config.js';

export const db = createClient({
  url: config.tursoUrl,
  authToken: config.tursoAuthToken,
});

const CATEGORY_MAP = {
  sneakers: 'Кроссовки',
  shoes: 'Кроссовки',
  hoodies: 'Одежда',
  tshirts: 'Одежда',
  pants: 'Одежда',
  jackets: 'Одежда',
  clothing: 'Одежда',
  bags: 'Аксессуары',
  belts: 'Аксессуары',
  glasses: 'Аксессуары',
  accessories: 'Аксессуары',
};

// Единая карта статусов с сайтом (lib/orders.js)
export const ORDER_STATUS_TO_DB = {
  Новый: 'new',
  'В обработке': 'processing',
  'У курьера': 'shipped',
  Доставлен: 'delivered',
  Отменён: 'cancelled',
};

export const DB_STATUS_TO_LABEL = {
  new: 'Новый',
  processing: 'В обработке',
  shipped: 'У курьера',
  courier: 'У курьера', // обратная совместимость со старыми заказами
  delivered: 'Доставлен',
  cancelled: 'Отменён',
};

export const PAYMENT_STATUS_LABELS = {
  pending_payment: 'Ожидает оплаты',
  pending_verification: 'Ожидает подтверждения',
  paid: 'Оплачено',
  rejected: 'Отклонено',
  cash_on_delivery: 'Оплата при получении',
};

export const PAYMENT_METHOD_LABELS = {
  uzcard_humo: 'Uzcard / Humo (перевод)',
  visa: 'Visa (перевод)',
  card: 'Перевод на карту',
  payme: 'Payme',
  click: 'Click',
  cash: 'Наличными при получении',
};

function parseImageUrls(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  const str = String(raw).trim();
  if (!str) return [];
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    // plain URL or file_id
  }
  return [str];
}

function buildSupabaseDescription(r) {
  const parts = [];
  if (r.description && String(r.description).trim()) parts.push(String(r.description).trim());
  const meta = [];
  if (r.colorway && String(r.colorway).trim()) meta.push(`Цвет: ${String(r.colorway).trim()}`);
  if (r.material && String(r.material).trim()) meta.push(`Материал: ${String(r.material).trim()}`);
  if (r.season && String(r.season).trim()) meta.push(`Сезон: ${String(r.season).trim()}`);
  if (r.availability_status === 'preorder') meta.push('Статус: Предзаказ');
  if (meta.length) parts.push(meta.join('\n'));
  return parts.join('\n\n');
}

export async function initDatabase() {
  await db.batch(
    [
      `CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        brand TEXT DEFAULT '',
        category TEXT NOT NULL,
        price INTEGER NOT NULL,
        old_price INTEGER,
        description TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        images_json TEXT DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        channel_message_id INTEGER,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE IF NOT EXISTS product_sizes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        size TEXT NOT NULL,
        stock INTEGER NOT NULL DEFAULT 0,
        UNIQUE(product_id, size),
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS bot_carts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_user_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        size TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(telegram_user_id, product_id, size),
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        delivery_address TEXT NOT NULL,
        items TEXT NOT NULL DEFAULT '[]',
        subtotal REAL NOT NULL DEFAULT 0,
        discount REAL NOT NULL DEFAULT 0,
        total REAL NOT NULL DEFAULT 0,
        promo_code TEXT NOT NULL DEFAULT '',
        payment_method TEXT NOT NULL,
        payment_status TEXT NOT NULL DEFAULT 'pending_payment',
        order_status TEXT NOT NULL DEFAULT 'new',
        client_id TEXT NOT NULL DEFAULT '',
        telegram_id TEXT NOT NULL DEFAULT '',
        telegram_username TEXT NOT NULL DEFAULT '',
        receipt_url TEXT NOT NULL DEFAULT '',
        payment_note TEXT NOT NULL DEFAULT '',
        card_last4 TEXT NOT NULL DEFAULT '',
        wallet_phone TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE TABLE IF NOT EXISTS order_counters (
        name TEXT PRIMARY KEY,
        value INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS subscribers (
        telegram_id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL DEFAULT '',
        username TEXT NOT NULL DEFAULT '',
        first_name TEXT NOT NULL DEFAULT '',
        last_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        subscribed INTEGER NOT NULL DEFAULT 1,
        last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`,
      `CREATE INDEX IF NOT EXISTS idx_bot_carts_user ON bot_carts(telegram_user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_product_sizes_product ON product_sizes(product_id)`,
    ],
    'write'
  );

  // Безопасно добавляем недостающие колонки в существующие таблицы
  const alterStatements = [
    "ALTER TABLE products ADD COLUMN brand TEXT DEFAULT ''",
    'ALTER TABLE products ADD COLUMN old_price INTEGER',
    "ALTER TABLE products ADD COLUMN images_json TEXT DEFAULT '[]'",
    'ALTER TABLE products ADD COLUMN channel_message_id INTEGER',
    'ALTER TABLE orders ADD COLUMN telegram_user_id INTEGER',
    "ALTER TABLE orders ADD COLUMN telegram_id TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN receipt_url TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN payment_note TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN receipt_file_id TEXT DEFAULT ''",
    'ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN admin_message_id INTEGER',
    'ALTER TABLE orders ADD COLUMN admin_chat_id TEXT',
    'ALTER TABLE bonus_transactions ADD COLUMN bot_notified INTEGER NOT NULL DEFAULT 0',
  ];
  for (const sql of alterStatements) {
    try {
      await db.execute(sql);
    } catch {
      // Колонка уже существует
    }
  }
  await db.execute('CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(telegram_user_id)');
  await db.execute('CREATE INDEX IF NOT EXISTS idx_products_channel_msg ON products(channel_message_id)');

  // Подтягиваем актуальный каталог из Supabase при старте (не падаем при ошибке сети)
  try {
    const syncRes = await syncProductsFromSupabase();
    if (syncRes.ok) {
      console.log(`Каталог синхронизирован с Supabase: ${syncRes.count} товаров.`);
    }
  } catch (err) {
    console.warn('Не удалось синхронизировать каталог с Supabase при старте:', err?.message || err);
  }
}

export async function syncProductsFromSupabase() {
  if (!config.supabaseUrl || !config.supabaseAnonKey) {
    return { ok: false, reason: 'not_configured', count: 0 };
  }

  const url = `${config.supabaseUrl}/rest/v1/products?select=id,category,brand,title,price,old_price,sizes,image_url,in_stock,availability_status,colorway,material,season,description,channel_message_id&order=id.asc`;
  const res = await fetch(url, {
    headers: {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${config.supabaseAnonKey}`,
    },
  });

  if (!res.ok) {
    return { ok: false, reason: `http_${res.status}`, count: 0 };
  }

  const rows = await res.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: true, count: 0 };
  }

  const existingSizesRes = await db.execute('SELECT product_id, size, stock FROM product_sizes');
  const existingStockMap = new Map();
  for (const s of existingSizesRes.rows) {
    existingStockMap.set(`${Number(s.product_id)}:${String(s.size)}`, Number(s.stock));
  }

  for (const r of rows) {
    const id = Number(r.id);
    const brand = String(r.brand || '').trim();
    const title = String(r.title || '').trim();
    const name = brand && title && !title.toLowerCase().includes(brand.toLowerCase())
      ? `${brand} — ${title}`
      : (title || brand || `Товар #${id}`);
    const category = CATEGORY_MAP[String(r.category || '').toLowerCase()] || 'Одежда';
    const price = Math.round(Number(r.price) || 0);
    const oldPrice = r.old_price ? Math.round(Number(r.old_price)) : null;
    const description = buildSupabaseDescription(r);
    const images = parseImageUrls(r.image_url);
    const coverImage = images[0] || '';
    const imagesJson = JSON.stringify(images);
    const isActive = r.availability_status === 'out_of_stock' ? 0 : 1;
    const channelMessageId = r.channel_message_id != null ? Number(r.channel_message_id) : null;

    await db.execute({
      sql: `INSERT INTO products (id, name, brand, category, price, old_price, description, image_url, images_json, is_active, channel_message_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              brand = excluded.brand,
              category = excluded.category,
              price = excluded.price,
              old_price = excluded.old_price,
              description = excluded.description,
              image_url = excluded.image_url,
              images_json = excluded.images_json,
              is_active = excluded.is_active,
              channel_message_id = COALESCE(excluded.channel_message_id, products.channel_message_id)`,
      args: [id, name, brand, category, price, oldPrice, description, coverImage, imagesJson, isActive, channelMessageId],
    });

    const sizes = Array.isArray(r.sizes) ? r.sizes : [];
    const defaultStock = r.in_stock && r.availability_status !== 'out_of_stock' ? 5 : 0;

    for (const s of sizes) {
      const sizeStr = String(s).trim();
      if (!sizeStr) continue;
      const key = `${id}:${sizeStr}`;
      // Сохраняем текущий остаток, если размер уже есть в Turso, иначе ставим defaultStock
      const stock = existingStockMap.has(key) ? existingStockMap.get(key) : defaultStock;
      await db.execute({
        sql: `INSERT INTO product_sizes (product_id, size, stock)
              VALUES (?, ?, ?)
              ON CONFLICT(product_id, size) DO NOTHING`,
        args: [id, sizeStr, stock],
      });
    }
  }

  return { ok: true, count: rows.length };
}

export async function registerSubscriber(from) {
  if (!from?.id) return;
  const tgId = String(from.id);
  try {
    await db.execute({
      sql: `INSERT INTO subscribers (telegram_id, client_id, username, first_name, last_name, subscribed, last_seen_at)
            VALUES (?, ?, ?, ?, ?, 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            ON CONFLICT(telegram_id) DO UPDATE SET
              username = excluded.username,
              first_name = excluded.first_name,
              last_name = excluded.last_name,
              subscribed = 1,
              last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
      args: [tgId, tgId, from.username || '', from.first_name || '', from.last_name || ''],
    });
  } catch {
    // ignore
  }
}

export async function getActiveSubscriberIds() {
  try {
    const res = await db.execute('SELECT telegram_id FROM subscribers WHERE subscribed = 1');
    return res.rows.map((r) => String(r.telegram_id)).filter(Boolean);
  } catch {
    return [];
  }
}

export async function getStorePaymentInfo() {
  try {
    const res = await db.execute({
      sql: `SELECT value FROM store_settings WHERE key = 'payment_settings' LIMIT 1`,
      args: [],
    });
    if (res.rows.length > 0 && res.rows[0].value) {
      const parsed = JSON.parse(String(res.rows[0].value));
      const lines = [];
      if (parsed.uzcardCard) lines.push(`💳 <b>Uzcard / Humo:</b> <code>${parsed.uzcardCard}</code>${parsed.uzcardHolder ? ` (${parsed.uzcardHolder})` : ''}`);
      if (parsed.visaCard) lines.push(`💳 <b>Visa:</b> <code>${parsed.visaCard}</code>${parsed.visaHolder ? ` (${parsed.visaHolder})` : ''}`);
      if (parsed.clickPhone) lines.push(`📱 <b>Click:</b> <code>${parsed.clickPhone}</code>`);
      if (parsed.paymePhone) lines.push(`📱 <b>Payme:</b> <code>${parsed.paymePhone}</code>`);
      if (parsed.note) lines.push(`\n<i>${parsed.note}</i>`);
      if (lines.length > 0) return { html: lines.join('\n'), isHtml: true };
    }
  } catch {
    // fallback to .env PAYMENT_CARD_INFO
  }
  return { html: config.paymentCardInfo, isHtml: false };
}

function hydrateProducts(prodRows, sizesRes) {
  const sizesMap = new Map();
  for (const row of sizesRes.rows) {
    const pid = Number(row.product_id);
    if (!sizesMap.has(pid)) sizesMap.set(pid, []);
    sizesMap.get(pid).push({
      size: String(row.size),
      stock: Number(row.stock),
    });
  }

  return prodRows.map((row) => {
    const images = parseImageUrls(row.images_json);
    const cover = String(row.image_url || '') || images[0] || '';
    const allImages = images.length > 0 ? images : (cover ? [cover] : []);
    return {
      id: Number(row.id),
      name: String(row.name),
      brand: String(row.brand || ''),
      category: String(row.category),
      price: Number(row.price),
      old_price: row.old_price ? Number(row.old_price) : null,
      description: String(row.description || ''),
      image_url: cover,
      images: allImages,
      sizes: sizesMap.get(Number(row.id)) || [],
    };
  });
}

export async function getCategories() {
  const res = await db.execute(
    'SELECT DISTINCT category FROM products WHERE is_active = 1 ORDER BY category'
  );
  const fromDb = res.rows.map((r) => String(r.category)).filter(Boolean);
  if (fromDb.length === 0) return [...config.defaultCategories];

  const ordered = config.defaultCategories.filter((c) => fromDb.includes(c));
  const extra = fromDb.filter((c) => !config.defaultCategories.includes(c));
  return [...ordered, ...extra];
}

export async function getProductsByCategory(category) {
  const isAll = !category || category === 'ALL' || category === 'Все товары';
  const prodRes = isAll
    ? await db.execute(
        'SELECT id, name, brand, category, price, old_price, description, image_url, images_json FROM products WHERE is_active = 1 ORDER BY id DESC'
      )
    : await db.execute({
        sql: 'SELECT id, name, brand, category, price, old_price, description, image_url, images_json FROM products WHERE is_active = 1 AND category = ? ORDER BY id DESC',
        args: [category],
      });

  if (prodRes.rows.length === 0) return [];
  const sizesRes = await db.execute('SELECT product_id, size, stock FROM product_sizes ORDER BY id ASC');
  return hydrateProducts(prodRes.rows, sizesRes);
}

export async function searchProducts(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const all = await getProductsByCategory('ALL');
  return all.filter((p) => {
    const hay = `${p.name} ${p.brand} ${p.category} ${p.description}`.toLowerCase();
    return hay.includes(q);
  });
}

export async function getProductById(productId) {
  const prodRes = await db.execute({
    sql: 'SELECT id, name, brand, category, price, old_price, description, image_url, images_json FROM products WHERE id = ? AND is_active = 1',
    args: [Number(productId)],
  });
  if (prodRes.rows.length === 0) return null;
  const sizesRes = await db.execute({
    sql: 'SELECT product_id, size, stock FROM product_sizes WHERE product_id = ? ORDER BY id ASC',
    args: [Number(productId)],
  });
  return hydrateProducts(prodRes.rows, sizesRes)[0];
}

export async function createProduct({ name, category, price, description, imageUrl, sizes }) {
  const tx = await db.transaction('write');
  try {
    const imagesJson = imageUrl ? JSON.stringify([imageUrl]) : '[]';
    const res = await tx.execute({
      sql: `INSERT INTO products (name, category, price, description, image_url, images_json, is_active)
            VALUES (?, ?, ?, ?, ?, ?, 1)`,
      args: [name, category, Math.round(Number(price)), description || '', imageUrl || '', imagesJson],
    });
    const productId = Number(res.lastInsertRowid);

    for (const s of sizes) {
      await tx.execute({
        sql: `INSERT INTO product_sizes (product_id, size, stock)
              VALUES (?, ?, ?)
              ON CONFLICT(product_id, size) DO UPDATE SET stock = excluded.stock`,
        args: [productId, String(s.size).trim(), Math.max(0, Math.round(Number(s.stock)))],
      });
    }

    await tx.commit();
    return productId;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function addToCart(telegramUserId, productId, size) {
  const sizeRes = await db.execute({
    sql: 'SELECT stock FROM product_sizes WHERE product_id = ? AND size = ?',
    args: [Number(productId), String(size)],
  });
  const stock = Number(sizeRes.rows[0]?.stock ?? 0);
  if (stock <= 0) {
    return { ok: false, reason: 'out_of_stock' };
  }

  const cartRes = await db.execute({
    sql: 'SELECT id, quantity FROM bot_carts WHERE telegram_user_id = ? AND product_id = ? AND size = ?',
    args: [Number(telegramUserId), Number(productId), String(size)],
  });

  if (cartRes.rows.length > 0) {
    const currentQty = Number(cartRes.rows[0].quantity);
    if (currentQty >= stock) {
      return { ok: false, reason: 'max_stock', stock };
    }
    await db.execute({
      sql: 'UPDATE bot_carts SET quantity = quantity + 1 WHERE id = ?',
      args: [Number(cartRes.rows[0].id)],
    });
    return { ok: true, quantity: currentQty + 1 };
  }

  await db.execute({
    sql: 'INSERT INTO bot_carts (telegram_user_id, product_id, size, quantity) VALUES (?, ?, ?, 1)',
    args: [Number(telegramUserId), Number(productId), String(size)],
  });
  return { ok: true, quantity: 1 };
}

export async function getCart(telegramUserId) {
  const res = await db.execute({
    sql: `SELECT
            c.id,
            c.product_id,
            c.size,
            c.quantity,
            p.name,
            p.brand,
            p.price,
            p.image_url,
            COALESCE(ps.stock, 0) AS stock
          FROM bot_carts c
          JOIN products p ON p.id = c.product_id
          LEFT JOIN product_sizes ps ON ps.product_id = c.product_id AND ps.size = c.size
          WHERE c.telegram_user_id = ?
          ORDER BY c.id ASC`,
    args: [Number(telegramUserId)],
  });

  const items = res.rows.map((r) => {
    const price = Number(r.price);
    const quantity = Number(r.quantity);
    return {
      id: Number(r.id),
      productId: Number(r.product_id),
      name: String(r.name),
      brand: String(r.brand || ''),
      size: String(r.size),
      quantity,
      price,
      stock: Number(r.stock),
      imageUrl: String(r.image_url || ''),
      lineTotal: price * quantity,
    };
  });

  const totalAmount = items.reduce((sum, item) => sum + item.lineTotal, 0);
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return { items, totalAmount, totalCount };
}

export async function updateCartItemQty(telegramUserId, cartItemId, delta) {
  const res = await db.execute({
    sql: `SELECT c.id, c.quantity, c.product_id, c.size, COALESCE(ps.stock, 0) AS stock
          FROM bot_carts c
          LEFT JOIN product_sizes ps ON ps.product_id = c.product_id AND ps.size = c.size
          WHERE c.id = ? AND c.telegram_user_id = ?`,
    args: [Number(cartItemId), Number(telegramUserId)],
  });

  if (res.rows.length === 0) return { ok: false, reason: 'not_found' };

  const row = res.rows[0];
  const currentQty = Number(row.quantity);
  const stock = Number(row.stock);
  const nextQty = currentQty + Number(delta);

  if (nextQty <= 0) {
    await db.execute({
      sql: 'DELETE FROM bot_carts WHERE id = ? AND telegram_user_id = ?',
      args: [Number(cartItemId), Number(telegramUserId)],
    });
    return { ok: true, removed: true };
  }

  if (delta > 0 && nextQty > stock) {
    return { ok: false, reason: 'max_stock', stock };
  }

  await db.execute({
    sql: 'UPDATE bot_carts SET quantity = ? WHERE id = ? AND telegram_user_id = ?',
    args: [nextQty, Number(cartItemId), Number(telegramUserId)],
  });
  return { ok: true, quantity: nextQty };
}

export async function removeCartItem(telegramUserId, cartItemId) {
  await db.execute({
    sql: 'DELETE FROM bot_carts WHERE id = ? AND telegram_user_id = ?',
    args: [Number(cartItemId), Number(telegramUserId)],
  });
}

export async function clearCart(telegramUserId) {
  await db.execute({
    sql: 'DELETE FROM bot_carts WHERE telegram_user_id = ?',
    args: [Number(telegramUserId)],
  });
}

async function generateSequentialOrderId(tx) {
  await tx.execute({
    sql: `INSERT OR IGNORE INTO order_counters (name, value) VALUES ('orders', 0)`,
    args: [],
  });
  await tx.execute({
    sql: `UPDATE order_counters SET value = value + 1 WHERE name = 'orders'`,
    args: [],
  });
  const res = await tx.execute({
    sql: `SELECT value FROM order_counters WHERE name = 'orders' LIMIT 1`,
    args: [],
  });
  const seq = Number(res.rows?.[0]?.value) || Math.floor(1000 + Math.random() * 9000);
  return `DD-${String(seq).padStart(5, '0')}`;
}

function mapOrderRow(row) {
  let items = [];
  try {
    const parsed = JSON.parse(String(row.items || '[]'));
    if (Array.isArray(parsed)) {
      items = parsed.map((i) => ({
        product_id: Number(i.productId || i.product_id || 0),
        product_name: String(i.title || i.product_name || i.name || 'Товар'),
        brand: String(i.brand || ''),
        size: String(i.size || ''),
        quantity: Number(i.qty || i.quantity || 1),
        unit_price: Number(i.price || i.unit_price || 0),
      }));
    }
  } catch {
    items = [];
  }

  const rawStatus = String(row.order_status || 'new');
  const rawPayMethod = String(row.payment_method || '');
  const rawPayStatus = String(row.payment_status || 'pending_payment');
  const tgId = row.telegram_id ? Number(row.telegram_id) : (row.telegram_user_id ? Number(row.telegram_user_id) : null);
  const deliveryMethod = String(row.delivery_method || '');
  const deliveryType =
    deliveryMethod === 'express'
      ? 'Экспресс-доставка'
      : deliveryMethod === 'standard'
        ? 'Обычная доставка'
        : '';

  return {
    id: String(row.id),
    order_number: String(row.id),
    telegram_user_id: tgId,
    telegram_username: String(row.telegram_username || ''),
    customer_name: String(row.customer_name || ''),
    phone: String(row.customer_phone || ''),
    delivery_type: deliveryType,
    address: String(row.delivery_address || ''),
    payment_method: PAYMENT_METHOD_LABELS[rawPayMethod] || rawPayMethod,
    payment_method_code: rawPayMethod,
    payment_status: rawPayStatus,
    payment_status_label: PAYMENT_STATUS_LABELS[rawPayStatus] || rawPayStatus,
    receipt_file_id: String(row.receipt_file_id || ''),
    receipt_url: String(row.receipt_url || ''),
    promo_code: String(row.promo_code || ''),
    subtotal: Number(row.subtotal || row.total || 0),
    discount: Number(row.discount || 0),
    bonus_used: Number(row.bonus_used || 0),
    total_amount: Number(row.total || 0),
    status: DB_STATUS_TO_LABEL[rawStatus] || rawStatus,
    order_status_code: rawStatus,
    stock_restored: Number(row.stock_restored || 0),
    admin_message_id: row.admin_message_id ? Number(row.admin_message_id) : null,
    admin_chat_id: String(row.admin_chat_id || ''),
    created_at: String(row.created_at || ''),
    items,
  };
}

export async function createOrderFromCart({
  telegramUserId,
  telegramUsername,
  customerName,
  phone,
  deliveryType,
  address,
  paymentMethodCode,
  receiptFileId,
  promoCode = '',
}) {
  const tx = await db.transaction('write');
  try {
    const cartRes = await tx.execute({
      sql: `SELECT
              c.id,
              c.product_id,
              c.size,
              c.quantity,
              p.name,
              p.brand,
              p.price,
              p.image_url,
              COALESCE(ps.stock, 0) AS stock
            FROM bot_carts c
            JOIN products p ON p.id = c.product_id
            LEFT JOIN product_sizes ps ON ps.product_id = c.product_id AND ps.size = c.size
            WHERE c.telegram_user_id = ?
            ORDER BY c.id ASC`,
      args: [Number(telegramUserId)],
    });

    if (cartRes.rows.length === 0) {
      await tx.rollback();
      return { ok: false, reason: 'empty_cart' };
    }

    const items = cartRes.rows.map((r) => ({
      productId: Number(r.product_id),
      name: String(r.name),
      brand: String(r.brand || ''),
      size: String(r.size),
      quantity: Number(r.quantity),
      unitPrice: Number(r.price),
      imageUrl: String(r.image_url || ''),
      stock: Number(r.stock),
    }));

    for (const item of items) {
      if (item.quantity > item.stock) {
        await tx.rollback();
        return {
          ok: false,
          reason: 'insufficient_stock',
          item,
        };
      }
    }

    const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
    const cleanPromo = String(promoCode || '').trim().toUpperCase();
    const rate = config.promoDiscounts[cleanPromo] || 0;
    const validPromo = rate > 0 ? cleanPromo : '';
    const discount = rate > 0 ? Math.round(subtotal * rate) : 0;
    const totalAmount = Math.max(0, subtotal - discount);

    const orderId = await generateSequentialOrderId(tx);
    const deliveryAddress = deliveryType ? `${deliveryType} — ${address}` : address;

    // Формат items полностью совместим с сайтом (lib/orders.js + admin.html)
    const itemsJson = JSON.stringify(
      items.map((i) => ({
        productId: String(i.productId),
        title: i.name,
        brand: i.brand,
        size: i.size,
        color: '',
        image: i.imageUrl,
        qty: i.quantity,
        price: i.unitPrice,
      }))
    );

    const methodCode = paymentMethodCode || 'cash';
    const paymentStatus =
      methodCode === 'cash'
        ? 'cash_on_delivery'
        : receiptFileId
          ? 'pending_verification'
          : 'pending_payment';

    const tgIdStr = String(telegramUserId);

    await tx.execute({
      sql: `INSERT INTO orders (
              id,
              customer_name,
              customer_phone,
              delivery_address,
              items,
              subtotal,
              discount,
              total,
              promo_code,
              payment_method,
              payment_status,
              order_status,
              client_id,
              telegram_id,
              telegram_username,
              telegram_user_id,
              receipt_file_id,
              stock_restored
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, 0)`,
      args: [
        orderId,
        customerName,
        phone,
        deliveryAddress,
        itemsJson,
        subtotal,
        discount,
        totalAmount,
        validPromo,
        methodCode,
        paymentStatus,
        tgIdStr,
        tgIdStr,
        telegramUsername || '',
        Number(telegramUserId),
        receiptFileId || '',
      ],
    });

    // Списываем остатки
    for (const item of items) {
      await tx.execute({
        sql: `UPDATE product_sizes
              SET stock = MAX(0, stock - ?)
              WHERE product_id = ? AND size = ?`,
        args: [item.quantity, item.productId, item.size],
      });
    }

    // Очищаем корзину
    await tx.execute({
      sql: 'DELETE FROM bot_carts WHERE telegram_user_id = ?',
      args: [Number(telegramUserId)],
    });

    await tx.commit();

    return {
      ok: true,
      order: {
        id: orderId,
        order_number: orderId,
        telegram_user_id: Number(telegramUserId),
        telegram_username: telegramUsername || '',
        customer_name: customerName,
        phone,
        delivery_type: deliveryType,
        address: deliveryAddress,
        payment_method: PAYMENT_METHOD_LABELS[methodCode] || methodCode,
        payment_method_code: methodCode,
        payment_status: paymentStatus,
        payment_status_label: PAYMENT_STATUS_LABELS[paymentStatus] || paymentStatus,
        receipt_file_id: receiptFileId || '',
        promo_code: validPromo,
        subtotal,
        discount,
        total_amount: totalAmount,
        status: 'Новый',
        items: items.map((i) => ({
          product_id: i.productId,
          product_name: i.name,
          size: i.size,
          quantity: i.quantity,
          unit_price: i.unitPrice,
        })),
      },
    };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function getUserOrders(telegramUserId, limit = 5) {
  const tgStr = String(telegramUserId);
  const res = await db.execute({
    sql: `SELECT * FROM orders
          WHERE telegram_user_id = ? OR telegram_id = ? OR client_id = ?
          ORDER BY created_at DESC
          LIMIT ?`,
    args: [Number(telegramUserId), tgStr, tgStr, Number(limit)],
  });
  return res.rows.map(mapOrderRow);
}

export async function getRecentOrders(limit = 10) {
  const res = await db.execute({
    sql: `SELECT * FROM orders ORDER BY created_at DESC LIMIT ?`,
    args: [Number(limit)],
  });
  return res.rows.map(mapOrderRow);
}

export async function getOrderById(orderId) {
  const res = await db.execute({
    sql: 'SELECT * FROM orders WHERE id = ?',
    args: [String(orderId)],
  });
  if (res.rows.length === 0) return null;
  return mapOrderRow(res.rows[0]);
}

export async function saveOrderAdminMessage(orderId, chatId, messageId) {
  await db.execute({
    sql: 'UPDATE orders SET admin_chat_id = ?, admin_message_id = ? WHERE id = ?',
    args: [String(chatId), Number(messageId), String(orderId)],
  });
}

export async function getUnnotifiedRecentOrders(sinceIso, limit = 15) {
  const res = await db.execute({
    sql: `SELECT * FROM orders
          WHERE (admin_message_id IS NULL OR admin_message_id = 0)
            AND created_at >= ?
          ORDER BY created_at ASC
          LIMIT ?`,
    args: [String(sinceIso), Number(limit)],
  });
  return res.rows.map(mapOrderRow);
}

export async function getUnnotifiedBonusTransactions(sinceIso, limit = 20) {
  try {
    const res = await db.execute({
      sql: `SELECT bt.*,
                   COALESCE(cw.balance, 0) AS wallet_balance,
                   COALESCE(NULLIF(bt.telegram_id, ''), NULLIF(cw.telegram_id, ''), s.telegram_id, '') AS resolved_tg
            FROM bonus_transactions bt
            LEFT JOIN club_wallets cw ON cw.client_id = bt.client_id
            LEFT JOIN subscribers s ON s.client_id = bt.client_id
            WHERE COALESCE(bt.bot_notified, 0) = 0
              AND COALESCE(bt.order_id, '') = ''
              AND bt.created_at >= ?
            ORDER BY bt.created_at ASC
            LIMIT ?`,
      args: [String(sinceIso), Number(limit)],
    });
    return (res.rows || []).map((r) => ({
      id: String(r.id || ''),
      clientId: String(r.client_id || ''),
      telegramId: String(r.resolved_tg || '').replace(/\D/g, '').trim(),
      amount: Number(r.amount) || 0,
      kind: String(r.kind || ''),
      reason: String(r.reason || ''),
      walletBalance: Math.max(0, Number(r.wallet_balance) || 0),
      createdAt: String(r.created_at || ''),
    }));
  } catch {
    return [];
  }
}

export async function markBonusTransactionNotified(txId) {
  const res = await db.execute({
    sql: `UPDATE bonus_transactions SET bot_notified = 1 WHERE id = ? AND COALESCE(bot_notified, 0) = 0`,
    args: [String(txId || '')],
  });
  return Number(res.rowsAffected || 0) > 0;
}

export async function updateOrderStatus(orderId, newStatus) {
  const tx = await db.transaction('write');
  try {
    const res = await tx.execute({
      sql: 'SELECT * FROM orders WHERE id = ?',
      args: [String(orderId)],
    });
    if (res.rows.length === 0) {
      await tx.rollback();
      return { ok: false, reason: 'not_found' };
    }

    const order = mapOrderRow(res.rows[0]);
    const currentStatus = order.status;
    const stockRestored = order.stock_restored;
    const dbStatus = ORDER_STATUS_TO_DB[newStatus] || newStatus;

    let nextStockRestored = stockRestored;

    if (newStatus === 'Отменён' && stockRestored === 0) {
      for (const item of order.items) {
        if (item.product_id) {
          await tx.execute({
            sql: `UPDATE product_sizes SET stock = stock + ? WHERE product_id = ? AND size = ?`,
            args: [Number(item.quantity), Number(item.product_id), String(item.size)],
          });
        }
      }
      nextStockRestored = 1;
    }

    if (currentStatus === 'Отменён' && newStatus !== 'Отменён' && stockRestored === 1) {
      for (const item of order.items) {
        if (item.product_id) {
          await tx.execute({
            sql: `UPDATE product_sizes SET stock = MAX(0, stock - ?) WHERE product_id = ? AND size = ?`,
            args: [Number(item.quantity), Number(item.product_id), String(item.size)],
          });
        }
      }
      nextStockRestored = 0;
    }

    await tx.execute({
      sql: `UPDATE orders SET order_status = ?, stock_restored = ? WHERE id = ?`,
      args: [dbStatus, nextStockRestored, String(orderId)],
    });

    await tx.commit();

    const updatedOrder = await getOrderById(orderId);
    return {
      ok: true,
      order: updatedOrder,
      previousStatus: currentStatus,
      stockChanged: nextStockRestored !== stockRestored,
    };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function updateOrderPaymentStatus(orderId, paymentStatus) {
  const res = await db.execute({
    sql: 'SELECT * FROM orders WHERE id = ?',
    args: [String(orderId)],
  });
  if (res.rows.length === 0) return { ok: false, reason: 'not_found' };

  const order = mapOrderRow(res.rows[0]);
  const nextOrderStatus =
    paymentStatus === 'paid' && order.order_status_code === 'new'
      ? 'processing'
      : order.order_status_code;

  await db.execute({
    sql: 'UPDATE orders SET payment_status = ?, order_status = ? WHERE id = ?',
    args: [String(paymentStatus), String(nextOrderStatus), String(orderId)],
  });

  const updated = await getOrderById(orderId);
  return { ok: true, order: updated, previousPaymentStatus: order.payment_status };
}

export async function getAdminStats() {
  const [ordersRes, subsRes, prodsRes] = await Promise.all([
    db.execute(`SELECT order_status, COUNT(*) as cnt, COALESCE(SUM(total), 0) as sum_total FROM orders GROUP BY order_status`),
    db.execute(`SELECT COUNT(*) as cnt FROM subscribers WHERE subscribed = 1`).catch(() => ({ rows: [{ cnt: 0 }] })),
    db.execute(`SELECT COUNT(*) as cnt FROM products WHERE is_active = 1`),
  ]);

  let totalOrders = 0;
  let newOrders = 0;
  let revenue = 0;
  for (const r of ordersRes.rows) {
    const st = String(r.order_status || '');
    const cnt = Number(r.cnt || 0);
    const sum = Number(r.sum_total || 0);
    totalOrders += cnt;
    if (st === 'new') newOrders += cnt;
    if (st !== 'cancelled') revenue += sum;
  }

  return {
    totalOrders,
    newOrders,
    revenue,
    subscribers: Number(subsRes.rows[0]?.cnt || 0),
    activeProducts: Number(prodsRes.rows[0]?.cnt || 0),
  };
}

// ============================================================
// Сквозная синхронизация товаров из Telegram-канала (Supabase + Turso)
// ============================================================

function formatSupabaseImageUrl(imageUrls) {
  const clean = (Array.isArray(imageUrls) ? imageUrls : []).filter((u) => /^https?:\/\//i.test(String(u)));
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
}

function buildSupabaseColorFields(colors = [], imageUrls = [], isSold = false) {
  const list = Array.isArray(colors) ? colors : [];
  if (list.length === 0) {
    return { colorway: '', color_statuses: {}, color_images: {} };
  }

  const colorway = list.map((c) => c.name).join(', ');
  const color_statuses = {};
  const color_images = {};
  const cleanImages = (Array.isArray(imageUrls) ? imageUrls : []).filter((u) => /^https?:\/\//i.test(String(u)));

  list.forEach((c, idx) => {
    color_statuses[c.name] = isSold ? 'out_of_stock' : (c.status || 'in_stock');
    if (cleanImages.length > 0) {
      const targetIdx =
        c.photoIndex !== null && c.photoIndex !== undefined && cleanImages[c.photoIndex]
          ? c.photoIndex
          : idx;
      if (cleanImages[targetIdx]) {
        color_images[c.name] = cleanImages[targetIdx];
      }
    }
  });

  // Если цвет один, Mini App не требует color_statuses/color_images, но для 2+ цветов заполняем полностью
  if (list.length === 1 && !isSold && list[0].status === 'in_stock') {
    return { colorway, color_statuses: {}, color_images: {} };
  }

  return { colorway, color_statuses, color_images };
}

function getSupabaseWriteHeaders() {
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return null;
  return {
    apikey: config.supabaseServiceRoleKey,
    Authorization: `Bearer ${config.supabaseServiceRoleKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
}

async function upsertSupabaseChannelProduct(payload) {
  const headers = getSupabaseWriteHeaders();
  if (!headers) {
    return { ok: false, reason: 'missing_service_role_key', id: null };
  }

  const msgId = Number(payload.channelMessageId);
  const colorFields = buildSupabaseColorFields(payload.colors, payload.imageUrls, payload.isSold);
  const body = {
    category: payload.supabaseCategory || 'sneakers',
    brand: payload.brand || '',
    title: payload.title || payload.name,
    price: Math.round(Number(payload.price)),
    old_price: payload.oldPrice ? Math.round(Number(payload.oldPrice)) : null,
    sizes: Array.isArray(payload.sizeStrings) && payload.sizeStrings.length > 0 ? payload.sizeStrings : ['One Size'],
    image_url: formatSupabaseImageUrl(payload.imageUrls),
    colorway: colorFields.colorway,
    color_statuses: colorFields.color_statuses,
    color_images: colorFields.color_images,
    in_stock: !payload.isSold,
    availability_status: payload.isSold ? 'out_of_stock' : 'in_stock',
    description: payload.description || '',
    channel_message_id: msgId,
  };

  // Проверяем, есть ли уже запись с этим channel_message_id
  const checkRes = await fetch(
    `${config.supabaseUrl}/rest/v1/products?channel_message_id=eq.${msgId}&select=id`,
    { headers }
  );

  if (checkRes.ok) {
    const existing = await checkRes.json();
    if (Array.isArray(existing) && existing.length > 0) {
      const existingId = Number(existing[0].id);
      const patchBody = { ...body };
      if (!patchBody.image_url) {
        delete patchBody.image_url;
      }
      const patchRes = await fetch(
        `${config.supabaseUrl}/rest/v1/products?id=eq.${existingId}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify(patchBody),
        }
      );
      if (!patchRes.ok) {
        const errText = await patchRes.text().catch(() => '');
        return { ok: false, reason: `supabase_patch_${patchRes.status}: ${errText.slice(0, 160)}`, id: null };
      }
      return { ok: true, id: existingId, updated: true };
    }
  }

  const insertRes = await fetch(`${config.supabaseUrl}/rest/v1/products`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!insertRes.ok) {
    const errText = await insertRes.text().catch(() => '');
    return { ok: false, reason: `supabase_insert_${insertRes.status}: ${errText.slice(0, 160)}`, id: null };
  }

  const rows = await insertRes.json();
  const insertedId = Array.isArray(rows) && rows[0]?.id ? Number(rows[0].id) : null;
  return { ok: true, id: insertedId, updated: false };
}

export async function upsertChannelProduct({
  channelMessageId,
  name,
  brand = '',
  title = '',
  category = 'Одежда',
  supabaseCategory = 'hoodies',
  price,
  oldPrice = null,
  description = '',
  imageUrls = [],
  sizes = [],
  sizeStrings = [],
  colors = [],
  colorway = '',
  isSold = false,
}) {
  const msgId = Number(channelMessageId);
  const safeImages = (Array.isArray(imageUrls) ? imageUrls : []).filter((u) => /^https?:\/\//i.test(String(u)));
  const coverImage = safeImages[0] || '';
  const imagesJson = JSON.stringify(safeImages);
  const isActive = isSold ? 0 : 1;
  const normalizedSizes =
    Array.isArray(sizes) && sizes.length > 0 ? sizes : [{ size: 'One Size', stock: 5 }];
  const normalizedSizeStrings =
    Array.isArray(sizeStrings) && sizeStrings.length > 0
      ? sizeStrings
      : normalizedSizes.map((s) => String(s.size));
  const botDescription = colorway
    ? [description, `Цвет: ${colorway}`].filter(Boolean).join('\n\n')
    : description;

  // 1. Сначала записываем в Supabase (каталог Mini App), чтобы получить единый ID
  let supabaseResult = { ok: false, reason: 'missing_service_role_key', id: null };
  try {
    supabaseResult = await upsertSupabaseChannelProduct({
      channelMessageId: msgId,
      name,
      brand,
      title: title || name,
      supabaseCategory,
      price,
      oldPrice,
      description,
      imageUrls: safeImages,
      sizeStrings: normalizedSizeStrings,
      colors,
      isSold,
    });
  } catch (err) {
    supabaseResult = { ok: false, reason: err?.message || String(err), id: null };
  }

  // 2. Сохраняем / обновляем в Turso (каталог Telegram-бота)
  const tx = await db.transaction('write');
  try {
    let productId = supabaseResult.id;

    if (!productId) {
      const existingTurso = await tx.execute({
        sql: 'SELECT id FROM products WHERE channel_message_id = ? LIMIT 1',
        args: [msgId],
      });
      if (existingTurso.rows.length > 0) {
        productId = Number(existingTurso.rows[0].id);
      }
    }

    if (productId) {
      await tx.execute({
        sql: `INSERT INTO products (id, name, brand, category, price, old_price, description, image_url, images_json, is_active, channel_message_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                brand = excluded.brand,
                category = excluded.category,
                price = excluded.price,
                old_price = excluded.old_price,
                description = excluded.description,
                image_url = CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE products.image_url END,
                images_json = CASE WHEN excluded.images_json != '[]' THEN excluded.images_json ELSE products.images_json END,
                is_active = excluded.is_active,
                channel_message_id = excluded.channel_message_id`,
        args: [
          productId,
          name,
          brand,
          category,
          Math.round(Number(price)),
          oldPrice ? Math.round(Number(oldPrice)) : null,
          botDescription,
          coverImage,
          imagesJson,
          isActive,
          msgId,
        ],
      });
    } else {
      const insertRes = await tx.execute({
        sql: `INSERT INTO products (name, brand, category, price, old_price, description, image_url, images_json, is_active, channel_message_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          name,
          brand,
          category,
          Math.round(Number(price)),
          oldPrice ? Math.round(Number(oldPrice)) : null,
          botDescription,
          coverImage,
          imagesJson,
          isActive,
          msgId,
        ],
      });
      productId = Number(insertRes.lastInsertRowid);
    }

    // Синхронизируем размеры в Turso
    await tx.execute({
      sql: 'DELETE FROM product_sizes WHERE product_id = ?',
      args: [productId],
    });
    for (const s of normalizedSizes) {
      const stockVal = Number.isFinite(Number(s.stock)) ? Math.max(0, Math.round(Number(s.stock))) : 5;
      await tx.execute({
        sql: `INSERT INTO product_sizes (product_id, size, stock)
              VALUES (?, ?, ?)
              ON CONFLICT(product_id, size) DO UPDATE SET stock = excluded.stock`,
        args: [productId, String(s.size).trim(), isSold ? 0 : stockVal],
      });
    }

    await tx.commit();

    return {
      ok: true,
      productId,
      supabaseSynced: supabaseResult.ok,
      supabaseReason: supabaseResult.reason || null,
      updated: Boolean(supabaseResult.updated),
    };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function findProductByChannelMessageId(channelMessageId) {
  const msgId = Number(channelMessageId);
  const tursoRes = await db.execute({
    sql: 'SELECT id, name, brand, category, price, old_price, description, image_url, images_json, is_active, channel_message_id FROM products WHERE channel_message_id = ? LIMIT 1',
    args: [msgId],
  });

  if (tursoRes.rows.length > 0) {
    const r = tursoRes.rows[0];
    return {
      id: Number(r.id),
      name: String(r.name),
      brand: String(r.brand || ''),
      category: String(r.category),
      price: Number(r.price),
      images: parseImageUrls(r.images_json),
      is_active: Number(r.is_active),
      channel_message_id: msgId,
    };
  }

  // Подстраховка: ищем в Supabase, если локальный Turso ещё не синхронизирован
  if (config.supabaseUrl && (config.supabaseServiceRoleKey || config.supabaseAnonKey)) {
    const key = config.supabaseServiceRoleKey || config.supabaseAnonKey;
    try {
      const res = await fetch(
        `${config.supabaseUrl}/rest/v1/products?channel_message_id=eq.${msgId}&select=id,brand,title,category,price,image_url,availability_status&limit=1`,
        {
          headers: {
            apikey: key,
            Authorization: `Bearer ${key}`,
          },
        }
      );
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const r = rows[0];
          return {
            id: Number(r.id),
            name: r.brand ? `${r.brand} — ${r.title}` : String(r.title || ''),
            brand: String(r.brand || ''),
            category: CATEGORY_MAP[String(r.category || '').toLowerCase()] || 'Одежда',
            price: Number(r.price || 0),
            images: parseImageUrls(r.image_url),
            is_active: r.availability_status === 'out_of_stock' ? 0 : 1,
            channel_message_id: msgId,
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export async function updateChannelProductFromEdit(channelMessageId, parsed) {
  const msgId = Number(channelMessageId);
  const existing = await findProductByChannelMessageId(msgId);
  if (!existing) {
    return { ok: false, reason: 'not_found' };
  }

  const isSold = Boolean(parsed?.isSold);
  const hasFullFields = Boolean(parsed?.isProduct);

  // 1. Обновляем в Supabase (Mini App)
  let supabaseSynced = false;
  let supabaseReason = null;
  const headers = getSupabaseWriteHeaders();

  if (headers) {
    const colorPatch =
      hasFullFields && Array.isArray(parsed.colors) && parsed.colors.length > 0
        ? buildSupabaseColorFields(parsed.colors, existing.images || [], isSold)
        : null;

    const patchBody = isSold
      ? {
          in_stock: false,
          availability_status: 'out_of_stock',
          ...(hasFullFields
            ? {
                title: parsed.title || parsed.name,
                brand: parsed.brand || '',
                price: Math.round(Number(parsed.price)),
                old_price: parsed.oldPrice ? Math.round(Number(parsed.oldPrice)) : null,
                sizes: parsed.sizeStrings,
                description: parsed.description || '',
                category: parsed.supabaseCategory,
                ...(colorPatch || {}),
              }
            : {}),
        }
      : {
          title: parsed.title || parsed.name,
          brand: parsed.brand || '',
          price: Math.round(Number(parsed.price)),
          old_price: parsed.oldPrice ? Math.round(Number(parsed.oldPrice)) : null,
          sizes: parsed.sizeStrings,
          description: parsed.description || '',
          category: parsed.supabaseCategory,
          ...(colorPatch || {}),
          in_stock: true,
          availability_status: 'in_stock',
        };

    try {
      const res = await fetch(
        `${config.supabaseUrl}/rest/v1/products?channel_message_id=eq.${msgId}`,
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify(patchBody),
        }
      );
      if (res.ok) {
        supabaseSynced = true;
      } else {
        const errText = await res.text().catch(() => '');
        supabaseReason = `supabase_patch_${res.status}: ${errText.slice(0, 160)}`;
      }
    } catch (err) {
      supabaseReason = err?.message || String(err);
    }
  } else {
    supabaseReason = 'missing_service_role_key';
  }

  // 2. Обновляем в Turso (бот)
  const tx = await db.transaction('write');
  try {
    if (isSold && !hasFullFields) {
      await tx.execute({
        sql: 'UPDATE products SET is_active = 0 WHERE channel_message_id = ? OR id = ?',
        args: [msgId, existing.id],
      });
    } else if (hasFullFields) {
      const botDescription = parsed.colorway
        ? [parsed.description || '', `Цвет: ${parsed.colorway}`].filter(Boolean).join('\n\n')
        : (parsed.description || '');
      await tx.execute({
        sql: `UPDATE products
              SET name = ?,
                  brand = ?,
                  category = ?,
                  price = ?,
                  old_price = ?,
                  description = ?,
                  is_active = ?
              WHERE channel_message_id = ? OR id = ?`,
        args: [
          parsed.name,
          parsed.brand || '',
          parsed.category,
          Math.round(Number(parsed.price)),
          parsed.oldPrice ? Math.round(Number(parsed.oldPrice)) : null,
          botDescription,
          isSold ? 0 : 1,
          msgId,
          existing.id,
        ],
      });

      await tx.execute({
        sql: 'DELETE FROM product_sizes WHERE product_id = ?',
        args: [existing.id],
      });
      for (const s of parsed.sizes) {
        const stockVal = Number.isFinite(Number(s.stock)) ? Math.max(0, Math.round(Number(s.stock))) : 5;
        await tx.execute({
          sql: `INSERT INTO product_sizes (product_id, size, stock)
                VALUES (?, ?, ?)
                ON CONFLICT(product_id, size) DO UPDATE SET stock = excluded.stock`,
          args: [existing.id, String(s.size).trim(), isSold ? 0 : stockVal],
        });
      }
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return {
    ok: true,
    productId: existing.id,
    name: hasFullFields ? parsed.name : existing.name,
    price: hasFullFields ? parsed.price : existing.price,
    isSold,
    supabaseSynced,
    supabaseReason,
  };
}
