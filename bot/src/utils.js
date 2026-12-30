import { config } from './config.js';

export const ORDER_STATUSES = [
  { key: 'processing', value: 'В обработке', label: '🔄 В обработке', emoji: '🔄' },
  { key: 'shipped', value: 'У курьера', label: '🚚 У курьера', emoji: '🚚' },
  { key: 'delivered', value: 'Доставлен', label: '✅ Доставлен', emoji: '✅' },
  { key: 'cancelled', value: 'Отменён', label: '❌ Отменён', emoji: '❌' },
];

export const STATUS_BY_KEY = Object.fromEntries(ORDER_STATUSES.map((s) => [s.key, s]));
// Обратная совместимость со старыми кнопками, где ключ был 'courier'
STATUS_BY_KEY.courier = STATUS_BY_KEY.shipped;

export const STATUS_EMOJI = {
  Новый: '🆕',
  'В обработке': '🔄',
  'У курьера': '🚚',
  Доставлен: '✅',
  Отменён: '❌',
};

export const CATEGORY_EMOJI = {
  Кроссовки: '👟',
  Одежда: '🖤',
  Аксессуары: '🕶',
};

export function getCategoryLabel(category, count) {
  const emoji = CATEGORY_EMOJI[category] || '✦';
  return count !== undefined ? `${emoji} ${category} · ${count}` : `${emoji} ${category}`;
}

export function stepProgress(current, total = 6) {
  const filled = '●'.repeat(Math.max(0, current));
  const empty = '○'.repeat(Math.max(0, total - current));
  return `${filled}${empty}  Шаг ${current} из ${total}`;
}

