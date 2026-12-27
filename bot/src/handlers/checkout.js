import { InlineKeyboard, Keyboard } from 'grammy';
import { config } from '../config.js';
import { createOrderFromCart, getCart } from '../db.js';
import { mainMenuKeyboard } from '../keyboards.js';
import { escapeHtml, formatPrice, stepProgress } from '../utils.js';
import { notifyAdminAboutOrder } from './admin.js';

function isCancelText(text) {
  return typeof text === 'string' && text.trim() === '❌ Отмена';
}

export async function checkoutConversation(conversation, ctx) {
  const userId = ctx.from?.id;
  if (!userId) return;

  const cart = await conversation.external(() => getCart(userId));
  if (!cart.items.length) {
    await ctx.reply('Ваша корзина пуста. Добавьте товары из каталога.', {
      reply_markup: mainMenuKeyboard(),
    });
    return;
  }

  // Шаг 1: Имя покупателя
  const tgName = [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(' ').trim();
  const nameKb = new Keyboard();
  if (tgName) nameKb.text(tgName).row();
  nameKb.text('❌ Отмена').resized();

  await ctx.reply(
    `<b>Оформление заказа</b>\n${stepProgress(1)}\n━━━━━━━━━━━━━━━━\n\nКак к вам обращаться? Нажмите кнопку ниже или введите имя текстом:`,
    { parse_mode: 'HTML', reply_markup: nameKb }
  );

  const nameCtx = await conversation.wait();
  const customerName = nameCtx.message?.text?.trim();
  if (!customerName || isCancelText(customerName)) {
    await ctx.reply('Оформление заказа отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  // Шаг 2: Телефон
  const phoneKb = new Keyboard()
    .requestContact('📱 Отправить контакт')
    .row()
    .text('❌ Отмена')
    .resized();

  await ctx.reply(
    `<b>Оформление заказа</b>\n${stepProgress(2)}\n━━━━━━━━━━━━━━━━\n\nОтправьте номер телефона кнопкой ниже или введите вручную:\n<i>Например: <code>+998 90 123 45 67</code></i>`,
    { parse_mode: 'HTML', reply_markup: phoneKb }
  );

  let phone = '';
  while (!phone) {
    const phoneCtx = await conversation.wait();
    if (phoneCtx.message?.contact?.phone_number) {
      phone = phoneCtx.message.contact.phone_number.trim();
      break;
    }
    const raw = phoneCtx.message?.text?.trim();
    if (!raw || isCancelText(raw)) {
      await ctx.reply('Оформление заказа отменено.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 7) {
      await ctx.reply('Пожалуйста, укажите корректный номер телефона.');
      continue;
    }
    phone = raw;
  }

  // Шаг 3: Способ доставки и адрес
  const deliveryKb = new Keyboard()
    .text('Ташкент (курьер)')
    .row()
    .text('Узбекистан (почта / BTS)')
    .row()
    .text('❌ Отмена')
    .resized();

  await ctx.reply(
    `<b>Оформление заказа</b>\n${stepProgress(3)}\n━━━━━━━━━━━━━━━━\n\nВыберите способ доставки:`,
    {
      parse_mode: 'HTML',
      reply_markup: deliveryKb,
    }
  );

  const deliveryCtx = await conversation.wait();
  const deliveryType = deliveryCtx.message?.text?.trim();
  if (!deliveryType || isCancelText(deliveryType)) {
    await ctx.reply('Оформление заказа отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const cancelKb = new Keyboard().text('❌ Отмена').resized();
  await ctx.reply(
    'Укажите город и адрес доставки (улица, дом/кв или отделение BTS / ориентир):',
    { reply_markup: cancelKb }
  );

  const addressCtx = await conversation.wait();
  const address = addressCtx.message?.text?.trim();
  if (!address || isCancelText(address)) {
    await ctx.reply('Оформление заказа отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  // Шаг 4: Способ оплаты
  const payTransferLabel = '💳 Перевод на карту (Click / Payme)';
  const payCashLabel = '💵 Наличными при получении';
  const payKb = new Keyboard()
    .text(payTransferLabel)
    .row()
    .text(payCashLabel)
    .row()
    .text('❌ Отмена')
    .resized();

  await ctx.reply(
    `<b>Оформление заказа</b>\n${stepProgress(4)}\n━━━━━━━━━━━━━━━━\n\nВыберите удобный способ оплаты:`,
    {
      parse_mode: 'HTML',
      reply_markup: payKb,
    }
  );

  const payCtx = await conversation.wait();
  const paymentRaw = payCtx.message?.text?.trim();
  if (!paymentRaw || isCancelText(paymentRaw)) {
    await ctx.reply('Оформление заказа отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const isTransfer =
    paymentRaw === payTransferLabel ||
    paymentRaw.toLowerCase().includes('карт') ||
    paymentRaw.toLowerCase().includes('перевод') ||
    paymentRaw.toLowerCase().includes('click') ||
    paymentRaw.toLowerCase().includes('payme');

  const paymentMethod = isTransfer ? 'Перевод на карту (Click / Payme)' : 'Наличными при получении';
  let receiptFileId = '';

  if (isTransfer) {
    await ctx.reply(
      `<b>Реквизиты для перевода:</b>\n${escapeHtml(config.paymentCardInfo)}\n\n` +
        `<b>К оплате:</b> ${formatPrice(cart.totalAmount)}\n\n` +
        'Отправьте фото или скриншот чека об оплате:',
      { parse_mode: 'HTML', reply_markup: cancelKb }
    );

    while (!receiptFileId) {
      const receiptCtx = await conversation.wait();
      const text = receiptCtx.message?.text?.trim();
      if (text && isCancelText(text)) {
        await ctx.reply('Оформление заказа отменено.', { reply_markup: mainMenuKeyboard() });
        return;
      }

      if (receiptCtx.message?.photo?.length) {
        receiptFileId = receiptCtx.message.photo[receiptCtx.message.photo.length - 1].file_id;
        break;
      }

      if (receiptCtx.message?.document?.mime_type?.startsWith('image/')) {
        receiptFileId = receiptCtx.message.document.file_id;
        break;
      }

      await ctx.reply('Пожалуйста, отправьте фото или скриншот чека (или нажмите «❌ Отмена»).');
    }
  }

  // Шаг 5: Подтверждение
  const itemsList = cart.items
    .map(
      (i, idx) =>
        `${idx + 1}. ${escapeHtml(i.name)} (${escapeHtml(i.size)}) × ${i.quantity} — ${formatPrice(i.lineTotal)}`
    )
    .join('\n');

  const summary = [
    '<b>Оформление заказа</b>',
    stepProgress(5),
    '━━━━━━━━━━━━━━━━',
    '',
    `👤 <b>Имя:</b> ${escapeHtml(customerName)}`,
    `📞 <b>Телефон:</b> ${escapeHtml(phone)}`,
    `🚚 <b>Доставка:</b> ${escapeHtml(deliveryType)}`,
    `📍 <b>Адрес:</b> ${escapeHtml(address)}`,
    `💳 <b>Оплата:</b> ${escapeHtml(paymentMethod)}`,
    receiptFileId ? '🧾 <b>Чек:</b> прикреплён ✅' : '',
    '',
    '<b>Состав заказа:</b>',
    itemsList,
    '',
    '━━━━━━━━━━━━━━━━',
    `💰 <b>Итого к оплате: ${formatPrice(cart.totalAmount)}</b>`,
  ]
    .filter(Boolean)
    .join('\n');

  const confirmKb = new InlineKeyboard()
    .text('✅ Подтвердить', 'chk:confirm')
    .text('❌ Отмена', 'chk:cancel');

  await ctx.reply(summary, { parse_mode: 'HTML', reply_markup: confirmKb });

  const confirmCtx = await conversation.waitFor('callback_query:data');
  await confirmCtx.answerCallbackQuery();

  if (confirmCtx.callbackQuery.data !== 'chk:confirm') {
    await ctx.reply('Оформление заказа отменено. Товары остались в корзине.', {
      reply_markup: mainMenuKeyboard(),
    });
    return;
  }

  const orderResult = await conversation.external(() =>
    createOrderFromCart({
      telegramUserId: userId,
      telegramUsername: ctx.from?.username || '',
      customerName,
      phone,
      deliveryType,
      address,
      paymentMethod,
      receiptFileId,
    })
  );

  if (!orderResult.ok) {
    if (orderResult.reason === 'insufficient_stock') {
      const item = orderResult.item;
      await ctx.reply(
        `⚠️ Недостаточно остатков по позиции <b>${escapeHtml(item.name)}</b> (размер ${escapeHtml(item.size)}): в наличии ${item.stock} шт. Пожалуйста, обновите корзину.`,
        { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
      );
      return;
    }

    await ctx.reply('Корзина пуста или заказ уже оформлен.', {
      reply_markup: mainMenuKeyboard(),
    });
    return;
  }

  const { order } = orderResult;

  await ctx.reply(
    [
      `✅ <b>Заказ ${escapeHtml(order.order_number)} принят!</b>`,
      '',
      `Статус: 🆕 <b>${escapeHtml(order.status)}</b>`,
      `Сумма: <b>${formatPrice(order.total_amount)}</b>`,
      '',
      'Мы скоро свяжемся с вами для подтверждения. Статус можно отслеживать в разделе «📦 Мои заказы».',
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
  );

  // Отправляем карточку заказа (и чек) администратору
  await conversation.external(() => notifyAdminAboutOrder(ctx.api, order));
}

export function registerCheckoutHandlers(bot) {
  bot.callbackQuery('checkout:start', async (ctx) => {
    const cart = await getCart(ctx.from.id);
    if (!cart.items.length) {
      await ctx.answerCallbackQuery({ text: 'Корзина пуста', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.conversation.enter('checkout');
  });
}
