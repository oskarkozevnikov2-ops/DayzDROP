const PAYMENT_LABELS = {
  card: 'Банковская карта',
  payme: 'Payme',
  click: 'Click',
  cash: 'Наличными / картой курьеру',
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
  if (!token || !chatIds.length) return null;
  return { token, chatIds };
}

async function sendTelegramRequest(token, method, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function broadcastToAdmins(text, photoUrl = '') {
  const cfg = getTelegramConfig();
  if (!cfg) return { sent: false, reason: 'not_configured' };
  const cleanPhoto = /^https?:\/\//i.test(String(photoUrl || '').trim()) ? String(photoUrl).trim() : '';
  await Promise.allSettled(cfg.chatIds.map(async (chatId) => {
    if (cleanPhoto) {
      const ok = await sendTelegramRequest(cfg.token, 'sendPhoto', {
        chat_id: chatId,
        photo: cleanPhoto,
        caption: text.slice(0, 1020),
        parse_mode: 'HTML',
      });
      if (ok) return;
    }
    await sendTelegramRequest(cfg.token, 'sendMessage', {
      chat_id: chatId,
      text: text.slice(0, 4000),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  }));
  return { sent: true };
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
  const payTitle = PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod;

  const msg = [
    `🛍 <b>Новый заказ ${escHtml(order.orderId)}</b>`,
    ``,
    `👤 Клиент: <b>${escHtml(order.name)}</b>`,
    `📞 Телефон: <code>${escHtml(order.phone)}</code>${tgLine}`,
    `📍 Адрес: ${escHtml(order.address)}`,
    `💳 Оплата: ${escHtml(payTitle)} (${escHtml(order.paymentStatus)})`,
    ``,
    `📦 <b>Товары:</b>`,
    itemsLines,
    promoLine,
    `💰 <b>Итого: ${escHtml(fmtPrice(order.total))}</b>`,
  ].filter((line) => line !== null && line !== undefined).join('\n');

  return broadcastToAdmins(msg);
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
  notifyNewOrder,
  notifyFindRequest,
  notifyChatMessage,
};
