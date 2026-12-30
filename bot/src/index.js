import http from 'node:http';
import { Bot, GrammyError, HttpError, session } from 'grammy';
import { conversations, createConversation } from '@grammyjs/conversations';
import { config, validateConfig } from './config.js';
import { initDatabase, registerSubscriber, syncProductsFromSupabase } from './db.js';
import {
  broadcastConversation,
  newProductConversation,
  registerAdminHandlers,
  startBonusNotificationsWatcher,
  startMiniAppOrdersWatcher,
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
import { entryChoiceKeyboard, mainMenuKeyboard, MENU_MATCHERS } from './keyboards.js';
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

  const infoMessageHtml = [
    '<b>✨ ДОСТАВКА И ОПЛАТА · DAYZ DROP</b>',
    '',
    '<blockquote>Оригинальный стритвир, лимитированные кроссовки и аксессуары с быстрой доставкой до двери.</blockquote>',
    '',
    '🚚 <b>Доставка</b>',
    '• <b>Ташкент</b> — курьером в день заказа или на следующий день',
    '• <b>По Узбекистану</b> — экспресс-почтой / BTS (1–3 дня)',
    '',
    '💳 <b>Оплата</b>',
    '• Переводом на карту (<b>Uzcard · Humo · Click · Payme</b>) со скриншотом чека',
    '• Наличными курьеру при получении',
    '',
    '🏷 <b>Привилегии и сервис</b>',
    '• Промокоды применяются прямо при оформлении заказа',
    '• Статус каждого заказа отслеживается в разделе <b>«🧾 Мои заказы»</b>',
    '• Не нашли нужную пару? Нажмите <b>«📸 Поиск по фото»</b> — привезём под вас',
  ].join('\n');

  // Старт: сразу обновляем нижнюю клавиатуру на новый дизайн и показываем карточку выбора
  bot.command('start', async (ctx) => {
    registerSubscriber(ctx.from).catch(() => {});

    const firstName = ctx.from?.first_name ? `, ${escapeHtml(ctx.from.first_name)}` : '';
    await ctx.reply(`<b>✦ DAYZ DROP</b>  ·  Добро пожаловать${firstName}!`, {
      parse_mode: 'HTML',
      reply_markup: mainMenuKeyboard(config.webAppUrl),
    });

    await ctx.reply(
      [
        '<b>STREETWEAR &amp; SNEAKERS BOUTIQUE</b>',
        '',
        '<blockquote>Лимитированные дропы, одежда и аксессуары с доставкой по Ташкенту и всему Узбекистану.</blockquote>',
        '',
        '⚡ <b>Mini App</b> — интерактивная витрина со всеми цветами и фото прямо в Telegram',
        '🖤 <b>Каталог в боте</b> — быстрый выбор размеров, корзина и заказ в пару кликов',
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
    await showCategoriesMenu(ctx, { edit: true });
  });

  bot.callbackQuery('entry:miniapp_unset', async (ctx) => {
    await ctx.answerCallbackQuery({
      text: 'Ссылка на Mini App ещё не указана в .env (WEBAPP_URL).',
      show_alert: true,
    });
  });

  bot.callbackQuery('info:open', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(infoMessageHtml, { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() });
  });

  // Информация о доставке и оплате
  bot.hears(MENU_MATCHERS.INFO, async (ctx) => {
    await ctx.reply(infoMessageHtml, { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() });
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

  // Отслеживание новых заказов из Mini App и начислений бонусов DAYZDROP CLUB
  const ordersWatcherTimer = startMiniAppOrdersWatcher(bot, 12_000);
  const bonusWatcherTimer = startBonusNotificationsWatcher(bot, 10_000);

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
    clearInterval(ordersWatcherTimer);
    clearInterval(bonusWatcherTimer);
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
