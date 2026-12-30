import { InlineKeyboard, Keyboard } from 'grammy';
import { config } from './config.js';
import { getCategoryLabel, ORDER_STATUSES, truncate } from './utils.js';

export const MENU_BUTTONS = {
  MINI_APP: '⚡ Открыть витрину · Mini App',
  CATALOG: '🖤 Каталог',
  CART: '🛍 Корзина',
  SEARCH: '🔎 Поиск',
  ORDERS: '🧾 Мои заказы',
  SUPPORT: '📸 Поиск по фото',
  INFO: '✨ Доставка и оплата',
};

// Поддержка старых подписей кнопок у пользователей до обновления меню
export const LEGACY_MENU_BUTTONS = {
  CATALOG: '👟 Каталог',
  CART: '🛒 Корзина',
  SEARCH: '🔍 Поиск',
  ORDERS: '📦 Мои заказы',
  SUPPORT: '💬 Поддержка / Поиск по фото',
  INFO: 'ℹ️ Доставка и оплата',
};

export const MENU_MATCHERS = {
  CATALOG: [MENU_BUTTONS.CATALOG, LEGACY_MENU_BUTTONS.CATALOG],
  CART: [MENU_BUTTONS.CART, LEGACY_MENU_BUTTONS.CART],
  SEARCH: [MENU_BUTTONS.SEARCH, LEGACY_MENU_BUTTONS.SEARCH],
  ORDERS: [MENU_BUTTONS.ORDERS, LEGACY_MENU_BUTTONS.ORDERS],
  SUPPORT: [MENU_BUTTONS.SUPPORT, LEGACY_MENU_BUTTONS.SUPPORT],
  INFO: [MENU_BUTTONS.INFO, LEGACY_MENU_BUTTONS.INFO],
};

export const ALL_MENU_TEXTS = new Set([
  ...Object.values(MENU_BUTTONS),
  ...Object.values(LEGACY_MENU_BUTTONS),
]);

export function entryChoiceKeyboard(webAppUrl = config.webAppUrl) {
  const kb = new InlineKeyboard();
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    kb.webApp('⚡ Открыть магазин · Mini App', webAppUrl).row();
  } else {
    kb.text('⚡ Открыть магазин · Mini App', 'entry:miniapp_unset').row();
  }
  kb.text('🖤 Открыть каталог в боте', 'entry:bot')
    .row()
    .text('📸 Найти по фото', 'support:start')
    .text('✨ Доставка и оплата', 'info:open');
  return kb;
}

export function mainMenuKeyboard(webAppUrl = config.webAppUrl) {
  const kb = new Keyboard();
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    kb.webApp(MENU_BUTTONS.MINI_APP, webAppUrl).row();
  }
  kb.text(MENU_BUTTONS.CATALOG)
    .text(MENU_BUTTONS.CART)
    .row()
    .text(MENU_BUTTONS.SEARCH)
    .text(MENU_BUTTONS.ORDERS)
    .row()
    .text(MENU_BUTTONS.SUPPORT)
    .text(MENU_BUTTONS.INFO)
    .resized()
    .persistent();

  if (typeof kb.placeholder === 'function') {
    kb.placeholder('DAYZ DROP · Выберите раздел меню');
  }
  return kb;
}

export function categoriesKeyboard(categories, counts = {}, webAppUrl = config.webAppUrl) {
  const kb = new InlineKeyboard();
  const totalAll = Object.values(counts).reduce((sum, n) => sum + Number(n || 0), 0);
  const allLabel = totalAll > 0 ? `🔥 Все дропы · ${totalAll}` : '🔥 Все дропы';

  // Строим идеально симметричную сетку 2×2, если категорий нечётное число (например, 3 + "Все дропы" = 4 плитки)
  const tiles = categories.map((cat) => ({
    label: getCategoryLabel(cat, counts[cat]),
    data: `cat:${cat}`,
  }));

  if (tiles.length % 2 === 1) {
    tiles.push({ label: allLabel, data: 'cat:ALL' });
    tiles.forEach((tile, idx) => {
      kb.text(tile.label, tile.data);
      if (idx % 2 === 1) kb.row();
    });
  } else {
    tiles.forEach((tile, idx) => {
      kb.text(tile.label, tile.data);
      if (idx % 2 === 1) kb.row();
    });
    kb.text(allLabel, 'cat:ALL').row();
  }

  kb.text('🔎 Быстрый поиск', 'search:start')
    .text('📸 Поиск по фото', 'support:start')
    .row();

  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    kb.webApp('⚡ Открыть интерактивную витрину · Mini App', webAppUrl);
  }
  return kb;
}

