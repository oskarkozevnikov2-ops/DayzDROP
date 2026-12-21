const { getDb, ensureSchema } = require('../../lib/db');

exports.handler = async () => {
  const headers = { 'Content-Type': 'application/json' };
  try {
    await ensureSchema();
    await getDb().execute('SELECT 1');
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
  } catch (err) {
    return { statusCode: 500, headers, body: JSON.stringify({ ok: false, error: err.message }) };
  }
};
