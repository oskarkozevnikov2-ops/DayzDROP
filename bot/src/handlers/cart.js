import { clearCart, getCart, removeCartItem, updateCartItemQty } from '../db.js';
import { cartKeyboard, MENU_MATCHERS } from '../keyboards.js';
import { formatCartText } from '../utils.js';

function isNotModifiedError(err) {
  return String(err?.description || err?.message || '').toLowerCase().includes('message is not modified');
}

export async function showCart(ctx, { edit = false } = {}) {
  const cart = await getCart(ctx.from.id);
  const text = formatCartText(cart);
  const replyMarkup = cartKeyboard(cart);

  if (edit && ctx.callbackQuery?.message) {
    try {
      await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: replyMarkup });
      return;
    } catch (err) {
      if (isNotModifiedError(err)) return;
    }
  }

  await ctx.reply(text, { parse_mode: 'HTML', reply_markup: replyMarkup });
}

export function registerCartHandlers(bot) {
  bot.hears(MENU_MATCHERS.CART, async (ctx) => {
    await showCart(ctx);
  });

  bot.command('cart', async (ctx) => {
    await showCart(ctx);
  });

  bot.callbackQuery(/^cart:inc:(\d+)$/, async (ctx) => {
    const itemId = Number(ctx.match[1]);
    const res = await updateCartItemQty(ctx.from.id, itemId, 1);

    if (!res.ok) {
      if (res.reason === 'max_stock') {
        await ctx.answerCallbackQuery({
          text: `Больше нет в наличии (максимум ${res.stock} шт.)`,
          show_alert: true,
        });
      } else {
        await ctx.answerCallbackQuery({ text: 'Позиция не найдена' });
      }
      return;
    }

    await ctx.answerCallbackQuery();
    await showCart(ctx, { edit: true });
  });

  bot.callbackQuery(/^cart:dec:(\d+)$/, async (ctx) => {
    const itemId = Number(ctx.match[1]);
    await updateCartItemQty(ctx.from.id, itemId, -1);
    await ctx.answerCallbackQuery();
    await showCart(ctx, { edit: true });
  });

  bot.callbackQuery(/^cart:del:(\d+)$/, async (ctx) => {
    const itemId = Number(ctx.match[1]);
    await removeCartItem(ctx.from.id, itemId);
    await ctx.answerCallbackQuery({ text: 'Позиция удалена' });
    await showCart(ctx, { edit: true });
  });

  bot.callbackQuery('cart:open', async (ctx) => {
    await ctx.answerCallbackQuery();
    try {
      await ctx.deleteMessage();
    } catch {
      // ignore
    }
    await showCart(ctx);
  });

  bot.callbackQuery('cart:clear', async (ctx) => {
    await clearCart(ctx.from.id);
    await ctx.answerCallbackQuery({ text: 'Корзина очищена' });
    await showCart(ctx, { edit: true });
  });
}
