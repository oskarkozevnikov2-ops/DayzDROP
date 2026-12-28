import http from 'node:http';
import { Bot, GrammyError, HttpError, session } from 'grammy';
import { conversations, createConversation } from '@grammyjs/conversations';
import { config, validateConfig } from './config.js';
import { initDatabase, db } from './db.js';
import { registerAdminHandlers, newProductConversation } from './handlers/admin.js';
import { registerCartHandlers } from './handlers/cart.js';
import { registerCatalogHandlers, showCategoriesMenu } from './handlers/catalog.js';
import { checkoutConversation, registerCheckoutHandlers } from './handlers/checkout.js';
import { registerOrdersHandlers } from './handlers/orders.js';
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

  // Старт и выбор формата (Mini App или бот)
  bot.command('start', async (ctx) => {
    const u = ctx.from;
    if (u?.id) {
      const now = new Date().toISOString();
      db.execute({
        sql: `INSERT INTO subscribers (telegram_id, client_id, username, first_name, last_name, phone, subscribed, last_seen_at, created_at)
              VALUES (?, ?, ?, ?, ?, '', 1, ?, ?)
              ON CONFLICT(telegram_id) DO UPDATE SET
                username = CASE WHEN excluded.username != '' THEN excluded.username ELSE subscribers.username END,
                first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE subscribers.first_name END,
                last_name = CASE WHEN excluded.last_name != '' THEN excluded.last_name ELSE subscribers.last_name END,
                last_seen_at = excluded.last_seen_at`,
        args: [String(u.id), `tg_${u.id}`, u.username || '', u.first_name || '', u.last_name || '', now, now],
      }).catch(() => {});
    }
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
        '• <b>🤖 Через бота</b> — быстрый заказ по кнопкам прямо в этом чате',
      ].join('\n'),
      {
        parse_mode: 'HTML',
        reply_markup: entryChoiceKeyboard(config.webAppUrl),
      }
    );
  });

  bot.callbackQuery('entry:bot', async (ctx) => {
    await ctx.answerCallbackQuery();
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
        '• Переводом на карту (Click / Payme) с фото чека',
        '• Наличными при получении',
        '',
        '<b>📦 Отслеживание:</b>',
        'Статус каждого заказа обновляется в разделе <b>«📦 Мои заказы»</b> и приходит уведомлением сюда.',
      ].join('\n'),
      { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
    );
  });

  // Команда отмены на всякий случай вне диалога
  bot.hears('❌ Отмена', async (ctx) => {
    await ctx.reply('Главное меню Dayz Drop.', { reply_markup: mainMenuKeyboard() });
  });

  // Регистрация всех обработчиков
  registerCatalogHandlers(bot);
  registerCartHandlers(bot);
  registerCheckoutHandlers(bot);
  registerOrdersHandlers(bot);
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
    if (healthServer) healthServer.close();
    bot.stop();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  // Регистрация команд в меню Telegram (не критично при ошибке сети)
  bot.api
    .setMyCommands([
      { command: 'start', description: 'Главное меню' },
      { command: 'catalog', description: 'Открыть каталог' },
      { command: 'cart', description: 'Моя корзина' },
      { command: 'orders', description: 'Мои заказы' },
      { command: 'new_product', description: 'Добавить товар (админ)' },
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
