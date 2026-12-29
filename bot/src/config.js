import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Загружаем корневой .env (на один уровень выше /bot)
const rootEnvPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: rootEnvPath });
// Подстраховка: если .env лежит внутри /bot
dotenv.config({ path: path.resolve(__dirname, '../.env') });

function pickToken(...values) {
  for (const raw of values) {
    const val = (raw || '').trim();
    if (!val) continue;
    // Игнорируем дефолтный шаблон из .env.example
    if (val.includes('your_order_bot_token_here') || val.startsWith('1234567890:')) continue;
    return val;
  }
  return '';
}

export const config = {
  botToken: pickToken(process.env.ORDER_BOT_TOKEN, process.env.TELEGRAM_BOT_TOKEN),
  adminChatId: (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim(),
  channelId: (process.env.CHANNEL_ID || '').trim(),
  tursoUrl: (process.env.TURSO_DATABASE_URL || '').trim() || `file:${path.resolve(__dirname, '../data/dayzdrop.db')}`,
  tursoAuthToken: (process.env.TURSO_AUTH_TOKEN || '').trim() || undefined,
  supabaseUrl: (process.env.SUPABASE_URL || 'https://ybrwrqauestyfjigjngy.supabase.co').trim().replace(/\/$/, ''),
  supabaseAnonKey: (
    process.env.SUPABASE_ANON_KEY || 'sb_publishable_oQjPT4yvuRevEQtoKr8I-A_QVAPj2XV'
  ).trim(),
  supabaseServiceRoleKey: (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim(),
  supabaseStorageBucket: (process.env.SUPABASE_STORAGE_BUCKET || 'product-images').trim(),
  cloudinaryCloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
  cloudinaryUploadPreset: (process.env.CLOUDINARY_UPLOAD_PRESET || '').trim(),
  imgbbApiKey: (process.env.IMGBB_API_KEY || '').trim(),
  paymentCardInfo: (
    process.env.PAYMENT_CARD_INFO ||
    '8600 0000 0000 0000 — Dayz Drop (Click / Payme)\nПосле перевода отправьте скриншот или фото чека.'
  ).replace(/\\n/g, '\n'),
  currency: (process.env.CURRENCY || 'сум').trim(),
  webAppUrl: (process.env.WEBAPP_URL || process.env.SITE_URL || process.env.MINI_APP_URL || '')
    .trim()
    .replace(/\/$/, ''),
  defaultCategories: ['Кроссовки', 'Одежда', 'Аксессуары'],
  promoDiscounts: {
    DAYZ10: 0.1,
    OSKAR10: 0.1,
  },
};

export function getAdminChatIds() {
  if (!config.adminChatId) return [];
  return config.adminChatId
    .split(/[\s,;]+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

export function isAdmin(userId, chatId) {
  const adminIds = getAdminChatIds();
  if (!adminIds.length) return false;
  return adminIds.includes(String(userId)) || (chatId !== undefined && adminIds.includes(String(chatId)));
}

export function validateConfig() {
  if (!config.botToken) {
    throw new Error(
      'Не найден токен бота. Укажите ORDER_BOT_TOKEN или TELEGRAM_BOT_TOKEN в корневом .env файле.'
    );
  }
}
