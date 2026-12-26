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
        return { rows: stmt.all(...args) };
      }
      stmt.run(...args);
      return { rows: [] };
    },
  };
}

function getDb() {
  if (client) return client;
  const url = (process.env.TURSO_DATABASE_URL || '').trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim() || undefined;
  if (url) {
    client = createClient({ url, authToken });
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
    client_id TEXT NOT NULL DEFAULT '',
    telegram_username TEXT NOT NULL DEFAULT '',
    card_last4 TEXT NOT NULL DEFAULT '',
    wallet_phone TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders (created_at DESC)`,
];

const MIGRATION_STATEMENTS = [
  `ALTER TABLE orders ADD COLUMN order_status TEXT NOT NULL DEFAULT 'new'`,
  `ALTER TABLE orders ADD COLUMN client_id TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE orders ADD COLUMN telegram_username TEXT NOT NULL DEFAULT ''`,
  `CREATE INDEX IF NOT EXISTS idx_orders_client_id ON orders (client_id)`,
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
