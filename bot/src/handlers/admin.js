import { InlineKeyboard, Keyboard } from 'grammy';
import { config, getAdminChatIds, isAdmin } from '../config.js';
import {
  createProduct,
  getActiveSubscriberIds,
  getAdminStats,
  getRecentOrders,
  getUnnotifiedBonusTransactions,
  getUnnotifiedRecentOrders,
  markBonusTransactionNotified,
  saveOrderAdminMessage,
  syncProductsFromSupabase,
  updateOrderPaymentStatus,
  updateOrderStatus,
} from '../db.js';
import {
  adminOrderStatusKeyboard,
  adminPanelKeyboard,
  ALL_MENU_TEXTS,
  mainMenuKeyboard,
} from '../keyboards.js';
import { escapeHtml, formatOrderSummary, formatPrice, STATUS_BY_KEY, STATUS_EMOJI } from '../utils.js';

function isCancelText(text) {
  return typeof text === 'string' && (text.trim() === '❌ Отмена' || ALL_MENU_TEXTS.has(text.trim()));
}

function parseSizesInput(raw) {
  const parts = String(raw || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const sizes = [];
  for (const part of parts) {
    const [sizeRaw, stockRaw] = part.split(':').map((x) => (x ?? '').trim());
    if (!sizeRaw) continue;
    const stock = stockRaw !== undefined && stockRaw !== '' ? Number(stockRaw) : 1;
    if (!Number.isFinite(stock) || stock < 0) continue;
    sizes.push({ size: sizeRaw, stock: Math.round(stock) });
  }
  return sizes;
}

export async function notifyAdminAboutOrder(api, order, { source = 'bot' } = {}) {
  const adminChatIds = getAdminChatIds();
  if (!adminChatIds.length) {
    console.warn('TELEGRAM_ADMIN_CHAT_ID не задан — уведомление админу пропущено.');
    return false;
  }

  const header =
    source === 'miniapp'
      ? '<b>📱 Новый заказ через Mini App!</b>'
      : '<b>🆕 Новый заказ через бота!</b>';
  const text = `${header}\n\n${formatOrderSummary(order)}`;
  const replyMarkup = adminOrderStatusKeyboard(order.id, order.status, order.payment_status);
  const receiptMedia =
    order.receipt_file_id || (/^https?:\/\//i.test(String(order.receipt_url || '')) ? String(order.receipt_url) : '');

  let delivered = false;
  for (const chatId of adminChatIds) {
    try {
      let sent = null;
      if (receiptMedia && text.length <= 1024) {
        try {
          sent = await api.sendPhoto(chatId, receiptMedia, {
            caption: text,
            parse_mode: 'HTML',
            reply_markup: replyMarkup,
          });
        } catch {
          // Если Telegram не смог скачать фото по URL — отправим текстом
          sent = null;
        }
      }

      if (!sent) {
        if (receiptMedia) {
          await api
            .sendPhoto(chatId, receiptMedia, {
              caption: `🧾 Чек к заказу ${order.order_number}`,
            })
            .catch(() => {});
        }
        sent = await api.sendMessage(chatId, text, {
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        });
      }

      if (sent?.message_id) {
        delivered = true;
        await saveOrderAdminMessage(order.id, chatId, sent.message_id);
      }
    } catch (err) {
      console.error(`Ошибка отправки заказа ${order.order_number} админу ${chatId}:`, err?.message || err);
    }
  }
  return delivered;
}

const notifyingOrderIds = new Set();

export function startMiniAppOrdersWatcher(bot, intervalMs = 12_000) {
  // Берём заказы за последние 5 минут до старта, чтобы не пропустить свежий заказ во время рестарта
  const watchSinceIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  const poll = async () => {
    try {
      const pending = await getUnnotifiedRecentOrders(watchSinceIso, 15);
      for (const order of pending) {
        if (notifyingOrderIds.has(order.id)) continue;
        notifyingOrderIds.add(order.id);
        try {
          await notifyAdminAboutOrder(bot.api, order, { source: 'miniapp' });
        } finally {
          notifyingOrderIds.delete(order.id);
        }
      }
    } catch (err) {
      console.warn('[MiniApp Orders Watcher] Ошибка проверки заказов:', err?.message || err);
    }
  };

  const timer = setInterval(poll, intervalMs);
  timer.unref?.();
  // Первая проверка через 3 секунды после запуска
  setTimeout(poll, 3000).unref?.();
  return timer;
}

const notifyingBonusIds = new Set();

export function startBonusNotificationsWatcher(bot, intervalMs = 10_000) {
  const watchSinceIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const poll = async () => {
    try {
      const pending = await getUnnotifiedBonusTransactions(watchSinceIso, 20);
      for (const tx of pending) {
        if (!tx.id || !tx.telegramId || notifyingBonusIds.has(tx.id)) continue;
        notifyingBonusIds.add(tx.id);
        try {
          const claimed = await markBonusTransactionNotified(tx.id);
          if (!claimed) continue;
          const isPositive = tx.amount >= 0;
          const msg = isPositive
            ? [
                `🎁 <b>DAYZDROP CLUB: начислены бонусы!</b>`,
                `Вам начислено <b>+${escapeHtml(formatPrice(tx.amount))}</b>`,
                tx.reason ? `📝 ${escapeHtml(tx.reason)}` : '',
                `💎 Текущий баланс: <b>${escapeHtml(formatPrice(tx.walletBalance))}</b>`,
                `\nИспользуйте бонусы при оформлении следующего заказа в приложении!`,
              ].filter(Boolean).join('\n')
            : [
                `💎 <b>DAYZDROP CLUB: списание бонусов</b>`,
                `Списано: <b>−${escapeHtml(formatPrice(Math.abs(tx.amount)))}</b>`,
                tx.reason ? `📝 ${escapeHtml(tx.reason)}` : '',
                `Остаток на балансе: <b>${escapeHtml(formatPrice(tx.walletBalance))}</b>`,
              ].filter(Boolean).join('\n');
          const webUrl = String(config.webAppUrl || '').trim().replace(/\/$/, '');
          const replyMarkup = webUrl && /^https:\/\//i.test(webUrl) && !/localhost|127\.0\.0\.1|your-dayz-drop-site/i.test(webUrl)
            ? new InlineKeyboard().webApp('💎 Открыть DAYZDROP CLUB', webUrl)
            : undefined;
          await bot.api.sendMessage(tx.telegramId, msg, {
            parse_mode: 'HTML',
            reply_markup: replyMarkup,
          });
        } catch (err) {
          console.warn(`[Bonus Watcher] Не удалось отправить уведомление (${tx.id}):`, err?.message || err);
        } finally {
          notifyingBonusIds.delete(tx.id);
        }
      }
    } catch (err) {
      console.warn('[Bonus Watcher] Ошибка проверки бонусов:', err?.message || err);
    }
  };

  const timer = setInterval(poll, intervalMs);
  timer.unref?.();
  setTimeout(poll, 4000).unref?.();
  return timer;
}

export async function broadcastConversation(conversation, ctx) {
  if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
    await ctx.reply('⛔ Эта команда доступна только администратору.');
    return;
  }

  const cancelKb = new Keyboard().text('❌ Отмена').resized();
  await ctx.reply(
    [
      '<b>📢 Рассылка подписчикам Dayz Drop</b>',
      '━━━━━━━━━━━━━━━━',
      '',
      'Отправьте сообщение (текст или фото с подписью), которое получат все подписчики бота:',
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: cancelKb }
  );

  const msgCtx = await conversation.wait();
  const text = msgCtx.message?.text?.trim() || msgCtx.message?.caption?.trim() || '';
  const photo = msgCtx.message?.photo?.length
    ? msgCtx.message.photo[msgCtx.message.photo.length - 1].file_id
    : '';

  if ((!text && !photo) || isCancelText(text)) {
    await ctx.reply('Рассылка отменена.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const subscriberIds = await conversation.external(() => getActiveSubscriberIds());
  if (!subscriberIds.length) {
    await ctx.reply('Пока нет активных подписчиков для рассылки.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const confirmKb = new InlineKeyboard()
    .text(`✅ Отправить (${subscriberIds.length} чел.)`, 'bc:confirm')
    .text('❌ Отмена', 'bc:cancel');

  await ctx.reply(
    `Подтвердите отправку рассылки для <b>${subscriberIds.length}</b> подписчиков:`,
    { parse_mode: 'HTML', reply_markup: confirmKb }
  );

  const confirmCtx = await conversation.waitFor('callback_query:data');
  await confirmCtx.answerCallbackQuery();

  if (confirmCtx.callbackQuery.data !== 'bc:confirm') {
    await ctx.reply('Рассылка отменена.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const result = await conversation.external(async () => {
    let sent = 0;
    let failed = 0;
    for (const chatId of subscriberIds) {
      try {
        if (photo) {
          await ctx.api.sendPhoto(chatId, photo, { caption: text || undefined, parse_mode: 'HTML' });
        } else {
          await ctx.api.sendMessage(chatId, text, { parse_mode: 'HTML' });
        }
        sent++;
      } catch {
        failed++;
      }
    }
    return { sent, failed };
  });

  await ctx.reply(
    `📢 <b>Рассылка завершена</b>\n\n✅ Доставлено: <b>${result.sent}</b>\n❌ Не доставлено: <b>${result.failed}</b>`,
    { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
  );
}

export async function newProductConversation(conversation, ctx) {
  if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
    await ctx.reply('⛔ Эта команда доступна только администратору.');
    return;
  }

  const cancelKb = new Keyboard().text('❌ Отмена').resized();

  // 1. Название товара
  await ctx.reply('<b>➕ Новый товар</b>\n\nШаг 1/6: Введите название товара:', {
    parse_mode: 'HTML',
    reply_markup: cancelKb,
  });
  const nameCtx = await conversation.wait();
  const name = nameCtx.message?.text?.trim();
  if (!name || isCancelText(name)) {
    await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  // 2. Категория
  const catKb = new Keyboard()
    .text('Кроссовки')
    .text('Одежда')
    .row()
    .text('Аксессуары')
    .text('❌ Отмена')
    .resized();
  await ctx.reply('Шаг 2/6: Выберите категорию или введите свою:', { reply_markup: catKb });
  const catCtx = await conversation.wait();
  const category = catCtx.message?.text?.trim();
  if (!category || isCancelText(category)) {
    await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  // 3. Цена
  await ctx.reply(`Шаг 3/6: Введите цену (${config.currency}, только число):`, { reply_markup: cancelKb });
  let price = null;
  while (price === null) {
    const priceCtx = await conversation.wait();
    const raw = priceCtx.message?.text?.trim();
    if (!raw || isCancelText(raw)) {
      await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    const parsed = Number(raw.replace(/\s+/g, ''));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      await ctx.reply('Введите корректное положительное число, например: 425000');
      continue;
    }
    price = Math.round(parsed);
  }

  // 4. Описание
  await ctx.reply('Шаг 4/6: Введите короткое описание (или отправьте «-» чтобы пропустить):', {
    reply_markup: cancelKb,
  });
  const descCtx = await conversation.wait();
  const descRaw = descCtx.message?.text?.trim();
  if (!descRaw || isCancelText(descRaw)) {
    await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }
  const description = descRaw === '-' ? '' : descRaw;

  // 5. Размеры и остатки
  await ctx.reply(
    'Шаг 5/6: Укажите размеры и остатки через запятую.\nПример: <code>40:2, 41:3, 42:1</code> или <code>M:5, L:4</code>',
    { parse_mode: 'HTML', reply_markup: cancelKb }
  );
  let sizes = [];
  while (sizes.length === 0) {
    const sizesCtx = await conversation.wait();
    const raw = sizesCtx.message?.text?.trim();
    if (!raw || isCancelText(raw)) {
      await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
      return;
    }
    sizes = parseSizesInput(raw);
    if (sizes.length === 0) {
      await ctx.reply('Не удалось распознать размеры. Используйте формат: <code>40:2, 41:3</code>', {
        parse_mode: 'HTML',
      });
    }
  }

  // 6. Фото
  await ctx.reply(
    'Шаг 6/6: Отправьте фото товара, ссылку на изображение (https://...) или «-» без фото:',
    { reply_markup: cancelKb }
  );
  const photoCtx = await conversation.wait();
  const photoText = photoCtx.message?.text?.trim();
  if (photoText && isCancelText(photoText)) {
    await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  let imageUrl = '';
  if (photoCtx.message?.photo?.length) {
    imageUrl = photoCtx.message.photo[photoCtx.message.photo.length - 1].file_id;
  } else if (photoText && photoText !== '-' && /^https?:\/\//i.test(photoText)) {
    imageUrl = photoText;
  }

  const preview = [
    '<b>Проверьте новый товар:</b>',
    '',
    `<b>Название:</b> ${escapeHtml(name)}`,
    `<b>Категория:</b> ${escapeHtml(category)}`,
    `<b>Цена:</b> ${formatPrice(price)}`,
    description ? `<b>Описание:</b> ${escapeHtml(description)}` : '',
    `<b>Размеры:</b> ${sizes.map((s) => `${escapeHtml(s.size)} (${s.stock})`).join(', ')}`,
    `<b>Фото:</b> ${imageUrl ? 'да ✅' : 'нет'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const confirmKb = new InlineKeyboard()
    .text('✅ Сохранить в каталог', 'np:confirm')
    .text('❌ Отмена', 'np:cancel');

  await ctx.reply(preview, { parse_mode: 'HTML', reply_markup: confirmKb });

  const confirmCtx = await conversation.waitFor('callback_query:data');
  await confirmCtx.answerCallbackQuery();

  if (confirmCtx.callbackQuery.data !== 'np:confirm') {
    await ctx.reply('Добавление товара отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const productId = await conversation.external(() =>
    createProduct({ name, category, price, description, imageUrl, sizes })
  );

  await ctx.reply(
    `✅ Товар <b>${escapeHtml(name)}</b> (ID #${productId}) добавлен в каталог Dayz Drop!`,
    { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
  );
}

async function editAdminOrderMessage(ctx, order, extraNote = '') {
  const updatedText = `<b>📦 Заказ в управлении</b>\n\n${formatOrderSummary(order)}${extraNote}`;
  const updatedKb = adminOrderStatusKeyboard(order.id, order.status, order.payment_status);

  try {
    const hasPhoto = Boolean(ctx.callbackQuery.message?.photo?.length);
    if (hasPhoto) {
      await ctx.editMessageCaption({
        caption: updatedText.slice(0, 1020),
        parse_mode: 'HTML',
        reply_markup: updatedKb,
      });
    } else {
      await ctx.editMessageText(updatedText, {
        parse_mode: 'HTML',
        reply_markup: updatedKb,
      });
    }
  } catch (err) {
    const msg = String(err?.description || err?.message || '').toLowerCase();
    if (!msg.includes('message is not modified')) {
      console.warn('Ошибка обновления сообщения админа:', err?.message || err);
    }
  }
}

export function registerAdminHandlers(bot) {
  bot.command('admin', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.reply('⛔ Эта команда доступна только администратору.');
      return;
    }
    await ctx.reply(
      [
        '<b>🛠 Админ-панель Dayz Drop</b>',
        '━━━━━━━━━━━━━━━━',
        '',
        'Выберите действие ниже:',
      ].join('\n'),
      { parse_mode: 'HTML', reply_markup: adminPanelKeyboard() }
    );
  });

  bot.command('sync', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.reply('⛔ Эта команда доступна только администратору.');
      return;
    }
    const res = await syncProductsFromSupabase();
    if (res.ok) {
      await ctx.reply(`✅ Каталог синхронизирован с Supabase: <b>${res.count}</b> товаров.`, {
        parse_mode: 'HTML',
      });
    } else {
      await ctx.reply(`⚠️ Ошибка синхронизации с Supabase: ${res.reason}`);
    }
  });

  bot.command('broadcast', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.reply('⛔ Эта команда доступна только администратору.');
      return;
    }
    await ctx.conversation.enter('broadcast');
  });

  bot.command('new_product', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.reply('⛔ Эта команда доступна только администратору.');
      return;
    }
    await ctx.conversation.enter('new_product');
  });

  bot.callbackQuery('adm:stats', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    const stats = await getAdminStats();
    await ctx.reply(
      [
        '<b>📊 Статистика Dayz Drop</b>',
        '━━━━━━━━━━━━━━━━',
        `📦 Всего заказов: <b>${stats.totalOrders}</b> (новых: <b>${stats.newOrders}</b>)`,
        `💰 Выручка (без отмен): <b>${formatPrice(stats.revenue)}</b>`,
        `👟 Активных товаров: <b>${stats.activeProducts}</b>`,
        `👥 Подписчиков в боте: <b>${stats.subscribers}</b>`,
      ].join('\n'),
      { parse_mode: 'HTML', reply_markup: adminPanelKeyboard() }
    );
  });

  bot.callbackQuery('adm:orders', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    const orders = await getRecentOrders(5);
    if (!orders.length) {
      await ctx.reply('Заказов пока нет.');
      return;
    }
    for (const order of orders) {
      await ctx.reply(formatOrderSummary(order), {
        parse_mode: 'HTML',
        reply_markup: adminOrderStatusKeyboard(order.id, order.status, order.payment_status),
      });
    }
  });

  bot.callbackQuery('adm:sync', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery({ text: 'Синхронизирую...' });
    const res = await syncProductsFromSupabase();
    await ctx.reply(
      res.ok
        ? `✅ Каталог обновлён из Supabase: <b>${res.count}</b> товаров.`
        : `⚠️ Ошибка синхронизации: ${res.reason}`,
      { parse_mode: 'HTML' }
    );
  });

  bot.callbackQuery('adm:new_product', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.conversation.enter('new_product');
  });

  bot.callbackQuery('adm:broadcast', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.conversation.enter('broadcast');
  });

  bot.callbackQuery(/^adm_st:([^:]+):([a-z_]+)$/, async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }

    const orderId = ctx.match[1];
    const statusKey = ctx.match[2];
    const targetStatus = STATUS_BY_KEY[statusKey];

    if (!targetStatus) {
      await ctx.answerCallbackQuery({ text: 'Неизвестный статус', show_alert: true });
      return;
    }

    const result = await updateOrderStatus(orderId, targetStatus.value);
    if (!result.ok) {
      await ctx.answerCallbackQuery({ text: 'Заказ не найден', show_alert: true });
      return;
    }

    const { order, stockChanged } = result;
    const stockNote =
      targetStatus.value === 'Отменён' && stockChanged
        ? '\n<i>Остатки размеров возвращены в базу.</i>'
        : '';

    await editAdminOrderMessage(ctx, order, stockNote);

    if (order.telegram_user_id && result.previousStatus !== targetStatus.value) {
      const emoji = STATUS_EMOJI[targetStatus.value] || '📦';
      const customerMsg = [
        `${emoji} <b>Статус заказа ${escapeHtml(order.order_number)} обновлён</b>`,
        '',
        `Новый статус: <b>${escapeHtml(targetStatus.value)}</b>`,
      ].join('\n');

      try {
        await ctx.api.sendMessage(order.telegram_user_id, customerMsg, { parse_mode: 'HTML' });
      } catch (err) {
        console.warn(`Не удалось уведомить покупателя ${order.telegram_user_id}:`, err?.message || err);
      }
    }

    await ctx.answerCallbackQuery({
      text: `Статус: ${targetStatus.value}${stockChanged && targetStatus.value === 'Отменён' ? ' (остатки возвращены)' : ''}`,
    });
  });

  bot.callbackQuery(/^adm_pay:([^:]+):(paid|rejected)$/, async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.answerCallbackQuery({ text: 'Недостаточно прав', show_alert: true });
      return;
    }

    const orderId = ctx.match[1];
    const payStatus = ctx.match[2];
    const result = await updateOrderPaymentStatus(orderId, payStatus);
    if (!result.ok) {
      await ctx.answerCallbackQuery({ text: 'Заказ не найден', show_alert: true });
      return;
    }

    const { order } = result;
    await editAdminOrderMessage(ctx, order);

    if (order.telegram_user_id && result.previousPaymentStatus !== payStatus) {
      const msg =
        payStatus === 'paid'
          ? `✅ <b>Оплата по заказу ${escapeHtml(order.order_number)} подтверждена!</b>\n\n💰 Сумма: <b>${formatPrice(order.total_amount)}</b>\n📦 Мы уже начали подготовку вашего заказа.`
          : `❌ <b>Оплата по заказу ${escapeHtml(order.order_number)} отклонена.</b>\n\nПожалуйста, свяжитесь с менеджером через кнопку <b>«📸 Поиск по фото»</b>.`;

      try {
        await ctx.api.sendMessage(order.telegram_user_id, msg, { parse_mode: 'HTML' });
      } catch (err) {
        console.warn(`Не удалось уведомить покупателя ${order.telegram_user_id}:`, err?.message || err);
      }
    }

    await ctx.answerCallbackQuery({
      text: payStatus === 'paid' ? 'Оплата подтверждена ✅' : 'Оплата отклонена 🚫',
    });
  });
}
