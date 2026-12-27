import { getUserOrders } from '../db.js';
import { MENU_BUTTONS } from '../keyboards.js';
import { formatUserOrderCard } from '../utils.js';

export async function showUserOrders(ctx) {
  const orders = await getUserOrders(ctx.from.id, 5);

  if (orders.length === 0) {
    await ctx.reply(
      '<b>📦 Мои заказы</b>\n\nУ вас пока нет оформленных заказов. Загляните в каталог Dayz Drop!',
      { parse_mode: 'HTML' }
    );
    return;
  }

  const cards = orders.map((order) => formatUserOrderCard(order)).join('\n\n━━━━━━━━━━━━━━━━\n\n');
  await ctx.reply(`<b>📦 Ваши последние заказы</b>\n━━━━━━━━━━━━━━━━\n\n${cards}`, { parse_mode: 'HTML' });
}

export function registerOrdersHandlers(bot) {
  bot.hears(MENU_BUTTONS.ORDERS, async (ctx) => {
    await showUserOrders(ctx);
  });

  bot.command('orders', async (ctx) => {
    await showUserOrders(ctx);
  });
}
