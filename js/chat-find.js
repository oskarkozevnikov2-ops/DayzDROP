// ============================================================================
// DAYZDROP: Лайтбокс фото, Отзывы из Supabase, Поиск по фото (FIND) и Встроенный Чат
// ============================================================================

const CLIENT_ID_KEY = 'dayz_drop_client_id_v1';
function getClientId() {
  const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
  if (tgUid) return `tg_${tgUid}`;
  try {
    let id = localStorage.getItem(CLIENT_ID_KEY);
    if (!id || id.length < 12) {
      id = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : ('dz-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));
      localStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch {
    return 'dz-session-' + Math.random().toString(36).slice(2, 12);
  }
}

function getSupabaseRestCfg() {
  const cfg = window.DAYZ_SUPABASE;
  const baseUrl = cfg?.url?.trim().replace(/\/$/, '');
  const anonKey = cfg?.anonKey?.trim();
  return baseUrl && anonKey ? { baseUrl, anonKey } : null;
}

function sbClientHeaders(extra = {}) {
  const cfg = getSupabaseRestCfg();
  const h = {
    apikey: cfg?.anonKey || '',
    'x-client-id': getClientId(),
    ...extra,
  };
  if (cfg?.anonKey?.startsWith('eyJ')) h.Authorization = `Bearer ${cfg.anonKey}`;
  return h;
}

const MAX_CLIENT_UPLOAD_BYTES = 10 * 1024 * 1024;
function validateImageFile(file) {
  if (!file) return 'Файл не выбран';
  if (!file.type || !file.type.startsWith('image/')) return 'Пожалуйста, выберите изображение (JPG, PNG, WEBP)';
  if (file.size > MAX_CLIENT_UPLOAD_BYTES) return 'Размер фото не должен превышать 10 МБ';
  return '';
}

async function uploadClientPhotoToSupabase(file, folder = 'find') {
  const cfg = getSupabaseRestCfg();
  if (!cfg) throw new Error('Supabase не настроен');
  const validationErr = validateImageFile(file);
  if (validationErr) throw new Error(validationErr);
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const res = await fetch(`${cfg.baseUrl}/storage/v1/object/dayz-uploads/${path}`, {
    method: 'POST',
    headers: sbClientHeaders({ 'Content-Type': file.type || 'image/jpeg', 'x-upsert': 'false' }),
    body: file,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error('Ошибка загрузки фото: ' + (errText || res.status));
  }
  return `${cfg.baseUrl}/storage/v1/object/public/dayz-uploads/${path}`;
}

// Лайтбокс для просмотра фото отзывов и чата
function openPhotoLightbox(src) {
  const box = $('photo-lightbox'), img = $('photo-lightbox-img');
  if (!box || !img || !src) return;
  img.src = src;
  setModalOpen('photo-lightbox', true);
}
function closePhotoLightbox() {
  const box = $('photo-lightbox'), img = $('photo-lightbox-img');
  if (img) img.removeAttribute('src');
  if (box) setModalOpen('photo-lightbox', false);
}
$('close-lightbox-btn')?.addEventListener('click', closePhotoLightbox);
$('photo-lightbox')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closePhotoLightbox(); });
document.addEventListener('click', (e) => {
  const lb = e.target.closest('[data-lightbox-src]');
  if (lb) openPhotoLightbox(lb.dataset.lightboxSrc);
});

// Загрузка реальных отзывов из Supabase (добавленных через админ-панель)
async function loadReviewsFromSupabase() {
  const cfg = getSupabaseRestCfg();
  if (!cfg) return;
  try {
    const res = await fetch(`${cfg.baseUrl}/rest/v1/reviews?select=*&order=created_at.desc`, {
      headers: sbClientHeaders(),
    });
    if (!res.ok) return;
    const rows = await res.json();
    if (!Array.isArray(rows) || !rows.length) return;
    const mapped = rows.map((r) => ({
      id: r.id,
      author: r.author || 'Клиент DAYZDROP',
      city: r.city || '',
      rating: Number(r.rating) || 5,
      date: r.review_date || (r.created_at ? new Date(r.created_at).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' }) : ''),
      text: r.text || '',
      photoUrl: r.photo_url || '',
      proofUrl: r.proof_url || '',
    }));
    const localOnly = state.storeReviews.filter((r) => r && r.isLocal);
    state.storeReviews = [...localOnly, ...mapped];
    renderStoreReviews();
  } catch { /* fallback to defaults */ }
}

// Форматирование времени сообщения
function fmtChatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
}

// Отрисовка карточки найденного варианта (оффера) от менеджера
function renderOfferCardHtml(offer, requestCode = '') {
  if (!offer || typeof offer !== 'object') return '';
  const statusVal = offer.status === 'in_stock' ? 'in_stock' : 'preorder';
  const statusText = statusVal === 'in_stock' ? '🟢 В наличии' : '🟡 Под заказ';
  const sizesArr = Array.isArray(offer.sizes)
    ? offer.sizes
    : String(offer.sizes || '').split(/[/,]+/).map((s) => s.trim()).filter(Boolean);
  const sizesDisplay = sizesArr.length ? sizesArr.join(' / ') : 'Уточнить';
  const offerEncoded = escapeHtml(JSON.stringify({ ...offer, requestCode }));
  return `<div class="mt-2 overflow-hidden rounded-2xl border border-white/15 bg-[#12100d] text-left shadow-xl">
    ${offer.image_url ? `<button type="button" data-lightbox-src="${escapeHtml(offer.image_url)}" class="block w-full bg-black/40"><img src="${escapeHtml(offer.image_url)}" alt="${escapeHtml(offer.title || 'Товар')}" class="max-h-56 w-full object-cover" /></button>` : ''}
    <div class="space-y-1.5 p-3.5 text-xs">
      ${requestCode ? `<p class="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Найден вариант • #${escapeHtml(requestCode)}</p>` : ''}
      <p class="text-sm font-black text-white">${escapeHtml(offer.title || 'Товар')}</p>
      <div class="space-y-1 text-slate-300">
        ${offer.brand ? `<div><span class="text-slate-500">Бренд:</span> <span class="font-semibold text-slate-100">${escapeHtml(offer.brand)}</span></div>` : ''}
        <div><span class="text-slate-500">Цена:</span> <span class="font-black text-white">${formatPrice(Number(offer.price) || 0)}</span></div>
        <div><span class="text-slate-500">Статус:</span> <span class="font-bold ${statusVal === 'in_stock' ? 'text-emerald-300' : 'text-amber-300'}">${statusText}</span></div>
        <div><span class="text-slate-500">Размеры:</span> <span class="font-semibold text-slate-100">${escapeHtml(sizesDisplay)}</span></div>
        ${offer.color ? `<div><span class="text-slate-500">Цвет:</span> <span class="font-semibold text-slate-100">${escapeHtml(offer.color)}</span></div>` : ''}
      </div>
      <div class="mt-3 flex flex-col gap-1.5 pt-1 sm:flex-row">
        <button type="button" data-offer-order="${offerEncoded}" class="btn-dynamic btn-shine flex-1 rounded-xl bg-primary px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider text-primary-foreground hover:bg-primary-hover">ЗАКАЗАТЬ</button>
        <button type="button" data-offer-alt="${escapeHtml(requestCode)}" class="btn-dynamic flex-1 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-200 hover:bg-white/[0.14]">НАЙТИ ДРУГОЙ ВАРИАНТ</button>
      </div>
    </div>
  </div>`;
}

// Обработка кнопок [ЗАКАЗАТЬ] и [НАЙТИ ДРУГОЙ ВАРИАНТ] из чата и из "Мои запросы"
document.addEventListener('click', async (e) => {
  const orderBtn = e.target.closest('[data-offer-order]');
  if (orderBtn) {
    try {
      const offer = JSON.parse(orderBtn.dataset.offerOrder);
      const sizesArr = Array.isArray(offer.sizes)
        ? offer.sizes
        : String(offer.sizes || '').split(/[/,]+/).map((s) => s.trim()).filter(Boolean);
      const pickedSize = sizesArr[0] || 'One Size';
      const syntheticId = 'find-' + (offer.requestCode || Date.now());
      const syntheticProduct = {
        id: syntheticId,
        category: 'accessories',
        brand: offer.brand || 'DAYZDROP FIND',
        title: offer.title || 'Найденный товар',
        colorway: offer.color || '',
        price: Number(offer.price) || 0,
        oldPrice: null,
        sizes: sizesArr.length ? sizesArr : ['One Size'],
        images: offer.image_url ? [offer.image_url] : [],
        image: offer.image_url || '',
        material: '',
        season: '',
        description: offer.requestCode ? `Запрос #${offer.requestCode}` : '',
        availabilityStatus: offer.status === 'in_stock' ? 'in_stock' : 'preorder',
        inStock: true,
        createdAt: Date.now(),
      };
      PRODUCT_MAP.set(syntheticId, syntheticProduct);
      const existing = state.cart.find((c) => c.productId === syntheticId);
      if (existing) existing.customProduct = syntheticProduct;
      else state.cart.push({ productId: syntheticId, size: pickedSize, qty: 1, customProduct: syntheticProduct });
      saveStored(STORAGE_KEYS.cart, state.cart);
      renderCartBadge();
      closeFindModal();
      closeChatModal();
      openCheckoutModal();
      if (offer.requestCode) {
        sendChatSystemOrClientMsg(`Хочу заказать найденный вариант по запросу #${offer.requestCode}: ${offer.title || ''} (${formatPrice(Number(offer.price) || 0)})`, 'Поиск по фото').catch(() => {});
        updateFindRequestStatus(offer.requestCode, 'ordered').catch(() => {});
      }
    } catch {
      showToast('Не удалось открыть оформление заказа');
    }
    return;
  }

  const altBtn = e.target.closest('[data-offer-alt]');
  if (altBtn) {
    const code = altBtn.dataset.offerAlt || '';
    altBtn.disabled = true;
    try {
      await updateFindRequestStatus(code, 'searching');
      await sendChatSystemOrClientMsg(
        code ? `По запросу #${code} прошу найти другой вариант 🙏` : 'Прошу найти другой вариант 🙏',
        'Поиск по фото',
      );
      showToast('Запрос на другой вариант отправлен менеджеру!');
      openChatModal('Поиск по фото');
    } catch (err) {
      altBtn.disabled = false;
      showToast(err.message || 'Не удалось отправить запрос');
    }
  }
});

