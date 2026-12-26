// Избранное (❤️) и история заказов клиента («Мои заказы») + фоновые уведомления менеджеру в Telegram
const FAV_STORAGE_KEY = 'dayz_drop_favorites_v1';
const MY_ORDERS_STORAGE_KEY = 'dayz_drop_my_orders_v1';

const dayzFavorites = (() => {
  const loadIds = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  };
  const set = new Set(loadIds());

  const persist = () => {
    try { localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(Array.from(set))); } catch { /* ignore */ }
  };

  const syncBadges = () => {
    const n = set.size;
    ['fav-tab-count', 'settings-fav-count', 'profile-fav-count'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = String(n);
      el.classList.toggle('hidden', n === 0);
    });
    document.querySelectorAll('[data-fav-id]').forEach((btn) => {
      const liked = set.has(String(btn.dataset.favId));
      btn.setAttribute('aria-pressed', String(liked));
      btn.classList.toggle('is-liked', liked);
      const svg = btn.querySelector('svg');
      if (svg) {
        svg.setAttribute('fill', liked ? 'currentColor' : 'none');
        svg.classList.toggle('text-rose-500', liked);
      }
    });
  };

  const toggle = (productId) => {
    const id = String(productId || '').trim();
    if (!id) return false;
    const added = !set.has(id);
    if (added) set.add(id);
    else set.delete(id);
    persist();
    if (typeof tgMiniApp !== 'undefined') tgMiniApp.haptic('selection');
    syncBadges();
    if (typeof state !== 'undefined' && state.categoryTab === 'favorites') {
      if (typeof spinShutterApi !== 'undefined') spinShutterApi?.refresh();
      if (state.viewMode === 'grid' && typeof renderCatalogGrid === 'function') renderCatalogGrid();
    }
    return added;
  };

  return {
    has: (id) => set.has(String(id)),
    toggle,
    count: () => set.size,
    listIds: () => Array.from(set),
    syncBadges,
  };
})();

const dayzOrders = (() => {
  const STATUS_BADGES = {
    new: { text: '🆕 Новый', cls: 'border-sky-400/35 bg-sky-500/15 text-sky-300' },
    processing: { text: '📦 В обработке', cls: 'border-amber-400/35 bg-amber-500/15 text-amber-300' },
    shipped: { text: '🚚 У курьера', cls: 'border-purple-400/35 bg-purple-500/15 text-purple-300' },
    delivered: { text: '✅ Доставлен', cls: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300' },
    cancelled: { text: '❌ Отменён', cls: 'border-rose-400/35 bg-rose-500/15 text-rose-300' },
  };

  const loadLocal = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(MY_ORDERS_STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const saveLocalOrder = (order) => {
    if (!order || !order.id) return;
    const list = loadLocal().filter((o) => o && o.id !== order.id);
    list.unshift(order);
    try {
      localStorage.setItem(MY_ORDERS_STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
    } catch { /* ignore */ }
    syncOrderBadges(list.length);
  };

  const syncOrderBadges = (count = null) => {
    const n = count !== null ? count : loadLocal().length;
    ['profile-orders-count', 'settings-orders-count'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = String(n);
      el.classList.toggle('hidden', n <= 0);
    });
  };

  const fetchMergedOrders = async (clientId) => {
    const localList = loadLocal();
    let serverList = [];
    if (clientId) {
      try {
        const res = await fetch(`/api/orders?clientId=${encodeURIComponent(clientId)}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.orders)) serverList = data.orders;
        }
      } catch { /* fallback to local */ }
    }
    const byId = new Map();
    serverList.forEach((o) => byId.set(o.id, o));
    localList.forEach((o) => {
      if (!byId.has(o.id)) byId.set(o.id, o);
    });
    const merged = Array.from(byId.values()).sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    try {
      localStorage.setItem(MY_ORDERS_STORAGE_KEY, JSON.stringify(merged.slice(0, 30)));
    } catch { /* ignore */ }
    syncOrderBadges(merged.length);
    return merged;
  };

  const renderOrdersHtml = (orders) => {
    if (!Array.isArray(orders) || !orders.length) {
      return `<div class="rounded-2xl border border-white/10 bg-black/25 p-6 text-center">
        <p class="text-sm font-bold text-slate-200">Заказов пока нет</p>
        <p class="mt-1 text-xs text-slate-400">Оформленные заказы и их актуальный статус доставки появятся здесь.</p>
      </div>`;
    }
    return orders.map((o) => {
      const st = STATUS_BADGES[o.orderStatus] || STATUS_BADGES.new;
      const dateStr = o.createdAt
        ? new Date(o.createdAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : '';
      const items = Array.isArray(o.items) ? o.items : [];
      const itemsLines = items.map((it) => {
        const title = escapeHtml(it.title || 'Товар');
        const meta = [it.color ? escapeHtml(it.color) : '', it.size ? escapeHtml(it.size) : ''].filter(Boolean).join(', ');
        return `<div class="flex items-center justify-between gap-2 text-[11px]">
          <span class="truncate text-slate-200">${title}${meta ? ` <span class="text-slate-400">(${meta})</span>` : ''} × ${Number(it.qty) || 1}</span>
          <span class="shrink-0 font-semibold text-slate-300">${formatPrice((Number(it.price) || 0) * (Number(it.qty) || 1))}</span>
        </div>`;
      }).join('');

      return `<div class="rounded-2xl border border-white/10 bg-black/30 p-3.5 text-left space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs font-black text-white">${escapeHtml(o.id)}</span>
          <span class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${st.cls}">${st.text}</span>
        </div>
        <div class="space-y-1 border-t border-white/[0.06] pt-2">${itemsLines}</div>
        <div class="flex items-center justify-between border-t border-white/[0.06] pt-2 text-xs">
          <span class="text-[11px] text-slate-400">${escapeHtml(dateStr)}</span>
          <span class="font-display font-black text-white">${formatPrice(o.total || 0)}</span>
        </div>
        <button type="button" data-ask-order="${escapeHtml(o.id)}" class="w-full rounded-xl border border-white/10 bg-white/[0.04] py-1.5 text-[11px] font-bold text-slate-200 transition-colors hover:bg-white/[0.1] hover:text-white">Написать в чат по заказу</button>
      </div>`;
    }).join('');
  };

  return {
    loadLocal,
    saveLocalOrder,
    syncOrderBadges,
    fetchMergedOrders,
    renderOrdersHtml,
  };
})();

function notifyAdminTelegram(payload) {
  try {
    fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch { /* ignore */ }
}
