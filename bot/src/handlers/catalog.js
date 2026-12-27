import { addToCart, getCategories, getProductsByCategory } from '../db.js';
import { categoriesKeyboard, MENU_BUTTONS, productCarouselKeyboard } from '../keyboards.js';
import { formatProductCaption } from '../utils.js';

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

  const text = [
    '<b>👟 Каталог Dayz Drop</b>',
    '━━━━━━━━━━━━━━━━',
    '',
    'Выберите категорию — откроется удобная карусель с фото, описанием и размерами:',
  ].join('\n');
  const replyMarkup = categoriesKeyboard(categories, counts);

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
      // Нельзя заменить фото-сообщение на текст через editMessageText — удаляем и отправляем новое
      try {
        await ctx.deleteMessage();
      } catch {
        // ignore
      }
    }
  }

  await ctx.reply(text, { parse_mode: 'HTML', reply_markup: replyMarkup });
}

async function renderProductCard(ctx, category, index, { edit = false } = {}) {
  const products = await getProductsByCategory(category);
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
  const caption = formatProductCaption(product, safeIndex, products.length);
  const replyMarkup = productCarouselKeyboard(product, category, safeIndex, products.length);

  if (edit && ctx.callbackQuery?.message) {
    const currentMsgHasPhoto = Boolean(ctx.callbackQuery.message.photo?.length);

    if (product.image_url && currentMsgHasPhoto) {
      try {
        await ctx.editMessageMedia(
          {
            type: 'photo',
            media: product.image_url,
            caption,
            parse_mode: 'HTML',
          },
          { reply_markup: replyMarkup }
        );
        return;
      } catch (err) {
        if (isNotModifiedError(err)) return;
        // Fallback ниже, если Telegram не смог загрузить изображение
      }
    }

    if (!product.image_url && !currentMsgHasPhoto) {
      try {
        await ctx.editMessageText(caption, { parse_mode: 'HTML', reply_markup: replyMarkup });
        return;
      } catch (err) {
        if (isNotModifiedError(err)) return;
      }
    }

    // Если тип сообщения меняется (текст -> фото или фото -> текст), переотправляем
    try {
      await ctx.deleteMessage();
    } catch {
      // ignore
    }
  }

  if (product.image_url) {
    try {
      await ctx.replyWithPhoto(product.image_url, {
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

export function registerCatalogHandlers(bot) {
  bot.hears(MENU_BUTTONS.CATALOG, async (ctx) => {
    await showCategoriesMenu(ctx);
  });

  bot.command('catalog', async (ctx) => {
    await showCategoriesMenu(ctx);
  });

  bot.callbackQuery('cat_menu', async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCategoriesMenu(ctx, { edit: true });
  });

  bot.callbackQuery(/^cat:(.+)$/, async (ctx) => {
    const category = ctx.match[1];
    await ctx.answerCallbackQuery();
    await renderProductCard(ctx, category, 0, { edit: true });
  });

  bot.callbackQuery(/^nav:(.+):(\d+)$/, async (ctx) => {
    const category = ctx.match[1];
    const index = Number(ctx.match[2]);
    await ctx.answerCallbackQuery();
    await renderProductCard(ctx, category, index, { edit: true });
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
