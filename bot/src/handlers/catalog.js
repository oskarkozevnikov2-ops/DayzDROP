import { Keyboard } from 'grammy';
import { config } from '../config.js';
import { addToCart, getCategories, getProductsByCategory, searchProducts } from '../db.js';
import {
  ALL_MENU_TEXTS,
  categoriesKeyboard,
  mainMenuKeyboard,
  MENU_MATCHERS,
  productCarouselKeyboard,
} from '../keyboards.js';
import { escapeHtml, formatProductCaption } from '../utils.js';

function isNotModifiedError(err) {
  return String(err?.description || err?.message || '').toLowerCase().includes('message is not modified');
}

export async function showCategoriesMenu(ctx, { edit = false } = {}) {
  const categories = await getCategories();
  const allProducts = await getProductsByCategory('ALL');
  const counts = {};
  for (const p of allProducts) {
    counts[p.category] = (counts[p.category] || 0) + 1;
  }

  const totalCount = allProducts.length;
  const text = [
    '<b>✦ DAYZ DROP · КАТАЛОГ</b>',
    '',
    `<blockquote>Актуальная селекция кроссовок, одежды и аксессуаров.${
      totalCount > 0 ? ` Сейчас в наличии — <b>${totalCount} поз.</b>` : ''
    }</blockquote>`,
    '',
    'Выберите категорию ниже или откройте полную интерактивную витрину <b>Mini App</b> 👇',
  ].join('\n');
  const replyMarkup = categoriesKeyboard(categories, counts, config.webAppUrl);

  if (edit && ctx.callbackQuery?.message) {
    const hasPhoto = Boolean(ctx.callbackQuery.message.photo?.length);
    if (!hasPhoto) {
      try {
        await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: replyMarkup });
        return;
      } catch (err) {
        if (isNotModifiedError(err)) return;
      }
    } else {
      try {
        await ctx.deleteMessage();
      } catch {
        // ignore
      }
    }
  }

  await ctx.reply(text, { parse_mode: 'HTML', reply_markup: replyMarkup });
}

export async function renderProductCard(ctx, category, index, { edit = false, photoIndex = 0, productsList = null } = {}) {
  const products = productsList || (await getProductsByCategory(category));
  if (products.length === 0) {
    if (edit) {
      await ctx.answerCallbackQuery({ text: 'В этой категории пока нет товаров', show_alert: true });
    } else {
      await ctx.reply('В этой категории пока нет товаров.');
    }
    return;
  }

  const safeIndex = ((index % products.length) + products.length) % products.length;
  const product = products[safeIndex];
  const images = Array.isArray(product.images) && product.images.length > 0
    ? product.images
    : (product.image_url ? [product.image_url] : []);
  const safePhotoIdx = images.length > 0 ? ((photoIndex % images.length) + images.length) % images.length : 0;
  const activeImage = images[safePhotoIdx] || '';

  const caption = formatProductCaption(product, safeIndex, products.length, safePhotoIdx);
  const replyMarkup = productCarouselKeyboard(product, category, safeIndex, products.length, safePhotoIdx);

  if (edit && ctx.callbackQuery?.message) {
    const currentMsgHasPhoto = Boolean(ctx.callbackQuery.message.photo?.length);

    if (activeImage && currentMsgHasPhoto) {
      try {
        await ctx.editMessageMedia(
          {
            type: 'photo',
            media: activeImage,
            caption,
            parse_mode: 'HTML',
          },
          { reply_markup: replyMarkup }
        );
        return;
      } catch (err) {
        if (isNotModifiedError(err)) return;
      }
    }

    if (!activeImage && !currentMsgHasPhoto) {
      try {
        await ctx.editMessageText(caption, { parse_mode: 'HTML', reply_markup: replyMarkup });
        return;
      } catch (err) {
        if (isNotModifiedError(err)) return;
      }
    }

    try {
      await ctx.deleteMessage();
    } catch {
      // ignore
    }
  }

  if (activeImage) {
    try {
      await ctx.replyWithPhoto(activeImage, {
        caption,
        parse_mode: 'HTML',
        reply_markup: replyMarkup,
      });
      return;
    } catch (err) {
      console.warn(`Не удалось отправить фото товара #${product.id}:`, err?.message || err);
    }
  }

  await ctx.reply(caption, { parse_mode: 'HTML', reply_markup: replyMarkup });
}