async function updateFindRequestStatus(requestCode, status) {
  const cfg = getSupabaseRestCfg();
  if (!cfg || !requestCode) return;
  try {
    await fetch(`${cfg.baseUrl}/rest/v1/find_requests?request_code=eq.${encodeURIComponent(requestCode)}`, {
      method: 'PATCH',
      headers: sbClientHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
    });
  } catch { /* ignore */ }
}

// ---------- ЧАТ ВНУТРИ MINI APP ----------
let chatThread = null;
let chatMessages = [];
let chatLastRenderedSig = null;
let chatActiveTopic = 'Общий вопрос';
let chatPollTimer = null;
let chatPendingFile = null;
let chatPendingPreviewUrl = '';

async function ensureChatThread(topic = null, nameOverride = '', contactOverride = '', createIfMissing = true) {
  const cfg = getSupabaseRestCfg();
  if (!cfg) return null;
  const clientId = getClientId();
  if (chatThread && chatThread.id) {
    if (topic && topic !== chatThread.topic) {
      await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?id=eq.${encodeURIComponent(chatThread.id)}`, {
        method: 'PATCH',
        headers: sbClientHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ topic }),
      }).catch(() => {});
      chatThread.topic = topic;
    }
    return chatThread;
  }
  const res = await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?client_id=eq.${encodeURIComponent(clientId)}&select=*`, {
    headers: sbClientHeaders(),
  });
  if (res.ok) {
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length) {
      chatThread = rows[0];
      return chatThread;
    }
  }
  if (!createIfMissing) return null;
  const clientName = nameOverride || state.user?.email?.split('@')[0] || state.user?.phone || 'Клиент';
  const clientContact = contactOverride || state.user?.phone || state.user?.email || '';
  const createRes = await fetch(`${cfg.baseUrl}/rest/v1/chat_threads`, {
    method: 'POST',
    headers: sbClientHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
    body: JSON.stringify({
      client_id: clientId,
      client_name: clientName,
      client_contact: clientContact,
      topic: topic || chatActiveTopic || 'Общий вопрос',
      last_message: '',
      last_message_at: new Date().toISOString(),
    }),
  });
  if (createRes.ok) {
    const created = await createRes.json();
    if (Array.isArray(created) && created[0]) {
      chatThread = created[0];
      return chatThread;
    }
  } else if (createRes.status === 409) {
    const retryRes = await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?client_id=eq.${encodeURIComponent(clientId)}&select=*`, {
      headers: sbClientHeaders(),
    });
    if (retryRes.ok) {
      const rows = await retryRes.json();
      if (Array.isArray(rows) && rows[0]) {
        chatThread = rows[0];
        return chatThread;
      }
    }
  }
  return null;
}

async function sendChatSystemOrClientMsg(bodyText, topic = null, imageUrl = '', messageType = 'text', payload = null) {
  const cfg = getSupabaseRestCfg();
  if (!cfg) throw new Error('Supabase не настроен');
  const thread = await ensureChatThread(topic, '', '', true);
  if (!thread) throw new Error('Не удалось открыть диалог с поддержкой');
  const msgRes = await fetch(`${cfg.baseUrl}/rest/v1/chat_messages`, {
    method: 'POST',
    headers: sbClientHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      thread_id: thread.id,
      sender: 'client',
      message_type: messageType,
      body: bodyText,
      image_url: imageUrl,
      payload,
    }),
  });
  if (!msgRes.ok) {
    throw new Error('Не удалось отправить сообщение');
  }
  let currentUnread = Number(thread.unread_admin) || 0;
  try {
    const latestRes = await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?id=eq.${encodeURIComponent(thread.id)}&select=unread_admin`, {
      headers: sbClientHeaders(),
    });
    if (latestRes.ok) {
      const latestRows = await latestRes.json();
      if (Array.isArray(latestRows) && latestRows[0]) currentUnread = Number(latestRows[0].unread_admin) || 0;
    }
  } catch { /* fallback to cached unread */ }
  const nextUnread = currentUnread + 1;
  await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?id=eq.${encodeURIComponent(thread.id)}`, {
    method: 'PATCH',
    headers: sbClientHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      topic: topic || thread.topic || 'Общий вопрос',
      last_message: bodyText || (imageUrl ? '📸 Фото' : 'Сообщение'),
      last_message_at: new Date().toISOString(),
      unread_admin: nextUnread,
    }),
  }).catch(() => {});
  thread.unread_admin = nextUnread;
}

function updateChatUnreadBadges(count) {
  const n = Math.max(0, Number(count) || 0);
  ['nav-chat-badge', 'mobile-chat-badge', 'bottom-chat-badge'].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.textContent = n > 0 ? String(n) : '';
    el.classList.toggle('hidden', n <= 0);
  });
}

function renderChatMessages(forceRender = false) {
  const box = $('chat-messages-box');
  if (!box) return;
  const sig = chatMessages.map((m) => `${m.id}:${m.created_at}:${m.body}:${m.image_url}`).join('|');
  if (!forceRender && sig === chatLastRenderedSig) return;
  chatLastRenderedSig = sig;
  if (!chatMessages.length) {
    box.innerHTML = `<div class="flex h-full flex-col items-center justify-center py-8 text-center">
      <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.06] text-xl">💬</div>
      <p class="mt-3 text-sm font-bold text-slate-100">Чат с DAYZDROP</p>
      <p class="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">Задайте вопрос по товару, заказу, RESALE или отправьте фото вещи — менеджер ответит прямо здесь.</p>
    </div>`;
    return;
  }
  const wasAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.innerHTML = chatMessages.map((m) => {
    const isClient = m.sender === 'client';
    const isSystem = m.sender === 'system';
    if (isSystem) {
      return `<div class="text-center"><span class="inline-block rounded-full bg-white/[0.06] px-3 py-1 text-[11px] text-slate-400">${escapeHtml(m.body)}</span></div>`;
    }
    const offerHtml = m.message_type === 'offer' && m.payload ? renderOfferCardHtml(m.payload, m.payload.requestCode || '') : '';
    const imgHtml = m.image_url ? `<button type="button" data-lightbox-src="${escapeHtml(m.image_url)}" class="mt-1.5 block overflow-hidden rounded-xl"><img src="${escapeHtml(m.image_url)}" alt="Фото" class="max-h-52 w-full rounded-xl object-cover" /></button>` : '';
    return `<div class="flex flex-col ${isClient ? 'items-end' : 'items-start'}">
      ${!isClient ? `<span class="mb-1 ml-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">DAYZDROP</span>` : ''}
      <div class="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed sm:text-[13px] ${isClient ? 'rounded-br-sm bg-primary text-primary-foreground font-medium' : 'rounded-bl-sm border border-white/10 bg-[#1d1a16] text-slate-100'}">
        ${m.body ? `<p class="whitespace-pre-wrap break-words">${escapeHtml(m.body)}</p>` : ''}
        ${imgHtml}
        ${offerHtml}
      </div>
      <span class="mt-1 px-1 text-[10px] text-slate-500">${fmtChatTime(m.created_at)}</span>
    </div>`;
  }).join('');
  if (wasAtBottom) box.scrollTop = box.scrollHeight;
}

async function fetchChatMessages(markRead = false, forceScroll = false) {
  const cfg = getSupabaseRestCfg();
  if (!cfg) {
    renderChatMessages();
    return;
  }
  const thread = await ensureChatThread(null, '', '', false);
  if (!thread) {
    chatMessages = [];
    renderChatMessages();
    return;
  }
  try {
    const res = await fetch(`${cfg.baseUrl}/rest/v1/chat_messages?thread_id=eq.${encodeURIComponent(thread.id)}&select=*&order=created_at.asc`, {
      headers: sbClientHeaders(),
    });
    let hasNewMessages = false;
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows)) {
        const prevLen = chatMessages.length;
        hasNewMessages = rows.length > prevLen;
        chatMessages = rows;
        renderChatMessages();
        if (hasNewMessages || forceScroll) {
          const box = $('chat-messages-box');
          if (box) box.scrollTop = box.scrollHeight;
        }
      }
    }
    if (markRead && (thread.unread_client > 0 || hasNewMessages || forceScroll)) {
      await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?id=eq.${encodeURIComponent(thread.id)}`, {
        method: 'PATCH',
        headers: sbClientHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ unread_client: 0 }),
      });
      thread.unread_client = 0;
      updateChatUnreadBadges(0);
    }
  } catch { /* ignore */ }
}

