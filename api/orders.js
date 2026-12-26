const {
  createOrder,
  listCustomerOrders,
  listAllOrders,
  updateOrderStatus,
  deleteOrder,
  OrderValidationError,
} = require('../lib/orders');
const { verifyAdminAuthHeader } = require('../lib/admin-auth');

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
  const method = req.method;
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';

  try {
    if (method === 'GET') {
      const clientId = String(req.query?.clientId || '').trim();
      if (clientId) {
        const orders = await listCustomerOrders(clientId);
        return res.status(200).json({ ok: true, orders });
      }
      const adminUser = await verifyAdminAuthHeader(authHeader);
      if (!adminUser) {
        return res.status(401).json({ error: 'Требуется авторизация администратора' });
      }
      const orders = await listAllOrders();
      return res.status(200).json({ ok: true, orders });
    }

    if (method === 'POST') {
      let body;
      try {
        body = await parseJsonBody(req);
      } catch {
        return res.status(400).json({ error: 'Некорректный формат JSON' });
      }
      const result = await createOrder(body);
      return res.status(201).json(result);
    }

    if (method === 'PATCH') {
      const adminUser = await verifyAdminAuthHeader(authHeader);
      if (!adminUser) {
        return res.status(401).json({ error: 'Требуется авторизация администратора' });
      }
      let body;
      try {
        body = await parseJsonBody(req);
      } catch {
        return res.status(400).json({ error: 'Некорректный формат JSON' });
      }
      const order = await updateOrderStatus(body.orderId, body.orderStatus);
      return res.status(200).json({ ok: true, order });
    }

    if (method === 'DELETE') {
      const adminUser = await verifyAdminAuthHeader(authHeader);
      if (!adminUser) {
        return res.status(401).json({ error: 'Требуется авторизация администратора' });
      }
      let orderId = String(req.query?.orderId || '').trim();
      if (!orderId) {
        try {
          const body = await parseJsonBody(req);
          orderId = String(body?.orderId || '').trim();
        } catch { /* ignore */ }
      }
      const result = await deleteOrder(orderId);
      return res.status(200).json(result);
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    return res.status(500).json({ error: 'Ошибка сервера заказов: ' + err.message });
  }
};
