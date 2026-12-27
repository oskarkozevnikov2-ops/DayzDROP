# Dayz Drop (Render + Supabase + Turso)

Гибридная архитектура интернет-магазина одежды, кроссовок и аксессуаров (сайт + Telegram Mini App + админ-панель):
- **Хостинг и API (`server.js`, `render.yaml`)** — Node.js / Express на **Render**.
- **Каталог, отзывы, поиск по фото, чат и вход в админку** — **Supabase** (`supabase-config.js`).
- **Заказы и статусы (`GET/POST/PATCH/DELETE /api/orders`)** — **Turso / libSQL** (локально SQLite `local.db`).
- **Уведомления администратору (`/api/notify`)** — Telegram Bot API (`lib/telegram.js`).

## Переменные окружения

В `.env` (и в Environment Variables на Render) указываются:

```env
TURSO_DATABASE_URL=libsql://your-db-your-org.turso.io
TURSO_AUTH_TOKEN=your-turso-auth-token
TELEGRAM_BOT_TOKEN=your-telegram-bot-token
TELEGRAM_ADMIN_CHAT_ID=your-telegram-admin-chat-id
PORT=3000
```

## Локальный запуск

```bash
npm install
npm start
```

- Витрина: `http://localhost:3000/`
- Админ-панель: `http://localhost:3000/admin`