async function checkChatUnreadBackground() {
  const cfg = getSupabaseRestCfg();
  const chatModal = $('chat-modal');
  if (!cfg || (chatModal && !chatModal.classList.contains('hidden'))) return;
  try {
    const res = await fetch(`${cfg.baseUrl}/rest/v1/chat_threads?client_id=eq.${encodeURIComponent(getClientId())}&select=id,unread_client`, {
      headers: sbClientHeaders(),
    });
    if (!res.ok) return;
    const rows = await res.json();
    if (Array.isArray(rows) && rows[0]) {
      if (chatThread && chatThread.id === rows[0].id) {
        chatThread.unread_client = rows[0].unread_client || 0;
      }
      updateChatUnreadBadges(rows[0].unread_client || 0);
    }
  } catch { /* ignore */ }
}

function syncChatTopicButtons() {
  document.querySelectorAll('.chat-topic-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.chatTopic === chatActiveTopic);
  });
}

function openChatModal(topic = null, prefillText = '') {
  closeMobileMenu();
  if (topic) chatActiveTopic = topic;
  syncChatTopicButtons();
  setActiveBottomTab('chat');
  setModalOpen('chat-modal', true);
  if (prefillText && $('chat-input')) {
    $('chat-input').value = prefillText;
    $('chat-input').focus();
  }
  fetchChatMessages(true, true);
  clearInterval(chatPollTimer);
  chatPollTimer = setInterval(() => {
    if (!document.hidden) fetchChatMessages(true, false);
  }, 4000);
}

