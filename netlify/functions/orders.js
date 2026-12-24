const { createOrder, OrderValidationError } = require('../../lib/orders');

exports.handler = async (event) => {
  const headers = { 'Content-Type': 'application/json' };

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: 'Method Not Allowed' }),
    };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: 'Некорректный формат JSON' }),
    };
  }

  try {
    const result = await createOrder(body);
    return {
      statusCode: 201,
      headers,
      body: JSON.stringify(result),
    };
  } catch (err) {
    if (err instanceof OrderValidationError) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: err.message }),
      };
    }
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: 'Ошибка сохранения заказа: ' + err.message }),
    };
  }
};
