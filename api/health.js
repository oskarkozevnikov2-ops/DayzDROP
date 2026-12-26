const { getDb, ensureSchema } = require('../lib/db');

module.exports = async (_req, res) => {
  try {
    await ensureSchema();
    await getDb().execute('SELECT 1');
    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