function closeChatModal() {
  clearInterval(chatPollTimer);
  chatPollTimer = null;
  if ($('chat-modal') && !$('chat-modal').classList.contains('hidden')) {
    setModalOpen('chat-modal', false);
    setActiveBottomTab(activePageTab);
  }
}

function clearChatPendingPhoto() {
  chatPendingFile = null;
  if (chatPendingPreviewUrl) {
    URL.revokeObjectURL(chatPendingPreviewUrl);
    chatPendingPreviewUrl = '';
  }
  const img = $('chat-pending-photo-img');
  if (img) img.removeAttribute('src');
  $('chat-pending-photo-wrap')?.classList.add('hidden');
}

$('nav-chat-btn')?.addEventListener('click', () => openChatModal());
$('mobile-chat-btn')?.addEventListener('click', () => openChatModal());
$('bottom-chat-btn')?.addEventListener('click', () => openChatModal());
$('section-open-chat-btn')?.addEventListener('click', () => openChatModal());
$('close-chat-btn')?.addEventListener('click', closeChatModal);
$('chat-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeChatModal(); });

$('chat-topic-bar')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.chat-topic-btn');
  if (!btn) return;
  chatActiveTopic = btn.dataset.chatTopic;
  syncChatTopicButtons();
  if (chatThread && chatThread.id) ensureChatThread(chatActiveTopic, '', '', false);
});