export async function searchConversation(conversation, ctx) {
  const cancelKb = new Keyboard().text('❌ Отмена').resized();
  await ctx.reply(
    [
      '<b>🔎 ПОИСК ПО КАТАЛОГУ</b>',
      '',
      '<blockquote>Введите бренд, модель, категорию или цвет — я сразу покажу подходящие карточки.</blockquote>',
      '<i>Например: Nike, Corteiz, UGG, худи, куртка, чёрный</i>',
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: cancelKb }
  );

  const qCtx = await conversation.wait();
  const query = qCtx.message?.text?.trim();
  if (!query || query === '❌ Отмена' || ALL_MENU_TEXTS.has(query)) {
    await ctx.reply('Поиск закрыт.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const results = await conversation.external(() => searchProducts(query));
  if (results.length === 0) {
    await ctx.reply(
      `По запросу «<b>${escapeHtml(query)}</b>» ничего не найдено.\n\n` +
        'Попробуйте другое слово или нажмите <b>«📸 Поиск по фото»</b> — найдём и привезём нужную вещь под заказ!',
      { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
    );
    return;
  }

  await ctx.reply(`Найдено товаров: <b>${results.length}</b>`, {
    parse_mode: 'HTML',
    reply_markup: mainMenuKeyboard(),
  });

  // Показываем до 3 первых найденных карточек напрямую (с рабочими кнопками размеров!)
  const toShow = results.slice(0, 3);
  for (let i = 0; i < toShow.length; i++) {
    await renderProductCard(ctx, 'ALL', i, { edit: false, photoIndex: 0, productsList: toShow });
  }
  if (results.length > 3) {
    await ctx.reply(
      `Показаны первые 3 из ${results.length}. Уточните запрос или откройте <b>👟 Каталог</b>.`,
      { parse_mode: 'HTML' }
    );
  }
}

export function registerCatalogHandlers(bot) {
  bot.hears(MENU_MATCHERS.CATALOG, async (ctx) => {
    await showCategoriesMenu(ctx);
  });

  bot.command('catalog', async (ctx) => {
    await showCategoriesMenu(ctx);
  });

  bot.hears(MENU_MATCHERS.SEARCH, async (ctx) => {
    await ctx.conversation.enter('search');
  });

  bot.command('search', async (ctx) => {
    await ctx.conversation.enter('search');
  });

  bot.callbackQuery('search:start', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.conversation.enter('search');
  });

  bot.callbackQuery('cat_menu', async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCategoriesMenu(ctx, { edit: true });
  });

  bot.callbackQuery(/^cat:(.+)$/, async (ctx) => {
    const category = ctx.match[1];
    await ctx.answerCallbackQuery();
    await renderProductCard(ctx, category, 0, { edit: true, photoIndex: 0 });
  });

  bot.callbackQuery(/^nav:(.+):(\d+)$/, async (ctx) => {
    const category = ctx.match[1];
    const index = Number(ctx.match[2]);
    await ctx.answerCallbackQuery();
    await renderProductCard(ctx, category, index, { edit: true, photoIndex: 0 });
  });

  bot.callbackQuery(/^pic:(.+):(\d+):(\d+)$/, async (ctx) => {
    const category = ctx.match[1];
    const index = Number(ctx.match[2]);
    const photoIndex = Number(ctx.match[3]);
    await ctx.answerCallbackQuery();
    await renderProductCard(ctx, category, index, { edit: true, photoIndex });
  });

  bot.callbackQuery(/^add:(\d+):(.+)$/, async (ctx) => {
    const productId = Number(ctx.match[1]);
    const size = ctx.match[2];
    const result = await addToCart(ctx.from.id, productId, size);

    if (result.ok) {
      await ctx.answerCallbackQuery({ text: `Добавлено в корзину (${size}) ✅` });
      return;
    }

    if (result.reason === 'max_stock') {
      await ctx.answerCallbackQuery({
        text: `Максимум в наличии: ${result.stock} шт.`,
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: 'К сожалению, этот размер уже закончился.',
      show_alert: true,
    });
  });

  bot.callbackQuery('noop', async (ctx) => {
    await ctx.answerCallbackQuery();
  });
}
