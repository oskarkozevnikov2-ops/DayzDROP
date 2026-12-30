import { config, getAdminChatIds, isAdmin } from '../config.js';
import {
  findProductByChannelMessageId,
  updateChannelProductFromEdit,
  upsertChannelProduct,
} from '../db.js';
import { parseChannelPost } from '../services/channelParser.js';
import { uploadTelegramPhotosToCloud } from '../services/mediaUploader.js';
import { escapeHtml, formatPrice } from '../utils.js';

const ALBUM_BUFFER_MS = 2000;

// Буфер альбомов по ключу `${chatId}:${media_group_id}`
const albumBuffers = new Map();

// Чтобы не спамить админу ID канала на каждую фотку из альбома
const notifiedChannelIds = new Map();

async function notifyAdmins(api, htmlText) {
  const adminIds = getAdminChatIds();
  if (!adminIds.length) {
    console.warn('[Channel] TELEGRAM_ADMIN_CHAT_ID не задан — уведомление админу пропущено.');
    return;
  }
  for (const chatId of adminIds) {
    try {
      await api.sendMessage(chatId, htmlText, { parse_mode: 'HTML' });
    } catch (err) {
      console.error(`[Channel] Не удалось отправить отчёт админу ${chatId}:`, err?.message || err);
    }
  }
}

function getHighestResPhotoFileId(post) {
  if (!Array.isArray(post?.photo) || post.photo.length === 0) return '';
  return post.photo[post.photo.length - 1].file_id || '';
}

function buildMiniAppSyncLine(supabaseSynced, supabaseReason) {
  if (supabaseSynced) {
    return '📱 <b>Mini App:</b> обновлён мгновенно ✅';
  }
  if (supabaseReason === 'missing_service_role_key') {
    return '⚠️ <b>Mini App:</b> добавьте <code>SUPABASE_SERVICE_ROLE_KEY</code> в <code>.env</code> для автосинхронизации с сайтом';
  }
  return `⚠️ <b>Mini App:</b> не синхронизирован (${escapeHtml(supabaseReason || 'ошибка')})`;
}

async function processAggregatedChannelPost(api, { channelMessageId, caption, photoFileIds }) {
  const parsed = parseChannelPost(caption);

  // Обычные новости/посты без цены — молча игнорируем
  if (!parsed.isProduct) {
    if (parsed.hasPriceLabel) {
      await notifyAdmins(
        api,
        [
          '⚠️ <b>Не удалось распознать цену в посте канала</b>',
          '━━━━━━━━━━━━━━━━',
          parsed.rawTitle ? `📦 <b>Пост:</b> ${escapeHtml(parsed.rawTitle)}` : '',
          'Найдена строка «Цена:», но число не удалось разобрать.',
          'Проверьте формат (например: <code>Цена: 620 000 сум</code>) и отредактируйте пост.',
        ]
          .filter(Boolean)
          .join('\n')
      );
    }
    return;
  }

  let imageUrls = [];
  let uploadWarnings = [];

  if (photoFileIds.length > 0) {
    const uploadRes = await uploadTelegramPhotosToCloud(api, photoFileIds, { channelMessageId });
    imageUrls = uploadRes.urls;
    uploadWarnings = uploadRes.failed;

    if (imageUrls.length === 0 && photoFileIds.length > 0) {
      const firstErr = uploadWarnings[0]?.error || 'неизвестная ошибка';
      await notifyAdmins(
        api,
        [
          '❌ <b>Ошибка загрузки фото из канала</b>',
          '━━━━━━━━━━━━━━━━',
          `📦 <b>Товар:</b> ${escapeHtml(parsed.name)}`,
          `💰 <b>Цена:</b> ${formatPrice(parsed.price)}`,
          `🖼 <b>Фото:</b> 0 из ${photoFileIds.length} загружено`,
          `<b>Причина:</b> ${escapeHtml(firstErr)}`,
        ].join('\n')
      );
      return;
    }
  }

  try {
    const saveRes = await upsertChannelProduct({
      channelMessageId,
      name: parsed.name,
      brand: parsed.brand,
      title: parsed.title,
      category: parsed.category,
      supabaseCategory: parsed.supabaseCategory,
      price: parsed.price,
      oldPrice: parsed.oldPrice,
      description: parsed.description,
      imageUrls,
      sizes: parsed.sizes,
      sizeStrings: parsed.sizeStrings,
      colors: parsed.colors,
      colorway: parsed.colorway,
      isSold: parsed.isSold,
    });

    const sizesLabel = parsed.sizeStrings.map((s) => `<code>${escapeHtml(s)}</code>`).join(', ');
    const lines = [
      saveRes.updated
        ? '✅ <b>Товар обновлён из канала</b>'
        : '✅ <b>Новый товар добавлен из канала</b>',
      '━━━━━━━━━━━━━━━━',
      `📦 <b>Название:</b> ${escapeHtml(parsed.name)}`,
      `🏷 <b>Категория:</b> ${escapeHtml(parsed.category)} (<code>${escapeHtml(parsed.supabaseCategory)}</code>)`,
      `💰 <b>Цена:</b> ${formatPrice(parsed.price)}`,
      `📏 <b>Размеры:</b> ${sizesLabel}`,
      parsed.colorway ? `🎨 <b>Цвета:</b> ${escapeHtml(parsed.colorway)}` : '',
      `🖼 <b>Загружено фото:</b> ${imageUrls.length}${photoFileIds.length > imageUrls.length ? ` из ${photoFileIds.length}` : ''}`,
      parsed.isSold ? '🔴 <b>Статус:</b> Скрыт (ПРОДАНО)' : '🟢 <b>Статус:</b> В наличии',
      buildMiniAppSyncLine(saveRes.supabaseSynced, saveRes.supabaseReason),
    ].filter(Boolean);

    if (uploadWarnings.length > 0) {
      lines.push(`⚠️ Не удалось загрузить фото: ${uploadWarnings.length} шт.`);
    }

    await notifyAdmins(api, lines.join('\n'));
  } catch (err) {
    console.error(`[Channel] Ошибка сохранения товара (msg ${channelMessageId}):`, err);
    await notifyAdmins(
      api,
      [
        '❌ <b>Ошибка сохранения товара из канала</b>',
        '━━━━━━━━━━━━━━━━',
        `📦 <b>Товар:</b> ${escapeHtml(parsed.name)}`,
        `<b>Ошибка:</b> ${escapeHtml(err?.message || String(err))}`,
      ].join('\n')
    );
  }
}

