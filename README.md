# Dayz Drop (Supabase + Turso)

Гибридная архитектура:
- **Товары и админ-панель (`index.html`, `admin.html`)** — работают как раньше через **Supabase** (`supabase-config.js`).
- **Заказы и оплата (`POST /api/orders`)** — сохраняются в **Turso** (таблица `orders`).

## Настройка Turso

В `.env` указываются:

```env
TURSO_DATABASE_URL=libsql://your-db-your-org.turso.io
TURSO_AUTH_TOKEN=your-turso-auth-token
PORT=3000
```

## Запуск

```bash
npm install
npm start
```

- Витрина: `http://localhost:3000/`
- Админ-панель: `http://localhost:3000/admin.html`
