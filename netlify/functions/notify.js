const { notifyFindRequest, notifyChatMessage } = require('../../lib/telegram');

exports.handler = async (event) => {
  const headers = { 'Content-Type': 'application/json' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Некорректный формат JSON' }) };
  }

  const type = String(body.type || '').trim();
  if (type === 'find') {
    const res = await notifyFindRequest({
      code: String(body.code || '').slice(0, 24),
      clientName: String(body.clientName || '').slice(0, 80),
      clientContact: String(body.clientContact || '').slice(0, 80),
      comment: String(body.comment || '').slice(0, 400),
      photoUrl: String(body.photoUrl || '').slice(0, 600),
    });
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, ...res }) };
  }

  if (type === 'chat') {
    const res = await notifyChatMessage({
      clientName: String(body.clientName || '').slice(0, 80),
      clientContact: String(body.clientContact || '').slice(0, 80),
      topic: String(body.topic || '').slice(0, 80),
      text: String(body.text || '').slice(0, 800),
      imageUrl: String(body.imageUrl || '').slice(0, 600),
    });
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, ...res }) };
  }

  return { statusCode: 400, headers, body: JSON.stringify({ error: 'Unknown notification type' }) };
};