export function formatPrice(amount) {
  const num = Number(amount || 0);
  const formatted = num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${formatted} ${config.currency}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function truncate(str, max = 22) {
  const s = String(str ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function formatProductMetaLines(description) {
  if (!description) return { mainText: '', metaLines: [] };

  const rawLines = String(description)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const mainLines = [];
  const metaLines = [];

  for (const line of rawLines) {
    if (line.startsWith('Цвет:')) {
      metaLines.push(`🎨 <b>Цвет:</b> ${escapeHtml(line.replace('Цвет:', '').trim())}`);
    } else if (line.startsWith('Материал:')) {
      metaLines.push(`🧵 <b>Материал:</b> ${escapeHtml(line.replace('Материал:', '').trim())}`);
    } else if (line.startsWith('Сезон:')) {
      metaLines.push(`🗓 <b>Сезон:</b> ${escapeHtml(line.replace('Сезон:', '').trim())}`);
    } else if (line.startsWith('Статус:') && line.toLowerCase().includes('предзаказ')) {
      metaLines.push(`⏳ <b>Статус:</b> <i>Под заказ (предзаказ)</i>`);
    } else if (line.startsWith('Статус:')) {
      metaLines.push(`📌 <b>Статус:</b> ${escapeHtml(line.replace('Статус:', '').trim())}`);
    } else {
      mainLines.push(escapeHtml(line));
    }
  }

  return {
    mainText: mainLines.join('\n'),
    metaLines,
  };
}

export function formatProductCaption(product, index, total, photoIndex = 0) {
  const availableSizes = product.sizes.filter((s) => s.stock > 0);
  const sizesText =
    availableSizes.length > 0
      ? availableSizes.map((s) => `<code>${escapeHtml(s.size)}</code>`).join('  ')
      : '<i>Распродано</i>';

  const catEmoji = CATEGORY_EMOJI[product.category] || '✦';
  const { mainText, metaLines } = formatProductMetaLines(product.description);
  const isPreorder = String(product.description || '').toLowerCase().includes('предзаказ');
  const photosCount = Array.isArray(product.images) ? product.images.length : 0;

  let priceLine = `💎 <b>${formatPrice(product.price)}</b>`;
  if (product.old_price && product.old_price > product.price) {
    const pct = Math.round(((product.old_price - product.price) / product.old_price) * 100);
    priceLine = `💎 <b>${formatPrice(product.price)}</b>  <s>${formatPrice(product.old_price)}</s>  <code>−${pct}%</code>`;
  }
  if (isPreorder) {
    priceLine += '   ·   <i>⏳ Под заказ</i>';
  }

  const lines = [
    `<b>✦ ${escapeHtml(product.name)}</b>`,
    `<i>${catEmoji} ${escapeHtml(product.category)}</i>  ·  <code>${index + 1}/${total}</code>${
      photosCount > 1 ? `  ·  📷 <code>${photoIndex + 1}/${photosCount}</code>` : ''
    }`,
    '',
    priceLine,
  ];

  if (mainText) {
    lines.push('', `<blockquote>${mainText}</blockquote>`);
  }

  if (metaLines.length > 0) {
    lines.push('', ...metaLines);
  }

  lines.push('', `📏 <b>Размеры:</b>  ${sizesText}`);

  if (availableSizes.length > 0) {
    lines.push('<i>Нажмите на размер ниже, чтобы добавить в корзину 👇</i>');
  }

  // Telegram ограничивает caption для фото 1024 символами
  const caption = lines.join('\n');
  return caption.length > 1020 ? `${caption.slice(0, 1017)}...` : caption;
}

export function formatCartText(cart) {
  if (!cart.items.length) {
    return [
      '<b>🛍 Ваша корзина пуста</b>',
      '',
      '<blockquote>Выберите кроссовки, одежду или аксессуары в каталоге — все выбранные позиции появятся здесь.</blockquote>',
    ].join('\n');
  }

  const lines = ['<b>🛍 ВАША КОРЗИНА · DAYZ DROP</b>', ''];
  cart.items.forEach((item, idx) => {
    lines.push(
      `<b>${idx + 1}. ${escapeHtml(item.name)}</b>\n` +
        `   Размер: <code>${escapeHtml(item.size)}</code>  ·  ${item.quantity} × ${formatPrice(item.price)} = <b>${formatPrice(item.lineTotal)}</b>`
    );
    if (idx < cart.items.length - 1) lines.push('');
  });

  lines.push(
    '',
    `<blockquote>📦 Позиций: <b>${cart.totalCount} шт.</b>\n💎 Итого к оплате: <b>${formatPrice(cart.totalAmount)}</b></blockquote>`,
    '<i>💡 Промокод на скидку можно ввести на шаге оформления заказа.</i>'
  );
  return lines.join('\n');
}

export function formatOrderSummary(order) {
  const statusEmoji = STATUS_EMOJI[order.status] || '📦';
  const itemsText = (order.items || [])
    .map(
      (i, idx) =>
        `${idx + 1}. ${escapeHtml(i.product_name)} (<code>${escapeHtml(i.size)}</code>) × ${i.quantity} — <b>${formatPrice(
          i.unit_price * i.quantity
        )}</b>`
    )
    .join('\n');

  const lines = [
    `<b>Заказ ${escapeHtml(order.order_number)}</b>`,
    `Статус: ${statusEmoji} <b>${escapeHtml(order.status)}</b>`,
    order.payment_status_label ? `Оплата: <b>${escapeHtml(order.payment_status_label)}</b>` : '',
    '━━━━━━━━━━━━━━━━',
    `👤 <b>Покупатель:</b> ${escapeHtml(order.customer_name)}${
      order.telegram_username ? ` (@${escapeHtml(order.telegram_username)})` : ''
    }`,
    `📞 <b>Телефон:</b> <code>${escapeHtml(order.phone)}</code>`,
    order.delivery_type ? `🚚 <b>Доставка:</b> ${escapeHtml(order.delivery_type)}` : '',
    `📍 <b>Адрес:</b> ${escapeHtml(order.address)}`,
    `💳 <b>Способ оплаты:</b> ${escapeHtml(order.payment_method)}`,
    order.receipt_file_id || order.receipt_url ? '🧾 <b>Чек:</b> прикреплён ✅' : '',
    '',
    '<b>Состав заказа:</b>',
    itemsText || '—',
    order.promo_code
      ? `\n🏷 <b>Промокод:</b> <code>${escapeHtml(order.promo_code)}</code> (−${formatPrice(order.discount)})`
      : '',
    Number(order.bonus_used) > 0
      ? `💎 <b>Бонусы CLUB:</b> −${formatPrice(order.bonus_used)}`
      : '',
    '',
    '━━━━━━━━━━━━━━━━',
    `💰 <b>Итого: ${formatPrice(order.total_amount)}</b>`,
  ].filter(Boolean);

  return lines.join('\n');
}

export function formatUserOrderCard(order) {
  const statusEmoji = STATUS_EMOJI[order.status] || '📦';
  const itemsText = (order.items || [])
    .map((i) => `  • ${escapeHtml(i.product_name)} (<code>${escapeHtml(i.size)}</code>) × ${i.quantity}`)
    .join('\n');

  const dateText = order.created_at ? String(order.created_at).slice(0, 16).replace('T', ' ') : '';

  return [
    `<b>${escapeHtml(order.order_number)}</b>${dateText ? `  ·  <i>${escapeHtml(dateText)}</i>` : ''}`,
    `Статус: ${statusEmoji} <b>${escapeHtml(order.status)}</b>`,
    order.payment_status_label ? `Оплата: <i>${escapeHtml(order.payment_status_label)}</i>` : '',
    itemsText,
    `Сумма: <b>${formatPrice(order.total_amount)}</b>`,
  ]
    .filter(Boolean)
    .join('\n');
}
