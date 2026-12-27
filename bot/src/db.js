import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client/web';
import { config } from './config.js';

// Создаём папку для локального SQLite файла, если не задан удалённый Turso URL
if (config.tursoUrl.startsWith('file:')) {
  const filePath = config.tursoUrl.slice('file:'.length);
  const dir = path.dirname(filePath);
  if (dir && dir !== '.') {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const db = createClient({
  url: config.tursoUrl,
  authToken: config.tursoAuthToken,
});

const SEED_PRODUCTS = [
  {
    name: 'Nike Dunk Low "Panda"',
    category: 'Кроссовки',
    price: 1190000,
    description: 'Классическая чёрно-белая пара на каждый день. Натуральная кожа, удобная посадка.',
    image_url: 'https://images.unsplash.com/photo-1600269452121-4f2416e55c28?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: '40', stock: 3 },
      { size: '41', stock: 5 },
      { size: '42', stock: 4 },
      { size: '43', stock: 2 },
      { size: '44', stock: 0 },
    ],
  },
  {
    name: 'Adidas Samba OG "White/Black"',
    category: 'Кроссовки',
    price: 1350000,
    description: 'Легендарный силуэт с замшевым носком и резиновой подошвой gum.',
    image_url: 'https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: '38', stock: 2 },
      { size: '39', stock: 3 },
      { size: '40', stock: 4 },
      { size: '41', stock: 3 },
      { size: '42', stock: 5 },
      { size: '43', stock: 1 },
    ],
  },
  {
    name: 'New Balance 9060 "Rain Cloud"',
    category: 'Кроссовки',
    price: 1590000,
    description: 'Объёмная пара с амортизацией ABZORB и SBS. Премиальная замша и сетка.',
    image_url: 'https://images.unsplash.com/photo-1539185441755-769473a23570?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: '40', stock: 2 },
      { size: '41', stock: 3 },
      { size: '42', stock: 3 },
      { size: '43', stock: 2 },
    ],
  },
  {
    name: 'Asics Gel-Kayano 14 "Cream/Black"',
    category: 'Кроссовки',
    price: 1490000,
    description: 'Ретро-беговой силуэт 2000-х с вставками GEL для мягкого шага.',
    image_url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: '41', stock: 2 },
      { size: '42', stock: 4 },
      { size: '43', stock: 3 },
      { size: '44', stock: 2 },
    ],
  },
  {
    name: 'Dayz Drop Heavyweight Hoodie "Washed Black"',
    category: 'Одежда',
    price: 590000,
    description: 'Худи оверсайз из плотного футера 450 г/м², 100% хлопок, эффект варёного цвета.',
    image_url: 'https://images.unsplash.com/photo-1556821840-3a63f95609a7?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: 'S', stock: 4 },
      { size: 'M', stock: 6 },
      { size: 'L', stock: 5 },
      { size: 'XL', stock: 2 },
    ],
  },
  {
    name: 'Carhartt WIP Pocket Tee "Chalk"',
    category: 'Одежда',
    price: 320000,
    description: 'Плотная базовая футболка свободного кроя с нагрудным карманом.',
    image_url: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: 'S', stock: 5 },
      { size: 'M', stock: 7 },
      { size: 'L', stock: 4 },
      { size: 'XL', stock: 3 },
    ],
  },
  {
    name: 'Stüssy Stock Logo Cap "Black"',
    category: 'Аксессуары',
    price: 290000,
    description: 'Шестипанельная кепка с вышитым логотипом и регулируемой застёжкой.',
    image_url: 'https://images.unsplash.com/photo-1588850561407-ed78c282e89b?auto=format&fit=crop&w=900&q=80',
    sizes: [{ size: 'One Size', stock: 8 }],
  },
  {
    name: 'Nike Everyday Plus Crew Socks (3 пары)',
    category: 'Аксессуары',
    price: 180000,
    description: 'Комплект из 3 пар плотных спортивных носков с поддержкой стопы.',
    image_url: 'https://images.unsplash.com/photo-1586350977771-b3b0abd50c82?auto=format&fit=crop&w=900&q=80',
    sizes: [
      { size: '38-42', stock: 10 },
      { size: '42-46', stock: 9 },
    ],
  },
];

