import { InlineKeyboard, Keyboard } from 'grammy';
import { getCategoryLabel, ORDER_STATUSES, truncate } from './utils.js';

export const MENU_BUTTONS = {
  CATALOG: '👟 Каталог',
  CART: '🛒 Корзина',
  SEARCH: '🔍 Поиск',
  ORDERS: '📦 Мои заказы',
  SUPPORT: '💬 Поддержка / Поиск по фото',
  INFO: 'ℹ️ Доставка и оплата',
};

export const ALL_MENU_TEXTS = new Set(Object.values(MENU_BUTTONS));

export function entryChoiceKeyboard(webAppUrl) {
  const kb = new InlineKeyboard();
  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    kb.webApp('📱 Открыть Mini App', webAppUrl).row();
  } else {
    kb.text('📱 Открыть Mini App', 'entry:miniapp_unset').row();
  }
  kb.text('🤖 Продолжить в боте', 'entry:bot');
  return kb;
}

export function mainMenuKeyboard() {
  return new Keyboard()
    .text(MENU_BUTTONS.CATALOG)
    .text(MENU_BUTTONS.CART)
    .row()
    .text(MENU_BUTTONS.SEARCH)
    .text(MENU_BUTTONS.ORDERS)
    .row()
    .text(MENU_BUTTONS.SUPPORT)
    .text(MENU_BUTTONS.INFO)
    .resized()
    .persistent();
}

export function categoriesKeyboard(categories, counts = {}, webAppUrl = '') {
  const kb = new InlineKeyboard();
  const totalAll = Object.values(counts).reduce((sum, n) => sum + Number(n || 0), 0);

  categories.forEach((cat, idx) => {
    const label = getCategoryLabel(cat, counts[cat]);
    kb.text(label, `cat:${cat}`);
    if (idx % 2 === 1) kb.row();
  });
  if (categories.length % 2 === 1) kb.row();

  kb.text(totalAll > 0 ? `🛍 Все товары (${totalAll})` : '🛍 Все товары', 'cat:ALL').row();
  kb.text('🔍 Поиск по названию', 'search:start');

  if (webAppUrl && /^https:\/\//i.test(webAppUrl)) {
    kb.webApp('📱 Mini App', webAppUrl);
  }
  return kb;
}

export function productCarouselKeyboard(product, category, index, total, photoIndex = 0) {
  const kb = new InlineKeyboard();
  const availableSizes = product.sizes.filter((s) => s.stock > 0);
  const safeCat = category || 'ALL';

  // Кнопки размеров в наличии (до 4 в ряд)
  availableSizes.forEach((s, idx) => {
    kb.text(`${s.size}`, `add:${product.id}:${s.size}`);
    if ((idx + 1) % 4 === 0 && idx + 1 < availableSizes.length) kb.row();
  });
  if (availableSizes.length > 0) kb.row();

  // Переключатель фото внутри карточки (если у товара несколько фотографий)
  const photosCount = Array.isArray(product.images) ? product.images.length : 0;
  if (photosCount > 1) {
    const nextPhoto = (photoIndex + 1) % photosCount;
    kb.text(`📷 Следующее фото (${photoIndex + 1}/${photosCount})`, `pic:${safeCat}:${index}:${nextPhoto}`).row();
  }

  // Навигация карусели товаров
  if (total > 1) {
    const prevIdx = (index - 1 + total) % total;
    const nextIdx = (index + 1) % total;
    kb.text('⬅️ Назад', `nav:${safeCat}:${prevIdx}`)
      .text(`${index + 1} / ${total}`, 'noop')
      .text('Вперёд ➡️', `nav:${safeCat}:${nextIdx}`)
      .row();
  }

  kb.text('🔙 Категории', 'cat_menu').text('🛒 Корзина', 'cart:open');
  return kb;
}

export function cartKeyboard(cart) {
  const kb = new InlineKeyboard();
  if (!cart.items.length) {
    kb.text('👟 Открыть каталог', 'cat_menu');
    return kb;
  }

  cart.items.forEach((item, idx) => {
    kb.text(`${idx + 1}. ${truncate(item.name, 20)} (${item.size})`, 'noop').row();
    kb.text('➖', `cart:dec:${item.id}`)
      .text(`${item.quantity} шт.`, 'noop')
      .text('➕', `cart:inc:${item.id}`)
      .text('❌', `cart:del:${item.id}`)
      .row();
  });

  kb.text('✅ Оформить заказ', 'checkout:start')
    .row()
    .text('👟 Добавить ещё', 'cat_menu')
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
