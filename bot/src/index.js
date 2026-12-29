import http from 'node:http';
import { Bot, GrammyError, HttpError, session } from 'grammy';
import { conversations, createConversation } from '@grammyjs/conversations';
import { config, validateConfig } from './config.js';
import { initDatabase, registerSubscriber, syncProductsFromSupabase } from './db.js';
import {
  broadcastConversation,
  newProductConversation,
  registerAdminHandlers,
} from './handlers/admin.js';
import { registerCartHandlers } from './handlers/cart.js';
import {
  registerCatalogHandlers,
  searchConversation,
  showCategoriesMenu,
} from './handlers/catalog.js';
import { registerChannelHandlers } from './handlers/channel.js';
import { checkoutConversation, registerCheckoutHandlers } from './handlers/checkout.js';
import { registerOrdersHandlers } from './handlers/orders.js';
import { registerSupportHandlers, supportConversation } from './handlers/support.js';
import { entryChoiceKeyboard, mainMenuKeyboard, MENU_BUTTONS } from './keyboards.js';
import { escapeHtml } from './utils.js';

async function bootstrap() {
  validateConfig();

  console.log('Подключение к базе данных и выполнение миграций...');
  await initDatabase();
  console.log('База данных готова.');

  const bot = new Bot(config.botToken);

  // Сессии и диалоги
  bot.use(session({ initial: () => ({}) }));
  bot.use(conversations());
  bot.use(createConversation(checkoutConversation, 'checkout'));
  bot.use(createConversation(newProductConversation, 'new_product'));
  bot.use(createConversation(searchConversation, 'search'));
  bot.use(createConversation(supportConversation, 'support'));
  bot.use(createConversation(broadcastConversation, 'broadcast'));

  // Старт и выбор формата (Mini App или бот)
  bot.command('start', async (ctx) => {
    registerSubscriber(ctx.from).catch(() => {});

    const firstName = ctx.from?.first_name ? `, ${escapeHtml(ctx.from.first_name)}` : '';
    await ctx.reply(
      [
        `<b>DAYZ DROP${firstName ? ` · Привет${firstName}!` : ''}</b>`,
        '━━━━━━━━━━━━━━━━',
        '',
        'Кроссовки, одежда и аксессуары с доставкой по Ташкенту и Узбекистану.',
        '',
        '<b>Как удобнее сделать заказ?</b>',
        '• <b>📱 Mini App</b> — полный каталог в удобном веб-формате прямо внутри Telegram',
        '• <b>🤖 Через бота</b> — быстрый заказ, поиск и поддержка прямо в этом чате',
      ].join('\n'),
      {
        parse_mode: 'HTML',
        reply_markup: entryChoiceKeyboard(config.webAppUrl),
      }
    );
  });

  bot.callbackQuery('entry:bot', async (ctx) => {
    await ctx.answerCallbackQuery();
    registerSubscriber(ctx.from).catch(() => {});
    try {
      await ctx.deleteMessage();
    } catch {
      // ignore
    }
    await ctx.reply('Отлично! Пользуйтесь меню внизу экрана 👇', {
      reply_markup: mainMenuKeyboard(),
    });
    await showCategoriesMenu(ctx);
  });

  bot.callbackQuery('entry:miniapp_unset', async (ctx) => {
    await ctx.answerCallbackQuery({
      text: 'Ссылка на Mini App ещё не указана в .env (WEBAPP_URL).',
      show_alert: true,
    });
  });

  // Информация о доставке и оплате
  bot.hears(MENU_BUTTONS.INFO, async (ctx) => {
    await ctx.reply(
      [
        '<b>ℹ️ Доставка и оплата — Dayz Drop</b>',
        '━━━━━━━━━━━━━━━━',
        '',
        '<b>🚚 Доставка:</b>',
        '• <b>Ташкент</b> — курьером в день заказа или на следующий день',
        '• <b>Узбекистан</b> — почтой / BTS (1–3 дня)',
        '',
        '<b>💳 Оплата:</b>',
        '• Переводом на карту (Uzcard / Humo / Click / Payme) с фото чека',
        '• Наличными при получении',
        '',
        '<b>🏷 Промокоды:</b>',
        'Можно ввести при оформлении заказа для получения скидки.',
        '',
        '<b>📦 Отслеживание:</b>',
        'Статус каждого заказа обновляется в разделе <b>«📦 Мои заказы»</b> и приходит уведомлением сюда.',
      ].join('\n'),
      { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
    );
  });

  // Команда отмены вне диалога
  bot.hears('❌ Отмена', async (ctx) => {
    await ctx.reply('Главное меню Dayz Drop.', { reply_markup: mainMenuKeyboard() });
  });

  // Регистрация всех обработчиков
  registerChannelHandlers(bot);
  registerCatalogHandlers(bot);
  registerCartHandlers(bot);
  registerCheckoutHandlers(bot);
  registerOrdersHandlers(bot);
  registerSupportHandlers(bot);
  registerAdminHandlers(bot);

  // Обработка ошибок
  bot.catch((err) => {
    const ctx = err.ctx;
    console.error(`Ошибка при обработке update ${ctx?.update?.update_id}:`);
    const e = err.error;
    if (e instanceof GrammyError) {
      console.error('Ошибка Telegram API:', e.description);
    } else if (e instanceof HttpError) {
      console.error('Сетевая ошибка связи с Telegram:', e);
    } else {
      console.error('Непредвиденная ошибка:', e);
    }
  });

  // Периодическая автосинхронизация каталога с Supabase каждые 15 минут
  const syncTimer = setInterval(() => {
    syncProductsFromSupabase()
      .then((res) => {
        if (res.ok) console.log(`[Auto-Sync] Каталог обновлён из Supabase (${res.count} товаров).`);
      })
      .catch((err) => console.warn('[Auto-Sync] Ошибка:', err?.message || err));
  }, 15 * 60 * 1000);
  syncTimer.unref?.();

  // Лёгкий HTTP health-check сервер для запуска на Render как бесплатный Web Service
  const port = Number(process.env.PORT || 0);
  let healthServer = null;
  if (port > 0) {
    healthServer = http.createServer((req, res) => {
      if (req.url === '/health' || req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Dayz Drop Telegram Bot is running');
        return;
      }
      res.writeHead(404);
      res.end('Not Found');
    });
    healthServer.listen(port, () => {
      console.log(`Health-check сервер запущен на порту ${port}`);
    });
  }

  // Корректное завершение (graceful shutdown)
  const shutdown = (signal) => {
    console.log(`\nПолучен сигнал ${signal}. Останавливаем бота...`);
    clearInterval(syncTimer);
    if (healthServer) healthServer.close();
    bot.stop();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  // Регистрация команд в меню Telegram
  bot.api
    .setMyCommands([
      { command: 'start', description: 'Главное меню / выбор формата' },
      { command: 'catalog', description: 'Открыть каталог' },
      { command: 'search', description: 'Поиск товара' },
      { command: 'cart', description: 'Моя корзина' },
      { command: 'orders', description: 'Мои заказы' },
      { command: 'support', description: 'Поддержка / поиск по фото' },
      { command: 'admin', description: 'Админ-панель (для админов)' },
    ])
    .catch((err) => console.warn('Не удалось обновить список команд:', err?.message || err));

  console.log('Запуск Dayz Drop Telegram Bot (long polling)...');
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Бот @${botInfo.username} успешно запущен.`);
    },
  });
}

bootstrap().catch((err) => {
  console.error('Критическая ошибка запуска бота:', err?.message || err);
  process.exit(1);
});