$('chat-photo-input')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const err = validateImageFile(file);
  if (err) return showToast(err);
  clearChatPendingPhoto();
  chatPendingFile = file;
  chatPendingPreviewUrl = URL.createObjectURL(file);
  if ($('chat-pending-photo-img')) $('chat-pending-photo-img').src = chatPendingPreviewUrl;
  $('chat-pending-photo-wrap')?.classList.remove('hidden');
});
$('chat-clear-photo-btn')?.addEventListener('click', clearChatPendingPhoto);

$('chat-send-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('chat-input');
  const sendBtn = $('chat-send-btn');
  const text = (input?.value || '').trim();
  const fileToSend = chatPendingFile;
  if (!text && !fileToSend) return;
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = '...'; }
  try {
    let imgUrl = '';
    if (fileToSend) {
      imgUrl = await uploadClientPhotoToSupabase(fileToSend, 'chat');
    }
    await sendChatSystemOrClientMsg(text, chatActiveTopic, imgUrl, imgUrl && !text ? 'image' : 'text');
    notifyAdminTelegram({
      type: 'chat',
      topic: chatActiveTopic,
      clientName: state.user?.name || (state.user?.telegramUsername ? `@${state.user.telegramUsername}` : 'Клиент'),
      clientContact: state.user?.phone || (state.user?.telegramUsername ? `@${state.user.telegramUsername}` : ''),
      text,
      imageUrl: imgUrl,
    });
    if (input) input.value = '';
    clearChatPendingPhoto();
    await fetchChatMessages(true, true);
  } catch (err) {
    showToast(err.message || 'Не удалось отправить сообщение');
  } finally {
    if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = 'Отправить'; }
  }
});

// ---------- DAYZDROP FIND — ПОИСК ПО ФОТО ----------
let findSelectedFile = null;
let findPreviewUrl = '';

function resetFindFormUI() {
  findSelectedFile = null;
  if (findPreviewUrl) {
    URL.revokeObjectURL(findPreviewUrl);
    findPreviewUrl = '';
  }
  $('find-request-form')?.reset();
  const prevImg = $('find-preview-img');
  if (prevImg) prevImg.removeAttribute('src');
  $('find-preview-wrap')?.classList.add('hidden');
  $('find-placeholder')?.classList.remove('hidden');
}

function setFindModalTab(tab) {
  const isNew = tab === 'new';
  $('find-tab-new')?.classList.toggle('border-primary', isNew);
  $('find-tab-new')?.classList.toggle('text-white', isNew);
  $('find-tab-new')?.classList.toggle('border-transparent', !isNew);
  $('find-tab-new')?.classList.toggle('text-slate-400', !isNew);
  $('find-tab-my')?.classList.toggle('border-primary', !isNew);
  $('find-tab-my')?.classList.toggle('text-white', !isNew);
  $('find-tab-my')?.classList.toggle('border-transparent', isNew);
  $('find-tab-my')?.classList.toggle('text-slate-400', isNew);

  $('find-request-form')?.classList.toggle('hidden', !isNew);
  $('find-success-view')?.classList.add('hidden');
  $('find-my-list')?.classList.toggle('hidden', isNew);
  if (!isNew) loadMyFindRequests();
}

function openFindModal(tab = 'new') {
  closeMobileMenu();
  if (state.user) {
    if ($('find-name') && !$('find-name').value) $('find-name').value = state.user.email?.split('@')[0] || '';
    if ($('find-contact') && !$('find-contact').value) $('find-contact').value = state.user.phone || state.user.email || '';
  }
  setActiveBottomTab('find');
  setFindModalTab(tab);
  setModalOpen('find-modal', true);
  loadMyFindRequests(true);
}

function closeFindModal() {
  if ($('find-modal') && !$('find-modal').classList.contains('hidden')) {
    setModalOpen('find-modal', false);
    setActiveBottomTab(activePageTab);
  }
}

$('desktop-search-find-btn')?.addEventListener('click', () => openFindModal('new'));
$('catalog-search-find-btn')?.addEventListener('click', () => openFindModal('new'));
$('section-open-find-btn')?.addEventListener('click', () => openFindModal('new'));
$('close-find-btn')?.addEventListener('click', closeFindModal);
$('find-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) closeFindModal(); });
$('find-tab-new')?.addEventListener('click', () => setFindModalTab('new'));
$('find-tab-my')?.addEventListener('click', () => setFindModalTab('my'));
$('find-go-chat-btn')?.addEventListener('click', () => { closeFindModal(); openChatModal('Поиск по фото'); });
$('find-another-btn')?.addEventListener('click', () => {
  resetFindFormUI();
  setFindModalTab('new');
});

$('find-photo-input')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const err = validateImageFile(file);
  if (err) return showToast(err);
  if (findPreviewUrl) URL.revokeObjectURL(findPreviewUrl);
  findSelectedFile = file;
  findPreviewUrl = URL.createObjectURL(file);
  if ($('find-preview-img')) $('find-preview-img').src = findPreviewUrl;
  $('find-preview-wrap')?.classList.remove('hidden');
  $('find-placeholder')?.classList.add('hidden');
});

