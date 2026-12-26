const {
  createOrder,
  listCustomerOrders,
  listAllOrders,
  updateOrderStatus,
  deleteOrder,
  OrderValidationError,
} = require('../../lib/orders');
const { verifyAdminAuthHeader } = require('../../lib/admin-auth');

exports.handler = async (event) => {
  const headers = { 'Content-Type': 'application/json' };
  const method = event.httpMethod;
  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';

  try {
    if (method === 'GET') {
      const clientId = String(event.queryStringParameters?.clientId || '').trim();
      if (clientId) {
        const orders = await listCustomerOrders(clientId);
        return { statusCode: 200, headers, body: JSON.stringify({ ok: true, orders }) };
      }
      const adminUser = await verifyAdminAuthHeader(authHeader);
      if (!adminUser) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Требуется авторизация администратора' }) };
      }
      const orders = await listAllOrders();
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, orders }) };
    }

    if (method === 'POST') {
      let body;
      try {
        body = JSON.parse(event.body || '{}');
      } catch {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Некорректный формат JSON' }) };
      }
      const result = await createOrder(body);
      return { statusCode: 201, headers, body: JSON.stringify(result) };
    }

    if (method === 'PATCH') {
      const adminUser = await verifyAdminAuthHeader(authHeader);
      if (!adminUser) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Требуется авторизация администратора' }) };
      }
      let body;
      try {
        body = JSON.parse(event.body || '{}');
      } catch {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Некорректный формат JSON' }) };
      }
      const order = await updateOrderStatus(body.orderId, body.orderStatus);
      return { statusCode: 200, headers, body: JSON.stringify({ ok: true, order }) };
    }

    if (method === 'DELETE') {
      const adminUser = await verifyAdminAuthHeader(authHeader);
      if (!adminUser) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Требуется авторизация администратора' }) };
      }
      let orderId = String(event.queryStringParameters?.orderId || '').trim();
      if (!orderId && event.body) {
        try {
          const parsed = JSON.parse(event.body);
          orderId = String(parsed?.orderId || '').trim();
        } catch { /* ignore */ }
      }
      const result = await deleteOrder(orderId);
      return { statusCode: 200, headers, body: JSON.stringify(result) };
    }

    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return {
        statusCode: err.statusCode || 400,
        headers,
        body: JSON.stringify({ error: err.message }),
      };
    }
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Ошибка сервера заказов: ' + err.message }),
    };
  }
};