function enqueueAlbumMessage(api, post) {
  const chatId = String(post.chat.id);
  const groupId = String(post.media_group_id);
  const key = `${chatId}:${groupId}`;
  const fileId = getHighestResPhotoFileId(post);
  const caption = (post.caption || '').trim();
  const messageId = Number(post.message_id);

  let entry = albumBuffers.get(key);
  if (!entry) {
    entry = {
      channelMessageId: messageId,
      hasCaptionMsgId: false,
      caption: '',
      photos: [],
      timer: null,
    };
    albumBuffers.set(key, entry);
  }

  if (fileId && !entry.photos.some((p) => p.fileId === fileId)) {
    entry.photos.push({ messageId, fileId });
  }

  // Запоминаем message_id именно того сообщения, к которому прикреплена подпись
  // (при редактировании подписи альбома Telegram пришлёт именно этот message_id)
  if (caption && !entry.caption) {
    entry.caption = caption;
    entry.channelMessageId = messageId;
    entry.hasCaptionMsgId = true;
  } else if (!entry.hasCaptionMsgId && messageId < entry.channelMessageId) {
    entry.channelMessageId = messageId;
  }

  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    albumBuffers.delete(key);
    // Сортируем фото строго по message_id, чтобы порядок в Mini App совпадал с порядком в альбоме
    const sortedFileIds = entry.photos
      .slice()
      .sort((a, b) => a.messageId - b.messageId)
      .map((p) => p.fileId);

    processAggregatedChannelPost(api, {
      channelMessageId: entry.channelMessageId,
      caption: entry.caption,
      photoFileIds: sortedFileIds,
    }).catch((err) => {
      console.error(`[Channel] Ошибка обработки альбома ${key}:`, err);
    });
  }, ALBUM_BUFFER_MS);
}

async function handleEditedChannelPost(api, post) {
  const messageId = Number(post.message_id);
  const text = (post.caption || post.text || '').trim();
  const parsed = parseChannelPost(text);

  const existing = await findProductByChannelMessageId(messageId);

  // Если товар ещё не был в базе (например, раньше в посте забыли указать цену, а теперь дописали)
  if (!existing) {
    if (parsed.isProduct) {
      const fileId = getHighestResPhotoFileId(post);
      await processAggregatedChannelPost(api, {
        channelMessageId: messageId,
        caption: text,
        photoFileIds: fileId ? [fileId] : [],
      });
    }
    return;
  }

  // Если в отредактированном посте нет ни цены, ни маркера ПРОДАНО — предупреждаем админа
  if (!parsed.isProduct && !parsed.isSold) {
    if (parsed.hasPriceLabel) {
      await notifyAdmins(
        api,
        [
          '⚠️ <b>Ошибка при редактировании товара в канале</b>',
          '━━━━━━━━━━━━━━━━',
          `📦 <b>Товар:</b> ${escapeHtml(existing.name)}`,
          'Не удалось распознать новую цену. Предыдущие данные сохранены.',
        ].join('\n')
      );
    }
    return;
  }

  try {
    const res = await updateChannelProductFromEdit(messageId, parsed);
    if (!res.ok) return;

    const header = res.isSold
      ? '🔴 <b>Товар скрыт с витрины (ПРОДАНО)</b>'
      : '✏️ <b>Товар обновлён после редактирования поста</b>';

    const lines = [
      header,
      '━━━━━━━━━━━━━━━━',
      `📦 <b>Название:</b> ${escapeHtml(res.name)}`,
      `💰 <b>Цена:</b> ${formatPrice(res.price)}`,
      parsed.isProduct && parsed.sizeStrings?.length
        ? `📏 <b>Размеры:</b> ${parsed.sizeStrings.map((s) => `<code>${escapeHtml(s)}</code>`).join(', ')}`
        : '',
      parsed.isProduct && parsed.colorway ? `🎨 <b>Цвета:</b> ${escapeHtml(parsed.colorway)}` : '',
      buildMiniAppSyncLine(res.supabaseSynced, res.supabaseReason),
    ].filter(Boolean);

    await notifyAdmins(api, lines.join('\n'));
  } catch (err) {
    console.error(`[Channel] Ошибка обновления товара (msg ${messageId}):`, err);
    await notifyAdmins(
      api,
      [
        '❌ <b>Ошибка обновления товара из канала</b>',
        '━━━━━━━━━━━━━━━━',
        `📦 <b>Товар:</b> ${escapeHtml(existing.name)}`,
        `<b>Ошибка:</b> ${escapeHtml(err?.message || String(err))}`,
      ].join('\n')
    );
  }
}

