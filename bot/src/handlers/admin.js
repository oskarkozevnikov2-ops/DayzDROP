import { InlineKeyboard, Keyboard } from 'grammy';
import { config, isAdmin } from '../config.js';
import { createProduct, saveOrderAdminMessage, updateOrderStatus } from '../db.js';
import { adminOrderStatusKeyboard, mainMenuKeyboard } from '../keyboards.js';
import { escapeHtml, formatOrderSummary, formatPrice, STATUS_BY_KEY, STATUS_EMOJI } from '../utils.js';

function isCancelText(text) {
  return typeof text === 'string' && text.trim() === '❌ Отмена';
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

export async function notifyAdminAboutOrder(api, order) {
  if (!config.adminChatId) {
    console.warn('TELEGRAM_ADMIN_CHAT_ID не задан — уведомление админу пропущено.');
    return;
  }

  const adminChatIds = config.adminChatId
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  const text = `<b>🆕 Новый заказ через бота!</b>\n\n${formatOrderSummary(order)}`;
  const replyMarkup = adminOrderStatusKeyboard(order.id, order.status);

  for (const chatId of adminChatIds) {
    try {
      let sent;
      if (order.receipt_file_id && text.length <= 1024) {
        sent = await api.sendPhoto(chatId, order.receipt_file_id, {
          caption: text,
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        });
      } else {
        if (order.receipt_file_id) {
          await api.sendPhoto(chatId, order.receipt_file_id, {
            caption: `Чек к заказу ${order.order_number}`,
          });
        }
        sent = await api.sendMessage(chatId, text, {
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        });
      }

      if (sent?.message_id) {
        await saveOrderAdminMessage(order.id, chatId, sent.message_id);
      }
    } catch (err) {
      console.error(`Ошибка отправки заказа ${order.order_number} админу ${chatId}:`, err?.message || err);
    }
  }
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
      await ctx.reply('Введите корректное положительное число, например: 1290000');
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
    // file_id напрямую работает в replyWithPhoto и editMessageMedia в этом же боте
    imageUrl = photoCtx.message.photo[photoCtx.message.photo.length - 1].file_id;
  } else if (photoText && photoText !== '-' && /^https?:\/\//i.test(photoText)) {
    imageUrl = photoText;
  }

  // Подтверждение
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

export function registerAdminHandlers(bot) {
  bot.command('new_product', async (ctx) => {
    if (!isAdmin(ctx.from?.id, ctx.chat?.id)) {
      await ctx.reply('⛔ Эта команда доступна только администратору.');
      return;
    }
    await ctx.conversation.enter('new_product');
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

    const updatedText = `<b>📦 Заказ в управлении</b>\n\n${formatOrderSummary(order)}${stockNote}`;
    const updatedKb = adminOrderStatusKeyboard(order.id, order.status);

    try {
      const hasPhoto = Boolean(ctx.callbackQuery.message?.photo?.length);
      if (hasPhoto) {
        await ctx.editMessageCaption({
          caption: updatedText,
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

    // Уведомляем покупателя об изменении статуса заказа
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
}
