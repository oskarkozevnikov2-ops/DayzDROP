# Dayz Drop (Supabase + Turso)

🌐 **Живой сайт (Netlify):** https://dayz-drop.netlify.app  
🛠️ **Админ-панель:** https://dayz-drop.netlify.app/admin.html

Гибридная архитектура:
- **Товары и админ-панель (`index.html`, `admin.html`)** — работают через **Supabase** (`supabase-config.js`).
- **Заказы и оплата (`POST /api/orders`)** — сохраняются в **Turso** (таблица `orders`) через Netlify Functions (`netlify/functions/orders.js`) и локальный Express-сервер (`server.js`).

## Настройка Turso

В `.env` (и в Environment Variables на Netlify) указываются:

```env
TURSO_DATABASE_URL=libsql://your-db-your-org.turso.io
TURSO_AUTH_TOKEN=your-turso-auth-token
PORT=3000
```

## Локальный запуск

```bash
npm install
npm start
```

- Витрина: `http://localhost:3000/`
- Админ-панель: `http://localhost:3000/admin.html`
