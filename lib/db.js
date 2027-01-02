const path = require('path');
const { createClient } = require('@libsql/client/web');

let client = null;
let schemaReady = null;

function createLocalSqliteWrapper(filePath) {
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(filePath);
  return {
    async execute(input) {
      const sql = typeof input === 'string' ? input : input.sql;
      const args = typeof input === 'string' ? [] : (input.args || []);
      const stmt = sqlite.prepare(sql);
      const trimmed = sql.trim().toUpperCase();
      if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA')) {
        return { rows: stmt.all(...args), rowsAffected: 0 };
      }
      const info = stmt.run(...args);
      return { rows: [], rowsAffected: Number(info?.changes) || 0 };
    },
  };
}

function getDb() {
  if (client) return client;
  const url = (process.env.TURSO_DATABASE_URL || '').trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim() || undefined;
  if (url) {
    const raw = createClient({ url, authToken });
    // libSQL web-клиент требует массив args даже для запросов без параметров
    client = {
      execute(input) {
        if (typeof input === 'string') return raw.execute(input);
        return raw.execute({ ...input, args: input.args || [] });
      },
    };
  } else {
    client = createLocalSqliteWrapper(path.join(__dirname, '..', 'local.db'));
  }
  return client;
}

const SCHEMA_STATEMENTS = [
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
    payment_status TEXT NOT NULL,
    order_status TEXT NOT NULL DEFAULT 'new',
    delivery_method TEXT NOT NULL DEFAULT 'standard',
    bonus_used REAL NOT NULL DEFAULT 0,
    client_id TEXT NOT NULL DEFAULT '',
    telegram_id TEXT NOT NULL DEFAULT '',
    telegram_username TEXT NOT NULL DEFAULT '',
    receipt_url TEXT NOT NULL DEFAULT '',
    payment_note TEXT NOT NULL DEFAULT '',
    card_last4 TEXT NOT NULL DEFAULT '',
    wallet_phone TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS order_counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS store_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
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
  `CREATE TABLE IF NOT EXISTS user_favorites (
    client_id TEXT NOT NULL,
    telegram_id TEXT NOT NULL DEFAULT '',
    product_id TEXT NOT NULL,
    product_title TEXT NOT NULL DEFAULT '',
    last_price REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (client_id, product_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_favorites_product ON user_favorites (product_id)`,
  `CREATE TABLE IF NOT EXISTS broadcast_logs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'broadcast',
    title TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL,
    photo_url TEXT NOT NULL DEFAULT '',
    product_id TEXT NOT NULL DEFAULT '',
    total_targets INTEGER NOT NULL DEFAULT 0,
    sent_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS club_wallets (
    client_id TEXT PRIMARY KEY,
    telegram_id TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    balance REAL NOT NULL DEFAULT 0,
    total_earned REAL NOT NULL DEFAULT 0,
    total_spent REAL NOT NULL DEFAULT 0,
    ref_code TEXT NOT NULL DEFAULT '',
    referred_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS bonus_transactions (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    telegram_id TEXT NOT NULL DEFAULT '',
    amount REAL NOT NULL,
    kind TEXT NOT NULL DEFAULT 'earn',
    reason TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    bot_notified INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bonus_tx_client ON bonus_transactions (client_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS promo_codes (
    code TEXT PRIMARY KEY,
    discount_type TEXT NOT NULL DEFAULT 'percent',
    discount_value REAL NOT NULL DEFAULT 10,
    target_client_id TEXT NOT NULL DEFAULT '',
    target_telegram_id TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL DEFAULT '',
    max_uses INTEGER NOT NULL DEFAULT 0,
    used_count INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE TABLE IF NOT EXISTS promo_usages (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    client_id TEXT NOT NULL,
    telegram_id TEXT NOT NULL DEFAULT '',
    order_id TEXT NOT NULL DEFAULT '',
    discount_amount REAL NOT NULL DEFAULT 0,
    used_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_promo_usages_client ON promo_usages (client_id, used_at DESC)`,
  `CREATE TABLE IF NOT EXISTS referrals (
    id TEXT PRIMARY KEY,
    referrer_client_id TEXT NOT NULL,
    referrer_telegram_id TEXT NOT NULL DEFAULT '',
    friend_client_id TEXT NOT NULL UNIQUE,
    friend_telegram_id TEXT NOT NULL DEFAULT '',
    friend_name TEXT NOT NULL DEFAULT '',
    ref_code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'registered',
    friend_bonus REAL NOT NULL DEFAULT 0,
    referrer_bonus REAL NOT NULL DEFAULT 0,
    order_id TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    rewarded_at TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_client_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS abandoned_carts (
    client_id TEXT PRIMARY KEY,
    telegram_id TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    customer_name TEXT NOT NULL DEFAULT '',
    items TEXT NOT NULL DEFAULT '[]',
    item_count INTEGER NOT NULL DEFAULT 0,
    subtotal REAL NOT NULL DEFAULT 0,
    reminded INTEGER NOT NULL DEFAULT 0,
    reminded_at TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_abandoned_carts_active ON abandoned_carts (item_count, reminded, updated_at)`,
];

const MIGRATION_STATEMENTS = [
  `ALTER TABLE orders ADD COLUMN order_status TEXT NOT NULL DEFAULT 'new'`,
  `ALTER TABLE orders ADD COLUMN client_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN telegram_username TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN telegram_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN receipt_url TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN payment_note TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN delivery_method TEXT NOT NULL DEFAULT 'standard'`,
  `ALTER TABLE orders ADD COLUMN bonus_used REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE orders ADD COLUMN admin_message_id INTEGER`,
  `ALTER TABLE orders ADD COLUMN admin_chat_id TEXT`,
  `ALTER TABLE club_wallets ADD COLUMN ref_code TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE club_wallets ADD COLUMN referred_by TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE bonus_transactions ADD COLUMN bot_notified INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE promo_usages ADD COLUMN telegram_id TEXT NOT NULL DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_club_wallets_ref_code ON club_wallets (ref_code)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_client_id ON orders (client_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders (payment_status)`,
];

async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const db = getDb();
      for (const sql of SCHEMA_STATEMENTS) {
        await db.execute(sql);
      }
      for (const sql of MIGRATION_STATEMENTS) {
        try {
          await db.execute(sql);
        } catch (err) {
          if (!/duplicate column|already exists/i.test(String(err && err.message || ''))) {
            throw err;
          }
        }
      }
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

module.exports = {
  getDb,
  ensureSchema,
};