export async function initDatabase() {
  try {
    await db.execute('PRAGMA foreign_keys = ON;');
  } catch {
    // Некоторые прокси-режимы libSQL не требуют ручного PRAGMA
  }

  await db.batch([
    `CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price INTEGER NOT NULL,
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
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
      payment_status TEXT NOT NULL DEFAULT 'pending',
      card_last4 TEXT NOT NULL DEFAULT '',
      wallet_phone TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      order_status TEXT NOT NULL DEFAULT 'new',
      client_id TEXT NOT NULL DEFAULT '',
      telegram_username TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE INDEX IF NOT EXISTS idx_bot_carts_user ON bot_carts(telegram_user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_product_sizes_product ON product_sizes(product_id)`,
  ], 'write');

  // Безопасно добавляем недостающие колонки для бота в существующую таблицу orders
  const alterStatements = [
    'ALTER TABLE orders ADD COLUMN telegram_user_id INTEGER',
    "ALTER TABLE orders ADD COLUMN receipt_file_id TEXT DEFAULT ''",
    'ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE orders ADD COLUMN admin_message_id INTEGER',
    'ALTER TABLE orders ADD COLUMN admin_chat_id TEXT',
  ];
  for (const sql of alterStatements) {
    try {
      await db.execute(sql);
    } catch {
      // Колонка уже существует
    }
  }
  await db.execute('CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(telegram_user_id)');

  // Заполняем реалистичными мокап-товарами Dayz Drop, если каталог пуст
  const countRes = await db.execute('SELECT COUNT(*) as cnt FROM products');
  const productCount = Number(countRes.rows[0]?.cnt ?? 0);

  if (productCount === 0) {
    await seedDemoProducts();
  }
}

async function seedDemoProducts() {
  for (const item of SEED_PRODUCTS) {
    const res = await db.execute({
      sql: `INSERT INTO products (name, category, price, description, image_url, is_active)
            VALUES (?, ?, ?, ?, ?, 1)`,
      args: [item.name, item.category, item.price, item.description, item.image_url],
    });
    const productId = Number(res.lastInsertRowid);
    for (const s of item.sizes) {
      await db.execute({
        sql: `INSERT INTO product_sizes (product_id, size, stock) VALUES (?, ?, ?)`,
        args: [productId, s.size, s.stock],
      });
    }
  }
}

export async function getCategories() {
  const res = await db.execute(
    'SELECT DISTINCT category FROM products WHERE is_active = 1 ORDER BY category'
  );
  const fromDb = res.rows.map((r) => String(r.category)).filter(Boolean);
  if (fromDb.length === 0) return [...config.defaultCategories];

  // Сохраняем привычный порядок базовых категорий, остальные добавляем в конец
  const ordered = config.defaultCategories.filter((c) => fromDb.includes(c));
  const extra = fromDb.filter((c) => !config.defaultCategories.includes(c));
  return [...ordered, ...extra];
}

export async function getProductsByCategory(category) {
  const isAll = !category || category === 'ALL' || category === 'Все товары';
  const prodRes = isAll
    ? await db.execute(
        'SELECT id, name, category, price, description, image_url FROM products WHERE is_active = 1 ORDER BY id DESC'
      )
    : await db.execute({
        sql: 'SELECT id, name, category, price, description, image_url FROM products WHERE is_active = 1 AND category = ? ORDER BY id DESC',
        args: [category],
      });

  if (prodRes.rows.length === 0) return [];

  const sizesRes = await db.execute(
    'SELECT product_id, size, stock FROM product_sizes ORDER BY id ASC'
  );
  const sizesMap = new Map();
  for (const row of sizesRes.rows) {
    const pid = Number(row.product_id);
    if (!sizesMap.has(pid)) sizesMap.set(pid, []);
    sizesMap.get(pid).push({
      size: String(row.size),
      stock: Number(row.stock),
    });
  }

  return prodRes.rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    category: String(row.category),
    price: Number(row.price),
    description: String(row.description || ''),
    image_url: String(row.image_url || ''),
    sizes: sizesMap.get(Number(row.id)) || [],
  }));
}

export async function getProductById(productId) {
  const prodRes = await db.execute({
    sql: 'SELECT id, name, category, price, description, image_url FROM products WHERE id = ? AND is_active = 1',
    args: [Number(productId)],
  });
  if (prodRes.rows.length === 0) return null;

  const row = prodRes.rows[0];
  const sizesRes = await db.execute({
    sql: 'SELECT size, stock FROM product_sizes WHERE product_id = ? ORDER BY id ASC',
    args: [Number(productId)],
  });

  return {
    id: Number(row.id),
    name: String(row.name),
    category: String(row.category),
    price: Number(row.price),
    description: String(row.description || ''),
    image_url: String(row.image_url || ''),
    sizes: sizesRes.rows.map((s) => ({
      size: String(s.size),
      stock: Number(s.stock),
    })),
  };
}

