const PAYMENT_LABELS = {
  uzcard_humo: 'Uzcard / Humo (перевод)',
  visa: 'Visa (перевод)',
  card: 'Uzcard / Humo (перевод)',
  payme: 'Payme',
  click: 'Click',
  cash: 'Наличными / картой курьеру',
};

const ORDER_STATUS_LABELS = {
  new: '🆕 Новый',
  processing: '📦 В обработке',
  shipped: '🚚 У курьера',
  delivered: '✅ Доставлен',
  cancelled: '❌ Отменён',
};

const PRICE_FMT = new Intl.NumberFormat('ru-RU');
const fmtPrice = (n) => `${PRICE_FMT.format(Number(n) || 0)} сум`;
const escHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

function getTelegramConfig() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChats = String(process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  const chatIds = rawChats.split(/[\s,;]+/).map((c) => c.trim()).filter(Boolean);
  if (!token) return null;
  return { token, chatIds };
}

function getWebAppUrl() {
  return String(process.env.WEBAPP_URL || process.env.SITE_URL || '').trim().replace(/\/$/, '');
}

async function sendTelegramRequest(token, method, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && data.ok !== false), description: data.description || '' };
  } catch (err) {
    return { ok: false, description: err?.message || 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

async function sendToTelegramUser(chatId, text, { photoUrl = '', replyMarkup = null } = {}) {
  const cfg = getTelegramConfig();
  if (!cfg || !chatId) return { ok: false, reason: 'not_configured' };
  const cleanPhoto = /^https?:\/\//i.test(String(photoUrl || '').trim()) ? String(photoUrl).trim() : '';

  if (cleanPhoto) {
    const payload = {
      chat_id: chatId,
      photo: cleanPhoto,
      caption: text.slice(0, 1020),
      parse_mode: 'HTML',
    };
    if (replyMarkup) payload.reply_markup = replyMarkup;
    const res = await sendTelegramRequest(cfg.token, 'sendPhoto', payload);
    if (res.ok) return res;
  }

  const payload = {
    chat_id: chatId,
    text: text.slice(0, 4000),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return sendTelegramRequest(cfg.token, 'sendMessage', payload);
}

async function broadcastToAdmins(text, photoUrl = '') {
  const cfg = getTelegramConfig();
  if (!cfg || !cfg.chatIds.length) return { sent: false, reason: 'not_configured' };
  await Promise.allSettled(cfg.chatIds.map((chatId) => sendToTelegramUser(chatId, text, { photoUrl })));
  return { sent: true };
}

function buildProductReplyMarkup(productId) {
  const webAppUrl = getWebAppUrl();
  if (!webAppUrl || !productId) return null;
  const url = `${webAppUrl}/?product=${encodeURIComponent(productId)}`;
  return {
    inline_keyboard: [[
      { text: '🛍 Открыть товар в DayzDrop', url },
    ]],
  };
}

async function notifyNewOrder(order) {
  const itemsLines = (Array.isArray(order.items) ? order.items : []).map((it, i) => {
    const b = String(it.brand || '').trim();
    const t = String(it.title || '').trim();
    const title = !b ? (t || 'Товар') : (!t ? b : (t.toLowerCase().includes(b.toLowerCase()) ? t : `${b} • ${t}`));
    const meta = [it.color ? `цвет: ${it.color}` : '', it.size ? `размер: ${it.size}` : ''].filter(Boolean).join(', ');
    return `${i + 1}. <b>${escHtml(title)}</b>${meta ? ` (${escHtml(meta)})` : ''} × ${it.qty} — ${escHtml(fmtPrice(it.price * it.qty))}`;
  }).join('\n');

  const tgLine = order.telegramUsername ? `\n✈️ Telegram: @${escHtml(order.telegramUsername.replace(/^@/, ''))}` : '';
  const promoLine = order.promoCode ? `\n🏷 Промокод: <code>${escHtml(order.promoCode)}</code> (−${escHtml(fmtPrice(order.discount))})` : '';
  const bonusLine = Number(order.bonusUsed) > 0 ? `\n💎 Бонусы CLUB: −${escHtml(fmtPrice(order.bonusUsed))}` : '';
  const deliveryTitle = order.deliveryMethod === 'express'
    ? 'Экспресс-доставка (до 10 раб. дней, индивидуально)'
    : 'Обычная доставка (10–18 раб. дней)';
  const payTitle = PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod;
  const receiptLine = order.receiptUrl ? `\n🧾 Чек: прикреплён` : '';

  const msg = [
    `🛍 <b>Новый заказ ${escHtml(order.orderId)}</b>`,
    ``,
    `👤 Клиент: <b>${escHtml(order.name)}</b>`,
    `📞 Телефон: <code>${escHtml(order.phone)}</code>${tgLine}`,
    `📍 Адрес: ${escHtml(order.address)}`,
    `🚚 Доставка: ${escHtml(deliveryTitle)}`,
    `💳 Оплата: ${escHtml(payTitle)} — <b>${escHtml(order.paymentStatus)}</b>${receiptLine}`,
    ``,
    `📦 <b>Товары:</b>`,
    itemsLines,
    promoLine,
    bonusLine,
    `💰 <b>Итого: ${escHtml(fmtPrice(order.total))}</b>`,
  ].filter(Boolean).join('\n');

  return broadcastToAdmins(msg, order.receiptUrl || '');
}

async function notifyReceiptUploaded(order) {
  const payTitle = PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod;
  const msg = [
    `🧾 <b>Получен чек по заказу ${escHtml(order.id)}</b>`,
    `👤 Клиент: <b>${escHtml(order.customerName)}</b> (<code>${escHtml(order.customerPhone)}</code>)`,
    `💳 Способ: ${escHtml(payTitle)}`,
    `💰 Сумма: <b>${escHtml(fmtPrice(order.total))}</b>`,
    `⏳ Статус оплаты: <b>Ожидает подтверждения</b>`,
    ``,
    `Проверьте перевод в админ-панели и подтвердите или отклоните оплату.`,
  ].join('\n');
  return broadcastToAdmins(msg, order.receiptUrl || '');
}

async function notifyCustomerOrderUpdate(order, { kind = 'order_status', note = '' } = {}) {
  const chatId = String(order.telegramId || '').trim();
  if (!chatId) return { ok: false, reason: 'no_telegram_id' };

  if (kind === 'payment_paid') {
    const msg = [
      `✅ <b>Оплата по заказу ${escHtml(order.id)} подтверждена!</b>`,
      `💰 Сумма: <b>${escHtml(fmtPrice(order.total))}</b>`,
      `📦 Мы уже начали подготовку вашего заказа.`,
    ].join('\n');
    return sendToTelegramUser(chatId, msg);
  }

  if (kind === 'payment_rejected') {
    const msg = [
      `❌ <b>Оплата по заказу ${escHtml(order.id)} отклонена</b>`,
      note ? `📝 Причина: ${escHtml(note)}` : `К сожалению, перевод не найден или чек не соответствует сумме.`,
      `Вы можете прикрепить новый чек в разделе «Мои заказы» или написать нам в чат поддержки.`,
    ].join('\n');
    return sendToTelegramUser(chatId, msg);
  }

  const stLabel = ORDER_STATUS_LABELS[order.orderStatus] || order.orderStatus;
  const msg = [
    `📦 <b>Обновление по заказу ${escHtml(order.id)}</b>`,
    `Статус: <b>${escHtml(stLabel)}</b>`,
    order.paymentStatus ? `Оплата: ${escHtml(order.paymentStatus)}` : '',
    `💰 Сумма: ${escHtml(fmtPrice(order.total))}`,
  ].filter(Boolean).join('\n');
  return sendToTelegramUser(chatId, msg);
}

async function notifyFindRequest({ code, clientName, clientContact, comment, photoUrl }) {
  const msg = [
    `📸 <b>Новый запрос по фото #${escHtml(code || '')}</b>`,
    `👤 Клиент: <b>${escHtml(clientName || 'Клиент')}</b>`,
    clientContact ? `📱 Контакт: <code>${escHtml(clientContact)}</code>` : '',
    comment ? `💬 Комментарий: ${escHtml(comment)}` : '',
  ].filter(Boolean).join('\n');
  return broadcastToAdmins(msg, photoUrl);
}

async function notifyChatMessage({ clientName, clientContact, topic, text, imageUrl }) {
  const msg = [
    `💬 <b>Сообщение в чат DAYZDROP</b>`,
    topic ? `📌 Тема: <b>${escHtml(topic)}</b>` : '',
    `👤 Клиент: <b>${escHtml(clientName || 'Клиент')}</b>${clientContact ? ` (<code>${escHtml(clientContact)}</code>)` : ''}`,
    text ? `\n${escHtml(text)}` : '',
  ].filter(Boolean).join('\n');
  return broadcastToAdmins(msg, imageUrl);
}

module.exports = {
  PAYMENT_LABELS,
  ORDER_STATUS_LABELS,
  fmtPrice,
  escHtml,
  getTelegramConfig,
  sendToTelegramUser,
  buildProductReplyMarkup,
  notifyNewOrder,
  notifyReceiptUploaded,
  notifyCustomerOrderUpdate,
  notifyFindRequest,
  notifyChatMessage,
};