export function productCarouselKeyboard(product, category, index, total, photoIndex = 0) {
  const kb = new InlineKeyboard();
  const availableSizes = product.sizes.filter((s) => s.stock > 0);
  const safeCat = category || 'ALL';

  // Кнопки размеров в наличии (до 4 в ряд, с понятным знаком "+")
  availableSizes.forEach((s, idx) => {
    kb.text(`＋ ${s.size}`, `add:${product.id}:${s.size}`);
    if ((idx + 1) % 4 === 0 && idx + 1 < availableSizes.length) kb.row();
  });
  if (availableSizes.length > 0) kb.row();

  // Удобное листание фото в обе стороны (если у товара несколько ракурсов)
  const photosCount = Array.isArray(product.images) ? product.images.length : 0;
  if (photosCount === 2) {
    const nextPhoto = (photoIndex + 1) % photosCount;
    kb.text(`🖼 Ракурс ${photoIndex + 1}/${photosCount} · Другое фото ▸`, `pic:${safeCat}:${index}:${nextPhoto}`).row();
  } else if (photosCount > 2) {
    const prevPhoto = (photoIndex - 1 + photosCount) % photosCount;
    const nextPhoto = (photoIndex + 1) % photosCount;
    kb.text('◂ Фото', `pic:${safeCat}:${index}:${prevPhoto}`)
      .text(`📷 ${photoIndex + 1} / ${photosCount}`, 'noop')
      .text('Фото ▸', `pic:${safeCat}:${index}:${nextPhoto}`)
      .row();
  }

  // Навигация карусели товаров
  if (total > 1) {
    const prevIdx = (index - 1 + total) % total;
    const nextIdx = (index + 1) % total;
    kb.text('◂ Пред.', `nav:${safeCat}:${prevIdx}`)
      .text(`✦ ${index + 1} из ${total}`, 'noop')
      .text('След. ▸', `nav:${safeCat}:${nextIdx}`)
      .row();
  }

  kb.text('⊞ Разделы', 'cat_menu').text('🛍 Корзина', 'cart:open');
  return kb;
}

export function cartKeyboard(cart) {
  const kb = new InlineKeyboard();
  if (!cart.items.length) {
    kb.text('🖤 Перейти в каталог', 'cat_menu');
    return kb;
  }

  cart.items.forEach((item, idx) => {
    kb.text(`${idx + 1}. ${truncate(item.name, 20)} · ${item.size}`, 'noop').row();
    kb.text('−', `cart:dec:${item.id}`)
      .text(`${item.quantity} шт.`, 'noop')
      .text('＋', `cart:inc:${item.id}`)
      .text('✕', `cart:del:${item.id}`)
      .row();
  });

  kb.text('⚡ Оформить заказ', 'checkout:start')
    .row()
    .text('🖤 Добавить ещё', 'cat_menu')
    .text('🗑 Очистить', 'cart:clear');
  return kb;
}

export function adminOrderStatusKeyboard(orderId, currentStatus, paymentStatus = '') {
  const kb = new InlineKeyboard();
  ORDER_STATUSES.forEach((st, idx) => {
    const prefix = st.value === currentStatus ? '• ' : '';
    kb.text(`${prefix}${st.label}`, `adm_st:${orderId}:${st.key}`);
    if (idx % 2 === 1) kb.row();
  });

  if (paymentStatus === 'pending_verification' || paymentStatus === 'pending_payment') {
    kb.row()
      .text('💚 Оплата подтверждена', `adm_pay:${orderId}:paid`)
      .text('🚫 Отклонить оплату', `adm_pay:${orderId}:rejected`);
  }

  return kb;
}

export function adminPanelKeyboard() {
  return new InlineKeyboard()
    .text('📊 Статистика', 'adm:stats')
    .text('📦 Заказы', 'adm:orders')
    .row()
    .text('➕ Новый товар', 'adm:new_product')
    .text('🔄 Синхр. Supabase', 'adm:sync')
    .row()
    .text('📢 Рассылка', 'adm:broadcast');
}

export function cancelReplyKeyboard() {
  return new Keyboard().text('❌ Отмена').resized().oneTime();
}