const FIND_STATUS_LABELS = {
  new: { text: 'Принят в работу', cls: 'bg-sky-500/15 text-sky-300 border-sky-400/30' },
  searching: { text: 'Ищем вариант...', cls: 'bg-amber-500/15 text-amber-300 border-amber-400/30' },
  found: { text: 'Вариант найден!', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
  ordered: { text: 'Оформлен заказ', cls: 'bg-purple-500/15 text-purple-300 border-purple-400/30' },
  closed: { text: 'Завершён', cls: 'bg-white/10 text-slate-400 border-white/15' },
};

async function loadMyFindRequests(countOnly = false) {
  const cfg = getSupabaseRestCfg();
  const listEl = $('find-my-list'), countBadge = $('find-my-count');
  if (!cfg) return;
  try {
    const res = await fetch(`${cfg.baseUrl}/rest/v1/find_requests?client_id=eq.${encodeURIComponent(getClientId())}&select=*&order=created_at.desc`, {
      headers: sbClientHeaders(),
    });
    if (!res.ok) return;
    const rows = await res.json();
    const list = Array.isArray(rows) ? rows : [];
    if (countBadge) {
      countBadge.textContent = String(list.length);
      countBadge.classList.toggle('hidden', list.length === 0);
    }
    if (countOnly || !listEl) return;
    if (!list.length) {
      listEl.innerHTML = `<div class="rounded-2xl border border-white/10 bg-black/25 p-8 text-center text-xs text-slate-400">У вас пока нет запросов на поиск по фото.</div>`;
      return;
    }
    listEl.innerHTML = list.map((req) => {
      const st = FIND_STATUS_LABELS[req.status] || FIND_STATUS_LABELS.new;
      return `<div class="rounded-2xl border border-white/10 bg-black/30 p-3.5 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <span class="font-mono text-xs font-black text-white">#${escapeHtml(req.request_code)}</span>
          <span class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${st.cls}">${st.text}</span>
        </div>
        <div class="flex gap-3">
          <button type="button" data-lightbox-src="${escapeHtml(req.photo_url)}" class="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40">
            <img src="${escapeHtml(req.photo_url)}" alt="Фото запроса" class="h-full w-full object-cover" />
          </button>
          <div class="min-w-0 flex-1 text-xs">
            <p class="text-slate-200">${escapeHtml(req.comment || 'Поиск максимально похожего варианта')}</p>
            <p class="mt-1 text-[10px] text-slate-500">${new Date(req.created_at).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
          </div>
        </div>
        ${req.offer ? renderOfferCardHtml(req.offer, req.request_code) : `<p class="text-[11px] text-slate-400">⏱️ Менеджер подбирает варианты — ответ появится здесь и в чате.</p>`}
      </div>`;
    }).join('');
  } catch { /* ignore */ }
}

$('find-request-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!findSelectedFile) return showToast('Пожалуйста, выберите фото вещи');
  const cfg = getSupabaseRestCfg();
  if (!cfg) return showToast('Supabase не подключён');
  const submitBtn = $('find-submit-btn');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Отправка...'; }
  try {
    const photoUrl = await uploadClientPhotoToSupabase(findSelectedFile, 'find');
    const comment = ($('find-comment')?.value || '').trim();
    const clientName = ($('find-name')?.value || '').trim() || state.user?.email?.split('@')[0] || 'Клиент';
    const clientContact = ($('find-contact')?.value || '').trim() || state.user?.phone || state.user?.email || '';

    let code = '';
    let createdOk = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      code = 'DZ' + Math.floor(10000 + Math.random() * 90000);
      const res = await fetch(`${cfg.baseUrl}/rest/v1/find_requests`, {
        method: 'POST',
        headers: sbClientHeaders({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
        body: JSON.stringify({
          request_code: code,
          client_id: getClientId(),
          client_name: clientName,
          client_contact: clientContact,
          photo_url: photoUrl,
          comment,
          status: 'new',
        }),
      });
      if (res.ok) {
        createdOk = true;
        break;
      }
      if (res.status !== 409) break;
    }
    if (!createdOk) throw new Error('Не удалось создать запрос');

    await ensureChatThread('Поиск по фото', clientName, clientContact, true);
    await sendChatSystemOrClientMsg(
      `📸 Запрос на поиск по фото #${code}${comment ? `\nКомментарий: ${comment}` : ''}`,
      'Поиск по фото',
      photoUrl,
      'find_request',
      { requestCode: code },
    );

    resetFindFormUI();
    notifyAdminTelegram({
      type: 'find',
      code,
      clientName,
      clientContact,
      comment,
      photoUrl,
    });
    if ($('find-success-code')) $('find-success-code').textContent = `#${code}`;
    $('find-request-form')?.classList.add('hidden');
    $('find-success-view')?.classList.remove('hidden');
    loadMyFindRequests(true);
    showToast(`Запрос #${code} принят!`);
  } catch (err) {
    showToast(err.message || 'Ошибка при отправке запроса');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Отправить запрос на поиск'; }
  }
});

let activePageTab = 'catalog';
const DESKTOP_SITE_MQ = window.matchMedia('(min-width: 768px)');
const ALL_PAGE_SECTIONS = ['hero-section', 'advantages', 'catalog', 'find', 'reviews'];
const PAGE_SECTIONS = {
  catalog: ['hero-section', 'advantages', 'catalog'],
  find: ['find'],
  reviews: ['reviews'],
};
const TAB_SCROLL_TARGETS = {
  catalog: 'catalog',
  find: 'find',
  reviews: 'reviews',
};

const BOTTOM_NAV_TABS = ['catalog', 'find', 'reviews', 'chat'];
let currentBottomTab = 'catalog';

function setActiveBottomTab(tab) {
  const idx = BOTTOM_NAV_TABS.indexOf(tab);
  const safeIdx = idx >= 0 ? idx : 0;
  currentBottomTab = BOTTOM_NAV_TABS[safeIdx];
  document.querySelectorAll('[data-bottom-tab]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.bottomTab === currentBottomTab);
  });
  const indicator = $('bottom-nav-indicator');
  if (indicator && !indicator.classList.contains('is-dragging')) {
    indicator.style.transform = `translate3d(${safeIdx * 100}%, 0, 0)`;
  }
  document.querySelectorAll('.site-nav-tab').forEach((el) => {
    const isAct = el.dataset.pageTab === tab;
    el.classList.toggle('text-foreground', isAct);
    el.classList.toggle('text-secondary-foreground', !isAct);
  });
}