export async function createProduct({ name, category, price, description, imageUrl, sizes }) {
  const tx = await db.transaction('write');
  try {
    const res = await tx.execute({
      sql: `INSERT INTO products (name, category, price, description, image_url, is_active)
            VALUES (?, ?, ?, ?, ?, 1)`,
      args: [name, category, Math.round(Number(price)), description || '', imageUrl || ''],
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

function generateOrderId() {
  const year = String(new Date().getFullYear()).slice(-2);
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  const tail = String(Date.now()).slice(-3);
  return `DD-${year}-${rand}${tail}`;
}

const ORDER_STATUS_TO_DB = {
  Новый: 'new',
  'В обработке': 'processing',
  'У курьера': 'courier',
  Доставлен: 'delivered',
  Отменён: 'cancelled',
};

const DB_STATUS_TO_LABEL = {
  new: 'Новый',
  processing: 'В обработке',
  courier: 'У курьера',
  delivered: 'Доставлен',
  cancelled: 'Отменён',
};

function mapOrderRow(row) {
  let items = [];
  try {
    const parsed = JSON.parse(String(row.items || '[]'));
    if (Array.isArray(parsed)) {
      items = parsed.map((i) => ({
        product_id: Number(i.product_id || i.productId || 0),
        product_name: String(i.product_name || i.name || ''),
        size: String(i.size || ''),
        quantity: Number(i.quantity || i.qty || 1),
        unit_price: Number(i.unit_price || i.price || 0),
      }));
    }
  } catch {
    items = [];
  }

  const rawAddress = String(row.delivery_address || '');
  const rawStatus = String(row.order_status || 'new');

  return {
    id: String(row.id),
    order_number: String(row.id),
    telegram_user_id: row.telegram_user_id ? Number(row.telegram_user_id) : null,
    telegram_username: String(row.telegram_username || ''),
    customer_name: String(row.customer_name || ''),
    phone: String(row.customer_phone || ''),
    delivery_type: '',
    address: rawAddress,
    payment_method: String(row.payment_method || ''),
    receipt_file_id: String(row.receipt_file_id || ''),
    total_amount: Number(row.total || 0),
    status: DB_STATUS_TO_LABEL[rawStatus] || rawStatus,
    stock_restored: Number(row.stock_restored || 0),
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
  paymentMethod,
  receiptFileId,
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
              p.price,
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
      size: String(r.size),
      quantity: Number(r.quantity),
      unitPrice: Number(r.price),
      stock: Number(r.stock),
    }));

    // Проверяем наличие всех позиций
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

    const totalAmount = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
    const orderId = generateOrderId();
    const deliveryAddress = deliveryType ? `${deliveryType} — ${address}` : address;
    const itemsJson = JSON.stringify(
      items.map((i) => ({
        product_id: i.productId,
        product_name: i.name,
        size: i.size,
        quantity: i.quantity,
        unit_price: i.unitPrice,
      }))
    );
    const paymentStatus = receiptFileId ? 'pending_verification' : 'pending';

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
              telegram_username,
              telegram_user_id,
              receipt_file_id,
              stock_restored
            ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, '', ?, ?, 'new', ?, ?, ?, ?, 0)`,
      args: [
        orderId,
        customerName,
        phone,
        deliveryAddress,
        itemsJson,
        totalAmount,
        totalAmount,
        paymentMethod,
        paymentStatus,
        String(telegramUserId),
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

    // Очищаем корзину пользователя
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
        payment_method: paymentMethod,
        receipt_file_id: receiptFileId || '',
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
  const res = await db.execute({
    sql: `SELECT * FROM orders
          WHERE telegram_user_id = ? OR client_id = ?
          ORDER BY created_at DESC
          LIMIT ?`,
    args: [Number(telegramUserId), String(telegramUserId), Number(limit)],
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

    // При отмене возвращаем остатки в БД (только один раз)
    if (newStatus === 'Отменён' && stockRestored === 0) {
      for (const item of order.items) {
        await tx.execute({
          sql: `UPDATE product_sizes SET stock = stock + ? WHERE product_id = ? AND size = ?`,
          args: [Number(item.quantity), Number(item.product_id), String(item.size)],
        });
      }
      nextStockRestored = 1;
    }

    // Если заказ вернули из «Отменён» в активный статус — снова списываем остатки
    if (currentStatus === 'Отменён' && newStatus !== 'Отменён' && stockRestored === 1) {
      for (const item of order.items) {
        await tx.execute({
          sql: `UPDATE product_sizes SET stock = MAX(0, stock - ?) WHERE product_id = ? AND size = ?`,
          args: [Number(item.quantity), Number(item.product_id), String(item.size)],
        });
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
