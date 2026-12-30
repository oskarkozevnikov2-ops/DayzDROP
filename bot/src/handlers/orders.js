import { getUserOrders } from '../db.js';
import { MENU_MATCHERS } from '../keyboards.js';
import { formatUserOrderCard } from '../utils.js';

export async function showUserOrders(ctx) {
  const orders = await getUserOrders(ctx.from.id, 5);

  if (orders.length === 0) {
    await ctx.reply(
      [
        '<b>🧾 МОИ ЗАКАЗЫ</b>',
        '',
        '<blockquote>У вас пока нет оформленных заказов. Загляните в каталог или откройте витрину Mini App!</blockquote>',
      ].join('\n'),
      { parse_mode: 'HTML' }
    );
    return;
  }

  const cards = orders.map((order) => `<blockquote>${formatUserOrderCard(order)}</blockquote>`).join('\n\n');
  await ctx.reply(`<b>🧾 ВАШИ ПОСЛЕДНИЕ ЗАКАЗЫ</b>\n\n${cards}`, { parse_mode: 'HTML' });
}

export function registerOrdersHandlers(bot) {
  bot.hears(MENU_MATCHERS.ORDERS, async (ctx) => {
    await showUserOrders(ctx);
  });

  bot.command('orders', async (ctx) => {
    await showUserOrders(ctx);
  });
}