export function registerChannelHandlers(bot) {
  // 1. Новые посты в Telegram-канале
  bot.on('channel_post', async (ctx) => {
    const post = ctx.channelPost;
    if (!post?.chat?.id) return;

    const chatId = String(post.chat.id);
    const channelTitle = post.chat.title || 'Без названия';

    // Если CHANNEL_ID ещё не задан — отправляем админу точный chat_id канала
    if (!config.channelId) {
      const now = Date.now();
      const lastSent = notifiedChannelIds.get(chatId) || 0;
      if (now - lastSent > 15_000) {
        notifiedChannelIds.set(chatId, now);
        await notifyAdmins(
          ctx.api,
          [
            '📡 <b>Обнаружен Telegram-канал!</b>',
            '━━━━━━━━━━━━━━━━',
            `📢 <b>Канал:</b> ${escapeHtml(channelTitle)}`,
            `🆔 <b>Chat ID:</b> <code>${escapeHtml(chatId)}</code>`,
            '',
            'Добавьте эту строку в файл <code>.env</code> и перезапустите бота:',
            `<code>CHANNEL_ID=${escapeHtml(chatId)}</code>`,
          ].join('\n')
        );
      }
      return;
    }

    // Обрабатываем только посты из подключённого канала
    if (chatId !== String(config.channelId)) return;

    // Альбом (несколько фото) — буферизуем 2 секунды
    if (post.media_group_id) {
      enqueueAlbumMessage(ctx.api, post);
      return;
    }

    // Одиночное фото или текстовый пост с ценой
    const caption = (post.caption || post.text || '').trim();
    const fileId = getHighestResPhotoFileId(post);

    await processAggregatedChannelPost(ctx.api, {
      channelMessageId: Number(post.message_id),
      caption,
      photoFileIds: fileId ? [fileId] : [],
    });
  });

  // 2. Редактирование существующих постов в канале
  bot.on('edited_channel_post', async (ctx) => {
    const post = ctx.editedChannelPost;
    if (!post?.chat?.id) return;
    if (!config.channelId) return;
    if (String(post.chat.id) !== String(config.channelId)) return;

    await handleEditedChannelPost(ctx.api, post);
  });

  // 3. Автоопределение CHANNEL_ID при пересылке поста из канала админом в личку бота
  bot.on('message', async (ctx, next) => {
    if (ctx.chat?.type === 'private' && isAdmin(ctx.from?.id, ctx.chat?.id)) {
      const originChat =
        ctx.message?.forward_origin?.type === 'channel'
          ? ctx.message.forward_origin.chat
          : ctx.message?.forward_from_chat?.type === 'channel'
            ? ctx.message.forward_from_chat
            : null;

      if (originChat?.id) {
        const detectedId = String(originChat.id);
        const title = originChat.title || 'Без названия';
        const statusLine = !config.channelId
          ? 'Добавьте эту строку в файл <code>.env</code> и перезапустите бота:'
          : detectedId === String(config.channelId)
            ? '✅ Этот канал уже подключён в <code>.env</code>.'
            : `ℹ️ Сейчас в <code>.env</code> указан другой канал: <code>${escapeHtml(config.channelId)}</code>.`;

        await ctx.reply(
          [
            '📡 <b>ID пересланного канала определён</b>',
            '━━━━━━━━━━━━━━━━',
            `📢 <b>Канал:</b> ${escapeHtml(title)}`,
            `🆔 <b>Chat ID:</b> <code>${escapeHtml(detectedId)}</code>`,
            '',
            statusLine,
            `<code>CHANNEL_ID=${escapeHtml(detectedId)}</code>`,
          ].join('\n'),
          { parse_mode: 'HTML' }
        );
        return;
      }
    }

    await next();
  });
}