function syncDesktopOrMobileSections() {
  const isDesktop = DESKTOP_SITE_MQ.matches;
  const visibleIds = isDesktop ? new Set(ALL_PAGE_SECTIONS) : new Set(PAGE_SECTIONS[activePageTab] || PAGE_SECTIONS.catalog);
  ALL_PAGE_SECTIONS.forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.classList.toggle('hidden', !visibleIds.has(id));
  });
  setActiveBottomTab(activePageTab);
  if (typeof observeScrollReveals === 'function') {
    requestAnimationFrame(() => observeScrollReveals(document));
  }
}

function switchPageTab(tab, scrollTargetId = null, shouldScroll = true) {
  const nextTab = PAGE_SECTIONS[tab] ? tab : 'catalog';
  activePageTab = nextTab;
  if (shouldScroll && window.history?.replaceState) {
    const nextHash = scrollTargetId || (nextTab === 'catalog' ? '' : TAB_SCROLL_TARGETS[nextTab]);
    const nextUrl = nextHash ? `#${nextHash}` : (window.location.pathname + window.location.search);
    try { window.history.replaceState(null, '', nextUrl); } catch { /* ignore */ }
  }

  if (DESKTOP_SITE_MQ.matches) {
    // На компьютерах показываем один полный сайт со всеми секциями и плавно прокручиваем
    ALL_PAGE_SECTIONS.forEach((id) => {
      const el = $(id);
      if (el) el.classList.remove('hidden');
    });
    setActiveBottomTab(nextTab);
    closeMobileMenu();
    showSmartHeader();
    if (state.viewMode === 'orbit') spinShutterApi?.wake();
    if (shouldScroll) {
      const targetId = scrollTargetId || (nextTab === 'catalog' ? null : TAB_SCROLL_TARGETS[nextTab]);
      if (targetId && $(targetId)) {
        $(targetId).scrollIntoView({ behavior: 'smooth' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    return;
  }

  // На телефонах оставляем вкладки Mini App с нижней панелью иконок
  const visibleIds = new Set(PAGE_SECTIONS[nextTab]);
  ALL_PAGE_SECTIONS.forEach((id) => {
    const el = $(id);
    if (!el) return;
    const show = visibleIds.has(id);
    el.classList.toggle('hidden', !show);
    if (show) {
      el.classList.remove('view-panel-enter');
      requestAnimationFrame(() => el.classList.add('view-panel-enter'));
    }
  });
  setActiveBottomTab(nextTab);
  closeMobileMenu();
  showSmartHeader();
  tgMiniApp.syncButtons();
  if (nextTab === 'catalog' && state.viewMode === 'orbit') {
    spinShutterApi?.wake();
  }
  if (shouldScroll) {
    if (scrollTargetId && $(scrollTargetId)) {
      $(scrollTargetId).scrollIntoView({ behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }
}

DESKTOP_SITE_MQ.addEventListener('change', syncDesktopOrMobileSections);

document.addEventListener('click', (e) => {
  const tabEl = e.target.closest('[data-page-tab]');
  if (!tabEl) return;
  if (tabEl.tagName === 'A') e.preventDefault();
  switchPageTab(tabEl.dataset.pageTab, tabEl.dataset.scrollTarget || null);
});

// Переключение между вкладками (Каталог ↔ По фото ↔ Отзывы ↔ Чат) свайпом:
// 1) Свайп/перетаскивание прямо по самой нижней панели с живым движением пилюли
// 2) Свайп влево/вправо по экрану (только на телефонах)
(() => {
  const SWIPE_TABS = BOTTOM_NAV_TABS;
  const activateTab = (targetTab) => {
    if (!SWIPE_TABS.includes(targetTab)) return;
    if (targetTab === 'chat') openChatModal();
    else switchPageTab(targetTab);
  };

  // 1) Живой свайп / скраб прямо по нижней панели навигации
  const track = $('bottom-nav-track');
  const indicator = $('bottom-nav-indicator');
  if (track && indicator) {
    let dragging = false;
    let moved = false;
    let activePointerId = null;
    let startX = 0;
    let startT = 0;
    let startIdx = 0;
    let hoveredIdx = 0;
    let trackRect = null;
    let suppressClickUntil = 0;

    const previewTabAt = (idx) => {
      const clamped = Math.max(0, Math.min(SWIPE_TABS.length - 1, idx));
      if (clamped !== hoveredIdx) {
        hoveredIdx = clamped;
        tgMiniApp.haptic('selection');
      }
      const tabName = SWIPE_TABS[clamped];
      track.querySelectorAll('[data-bottom-tab]').forEach((el) => {
        el.classList.toggle('is-active', el.dataset.bottomTab === tabName);
      });
    };

    const getPosFromClientX = (clientX) => {
      const slotW = trackRect.width / SWIPE_TABS.length;
      return Math.max(0, Math.min(SWIPE_TABS.length - 1, ((clientX - trackRect.left) / slotW) - 0.5));
    };

    track.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      dragging = true;
      moved = false;
      activePointerId = e.pointerId;
      startX = e.clientX;
      startT = Date.now();
      startIdx = Math.max(0, SWIPE_TABS.indexOf(currentBottomTab));
      hoveredIdx = startIdx;
      trackRect = track.getBoundingClientRect();
    });

    track.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== activePointerId || !trackRect || !trackRect.width) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) >= 8) {
        moved = true;
        try { track.setPointerCapture(e.pointerId); } catch {}
        indicator.classList.add('is-dragging');
      }
      if (!moved) return;
      const pos = getPosFromClientX(e.clientX);
      indicator.style.transform = `translate3d(${(pos * 100).toFixed(2)}%, 0, 0)`;
      previewTabAt(Math.round(pos));
    });

    const finishDrag = (e, cancelled = false) => {
      if (!dragging || (e && e.pointerId !== activePointerId)) return;
      const wasMoved = moved;
      const dx = e ? (e.clientX - startX) : 0;
      const dt = Date.now() - startT;
      dragging = false;
      moved = false;
      activePointerId = null;
      indicator.classList.remove('is-dragging');

      if (!wasMoved) return;
      suppressClickUntil = Date.now() + 320;

      if (cancelled) {
        setActiveBottomTab(currentBottomTab);
        return;
      }

      let targetIdx = hoveredIdx;
      if (targetIdx === startIdx && dt < 280 && Math.abs(dx) >= 22) {
        targetIdx = Math.max(0, Math.min(SWIPE_TABS.length - 1, startIdx + (dx > 0 ? 1 : -1)));
      }
      const targetTab = SWIPE_TABS[targetIdx];
      indicator.style.transform = `translate3d(${targetIdx * 100}%, 0, 0)`;
      if (targetTab !== currentBottomTab) {
        activateTab(targetTab);
      } else {
        setActiveBottomTab(targetTab);
      }
    };

    track.addEventListener('pointerup', (e) => finishDrag(e, false));
    track.addEventListener('pointercancel', (e) => finishDrag(e, true));
    track.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
  }

  // 2) Свайп влево/вправо по контенту страницы
  const IGNORE_SEL = '#miniapp-bottom-nav, #spin-shutter-stage, #category-tabs, #chat-topic-bar, .modal-gallery-track, [role="listbox"], input, textarea, select';
  let startX = 0, startY = 0, startT = 0, tracking = false;

  document.addEventListener('touchstart', (e) => {
    if (DESKTOP_SITE_MQ.matches) { tracking = false; return; }
    if (e.touches.length !== 1) { tracking = false; return; }
    const chatOpen = $('chat-modal') && !$('chat-modal').classList.contains('hidden');
    if (isScrollLocked && !chatOpen) { tracking = false; return; }
    if (e.target.closest(IGNORE_SEL)) { tracking = false; return; }
    const t = e.touches[0];
    startX = t.clientX;
    startY = t.clientY;
    startT = Date.now();
    tracking = true;
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    if (!tracking || !e.changedTouches.length) return;
    tracking = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    const dt = Date.now() - startT;
    if (dt > 800 || Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.35) return;

    const chatOpen = $('chat-modal') && !$('chat-modal').classList.contains('hidden');
    if (chatOpen) {
      if (dx > 0) {
        tgMiniApp.haptic('selection');
        closeChatModal();
        switchPageTab('reviews');
      }
      return;
    }

    const curIdx = SWIPE_TABS.indexOf(activePageTab);
    if (curIdx === -1) return;
    const nextIdx = dx < 0 ? curIdx + 1 : curIdx - 1;
    if (nextIdx < 0 || nextIdx >= SWIPE_TABS.length) return;
    tgMiniApp.haptic('selection');
    activateTab(SWIPE_TABS[nextIdx]);
  }, { passive: true });
})();

// Запуск всех модулей магазина и Telegram Mini App
const applySiteTheme = initThemeToggle();
tgMiniApp.init(applySiteTheme);
bindDynamicRipple();
initCustomSelects();
initSmartHeader();
initOffscreenAnimations();
initSpinShutter();
renderStoreReviews();
renderCartBadge();
initOfflineOverlay();
initAuthModal();
switchPageTab('catalog', null, false);
loadProductsFromSupabase();
loadReviewsFromSupabase();
checkChatUnreadBackground();
setInterval(() => {
  if (!document.hidden) checkChatUnreadBackground();
}, 20000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkChatUnreadBackground();
});

