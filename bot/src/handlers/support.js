import { Keyboard } from 'grammy';
import { getAdminChatIds } from '../config.js';
import { ALL_MENU_TEXTS, mainMenuKeyboard, MENU_BUTTONS } from '../keyboards.js';
import { escapeHtml } from '../utils.js';

export async function supportConversation(conversation, ctx) {
  const cancelKb = new Keyboard().text('❌ Отмена').resized();

  await ctx.reply(
    [
      '<b>💬 Поддержка / Поиск по фото</b>',
      '━━━━━━━━━━━━━━━━',
      '',
      'Напишите ваш вопрос или отправьте <b>фото кроссовок / одежды</b>, которые вы ищете (можно с подписью и нужным размером).',
      '',
      'Менеджер Dayz Drop получит сообщение и ответит вам лично.',
    ].join('\n'),
    { parse_mode: 'HTML', reply_markup: cancelKb }
  );

  const msgCtx = await conversation.wait();
  const text = msgCtx.message?.text?.trim() || msgCtx.message?.caption?.trim() || '';
  const photo = msgCtx.message?.photo?.length
    ? msgCtx.message.photo[msgCtx.message.photo.length - 1].file_id
    : '';

  if ((!text && !photo) || text === '❌ Отмена' || ALL_MENU_TEXTS.has(text)) {
    await ctx.reply('Обращение отменено.', { reply_markup: mainMenuKeyboard() });
    return;
  }

  const user = ctx.from;
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'Клиент';
  const username = user?.username ? `@${user.username}` : `ID: ${user?.id}`;

  const header = photo ? '<b>📸 Запрос на поиск по фото</b>' : '<b>💬 Новое обращение в поддержку</b>';
  const adminText = [
    header,
    '━━━━━━━━━━━━━━━━',
    `👤 <b>Клиент:</b> ${escapeHtml(fullName)} (${escapeHtml(username)})`,
    `🆔 <code>${user?.id}</code>`,
    text ? `\n📝 <b>Сообщение:</b>\n${escapeHtml(text)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const adminIds = getAdminChatIds();
  await conversation.external(async () => {
    for (const chatId of adminIds) {
      try {
        if (photo) {
          await ctx.api.sendPhoto(chatId, photo, { caption: adminText, parse_mode: 'HTML' });
        } else {
          await ctx.api.sendMessage(chatId, adminText, { parse_mode: 'HTML' });
        }
      } catch (err) {
        console.warn(`Не удалось переслать обращение админу ${chatId}:`, err?.message || err);
      }
    }
  });

  await ctx.reply(
    '✅ <b>Сообщение отправлено менеджеру!</b>\n\nМы свяжемся с вами в ближайшее время.',
    { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() }
  );
}

export function registerSupportHandlers(bot) {
  bot.hears(MENU_BUTTONS.SUPPORT, async (ctx) => {
    await ctx.conversation.enter('support');
  });

  bot.command('support', async (ctx) => {
    await ctx.conversation.enter('support');
  });
}
