const { notifyFindRequest, notifyChatMessage } = require('../lib/telegram');

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  let body;
  try {
    body = await parseJsonBody(req);
  } catch {
    return res.status(400).json({ error: 'Некорректный формат JSON' });
  }

  const type = String(body.type || '').trim();
  if (type === 'find') {
    const out = await notifyFindRequest({
      code: String(body.code || '').slice(0, 24),
      clientName: String(body.clientName || '').slice(0, 80),
      clientContact: String(body.clientContact || '').slice(0, 80),
      comment: String(body.comment || '').slice(0, 400),
      photoUrl: String(body.photoUrl || '').slice(0, 600),
    });
    return res.status(200).json({ ok: true, ...out });
  }

  if (type === 'chat') {
    const out = await notifyChatMessage({
      clientName: String(body.clientName || '').slice(0, 80),
      clientContact: String(body.clientContact || '').slice(0, 80),
      topic: String(body.topic || '').slice(0, 80),
      text: String(body.text || '').slice(0, 800),
      imageUrl: String(body.imageUrl || '').slice(0, 600),
    });
    return res.status(200).json({ ok: true, ...out });
  }

  return res.status(400).json({ error: 'Unknown notification type' });
};
