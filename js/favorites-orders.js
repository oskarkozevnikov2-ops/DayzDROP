// Избранное (❤️) и история заказов клиента («Мои заказы») + синхронизация с сервером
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

  const syncRemote = (productId, added) => {
    try {
      const p = typeof findProduct === 'function' ? findProduct(productId) : null;
      const clientId = typeof getClientId === 'function' ? getClientId() : '';
      if (!clientId) return;
      const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || (typeof state !== 'undefined' ? state.user?.telegramId : '') || '';
      fetch('/api/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          telegramId: tgUid ? String(tgUid) : '',
          productId: String(productId),
          productTitle: p && typeof formatProductDisplayName === 'function' ? formatProductDisplayName(p) : (p?.title || ''),
          price: Number(p?.price) || 0,
          action: added ? 'add' : 'remove',
        }),
      }).catch(() => {});
    } catch { /* ignore */ }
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
    syncRemote(id, added);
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

  const PAY_STATUS_BADGES = {
    pending_payment: { text: 'Ожидает оплаты', cls: 'border-slate-400/35 bg-slate-500/15 text-slate-300' },
    pending_verification: { text: 'Ожидает подтверждения', cls: 'border-amber-400/35 bg-amber-500/15 text-amber-300' },
    paid: { text: 'Оплачено', cls: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300' },
    rejected: { text: 'Отклонено', cls: 'border-rose-400/35 bg-rose-500/15 text-rose-300' },
    cash_on_delivery: { text: 'При получении', cls: 'border-sky-400/35 bg-sky-500/15 text-sky-300' },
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
    const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || (typeof state !== 'undefined' ? state.user?.telegramId : '') || '';
    if (clientId || tgUid) {
      try {
        const qs = new URLSearchParams();
        if (clientId) qs.set('clientId', clientId);
        if (tgUid) qs.set('telegramId', String(tgUid));
        const res = await fetch(`/api/orders?${qs.toString()}`);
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
        <p class="mt-1 text-xs text-slate-400">Оформленные заказы, статус оплаты и доставки появятся здесь.</p>
      </div>`;
    }
    const activeCount = orders.filter((o) => !['delivered', 'cancelled'].includes(o.orderStatus)).length;
    const deliveredCount = orders.filter((o) => o.orderStatus === 'delivered').length;
    const summaryHtml = `<div class="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2.5 text-center">
      <div>
        <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Всего</p>
        <p class="mt-0.5 font-display text-sm font-black text-white">${orders.length}</p>
      </div>
      <div class="border-x border-white/[0.07]">
        <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Активных</p>
        <p class="mt-0.5 font-display text-sm font-black text-amber-200">${activeCount}</p>
      </div>
      <div>
        <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Выполнено</p>
        <p class="mt-0.5 font-display text-sm font-black text-emerald-300">${deliveredCount}</p>
      </div>
    </div>`;

    const cardsHtml = orders.map((o) => {
      const st = STATUS_BADGES[o.orderStatus] || STATUS_BADGES.new;
      const pstKey = PAY_STATUS_BADGES[o.paymentStatus] ? o.paymentStatus : (/оплачено/i.test(o.paymentStatusLabel || o.paymentStatus) ? 'paid' : (/ожидает подтвержд/i.test(o.paymentStatusLabel || o.paymentStatus) ? 'pending_verification' : (/отклон/i.test(o.paymentStatusLabel || o.paymentStatus) ? 'rejected' : (/при получении/i.test(o.paymentStatusLabel || o.paymentStatus) ? 'cash_on_delivery' : 'pending_payment'))));
      const pst = PAY_STATUS_BADGES[pstKey] || PAY_STATUS_BADGES.pending_payment;
      const dateStr = o.createdAt
        ? new Date(o.createdAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        : '';
      const isExpress = o.deliveryMethod === 'express';
      const deliveryLabel = isExpress ? 'Экспресс-доставка (до 10 раб. дней)' : 'Обычная доставка (10–18 раб. дней)';
      const items = Array.isArray(o.items) ? o.items : [];
      const itemsLines = items.map((it) => {
        const title = escapeHtml(it.title || 'Товар');
        const meta = [it.color ? escapeHtml(it.color) : '', it.size ? escapeHtml(it.size) : ''].filter(Boolean).join(', ');
        return `<div class="flex items-center justify-between gap-2 text-[11px]">
          <span class="truncate text-slate-200">${title}${meta ? ` <span class="text-slate-400">(${meta})</span>` : ''} × ${Number(it.qty) || 1}</span>
          <span class="shrink-0 font-semibold text-slate-300">${formatPrice((Number(it.price) || 0) * (Number(it.qty) || 1))}</span>
        </div>`;
      }).join('');

      const canUploadReceipt = pstKey === 'pending_payment' || pstKey === 'rejected';
      const noteHtml = pstKey === 'pending_verification'
        ? `<p class="rounded-lg border border-amber-400/20 bg-amber-500/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-amber-200">Чек отправлен. Проверка платежа обычно занимает до 30 минут.</p>`
        : (pstKey === 'rejected' && o.paymentNote
            ? `<p class="rounded-lg border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-rose-200">Причина отклонения: ${escapeHtml(o.paymentNote)}</p>`
            : '');
      const perksLine = [
        o.promoCode && Number(o.discount) > 0 ? `Промо ${escapeHtml(o.promoCode)}: −${formatPrice(o.discount)}` : '',
        Number(o.bonusUsed) > 0 ? `Бонусы CLUB: −${formatPrice(o.bonusUsed)}` : '',
      ].filter(Boolean).join(' • ');

      return `<div class="rounded-2xl border border-white/10 bg-black/30 p-3.5 text-left space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-1.5">
          <span class="font-mono text-xs font-black text-white">${escapeHtml(o.id)}</span>
          <div class="flex flex-wrap items-center gap-1">
            <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${pst.cls}">${pst.text}</span>
            <span class="rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.cls}">${st.text}</span>
          </div>
        </div>
        <div class="space-y-1 border-t border-white/[0.06] pt-2">${itemsLines}</div>
        <div class="space-y-0.5 rounded-xl bg-white/[0.03] px-2.5 py-2 text-[10px] text-slate-300">
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400">Доставка:</span>
            <span class="font-semibold ${isExpress ? 'text-amber-200' : 'text-slate-200'} text-right">${deliveryLabel}</span>
          </div>
          ${o.deliveryAddress ? `<div class="flex items-start justify-between gap-2"><span class="text-slate-400 shrink-0">Адрес:</span><span class="text-right text-slate-200">${escapeHtml(o.deliveryAddress)}</span></div>` : ''}
          ${perksLine ? `<div class="pt-0.5 text-emerald-300 font-semibold">${perksLine}</div>` : ''}
        </div>
        ${noteHtml}
        <div class="flex items-center justify-between border-t border-white/[0.06] pt-2 text-xs">
          <span class="text-[11px] text-slate-400">${escapeHtml(dateStr)}</span>
          <span class="font-display font-black text-white">${formatPrice(o.total || 0)}</span>
        </div>
        <div class="flex flex-wrap gap-1.5 pt-0.5">
          ${o.receiptUrl ? `<button type="button" data-lightbox-src="${escapeHtml(o.receiptUrl)}" class="rounded-xl border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/[0.12]">Чек</button>` : ''}
          ${canUploadReceipt ? `<label class="cursor-pointer rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25">
            <span>${pstKey === 'rejected' ? 'Отправить новый чек' : 'Прикрепить чек'}</span>
            <input type="file" accept="image/*" data-upload-order-receipt="${escapeHtml(o.id)}" class="sr-only" />
          </label>` : ''}
          <button type="button" data-ask-order="${escapeHtml(o.id)}" class="flex-1 rounded-xl border border-white/10 bg-white/[0.04] py-1.5 text-[11px] font-bold text-slate-200 transition-colors hover:bg-white/[0.1] hover:text-white">Чат по заказу</button>
        </div>
      </div>`;
    }).join('');

    return summaryHtml + cardsHtml;
  };

  return {
    PAY_STATUS_BADGES,
    loadLocal,
    saveLocalOrder,
    syncOrderBadges,
    fetchMergedOrders,
    renderOrdersHtml,
  };
})();

// Загрузка нового чека прямо из истории «Мои заказы»
document.addEventListener('change', async (e) => {
  const input = e.target.closest('input[data-upload-order-receipt]');
  if (!input) return;
  const file = input.files?.[0];
  const orderId = input.dataset.uploadOrderReceipt;
  if (!file || !orderId) return;
  try {
    if (typeof showToast === 'function') showToast('Загружаем чек...');
    const receiptUrl = await uploadClientPhotoToSupabase(file, 'receipts');
    const res = await fetch('/api/orders/receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId,
        clientId: typeof getClientId === 'function' ? getClientId() : '',
        receiptUrl,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Не удалось прикрепить чек');
    if (data.order) dayzOrders.saveLocalOrder(data.order);
    if (typeof renderAccountOrders === 'function') await renderAccountOrders();
    if (typeof showToast === 'function') showToast(`Чек по заказу ${orderId} отправлен! Проверка до 30 минут.`);
  } catch (err) {
    if (typeof showToast === 'function') showToast(err.message || 'Ошибка загрузки чека');
  } finally {
    input.value = '';
  }
});

function notifyAdminTelegram(payload) {
  try {
    fetch('/api/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  } catch { /* ignore */ }
}
