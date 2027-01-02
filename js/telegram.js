// Telegram Mini App (WebApp SDK): нативные кнопки, тема, автологин, запрос контакта, шеринг товаров и deep-links
const tgMiniApp = (() => {
  let tg = null;
  let active = false;
  let mainBtnHandler = null;
  let themeApplyCallback = null;
  let deepLinkConsumed = false;
  let refLinkConsumed = false;

  const isVisible = (id) => {
    const el = document.getElementById(id);
    if (!el || el.classList.contains('hidden')) return false;
    return !el.classList.contains('modal-overlay') || el.classList.contains('is-open');
  };

  const haptic = (type = 'impact', style = 'light') => {
    if (!active || !tg?.HapticFeedback) return;
    try {
      if (type === 'selection') tg.HapticFeedback.selectionChanged();
      else if (type === 'notification') tg.HapticFeedback.notificationOccurred(style || 'success');
      else tg.HapticFeedback.impactOccurred(style || 'light');
    } catch { /* ignore */ }
  };

  const syncChrome = (theme) => {
    if (!active || !tg) return;
    const isLight = theme === 'light';
    const bg = isLight ? '#ebe8e1' : '#100e0b';
    try {
      tg.setHeaderColor?.(bg);
      tg.setBackgroundColor?.(bg);
      tg.setBottomBarColor?.(bg);
    } catch { /* ignore */ }
    syncButtons();
  };

  const handleBack = () => {
    haptic('impact', 'light');
    if (isVisible('photo-lightbox') && typeof closePhotoLightbox === 'function') return closePhotoLightbox();
    if (isVisible('checkout-modal') && typeof closeCheckoutModal === 'function') return closeCheckoutModal();
    if (isVisible('cart-drawer') && typeof closeCartDrawer === 'function') return closeCartDrawer();
    if (isVisible('product-modal') && typeof closeProductModal === 'function') return closeProductModal();
    if (isVisible('find-modal') && typeof closeFindModal === 'function') return closeFindModal();
    if (isVisible('chat-modal') && typeof closeChatModal === 'function') return closeChatModal();
    if (isVisible('auth-modal') && typeof setModalOpen === 'function') { setModalOpen('auth-modal', false); return; }
    if (typeof activePageTab !== 'undefined' && activePageTab !== 'catalog' && typeof switchPageTab === 'function') {
      switchPageTab('catalog');
    }
  };

  const syncButtons = () => {
    if (!active || !tg || typeof state === 'undefined') return;
    const anyModalOpen = ['photo-lightbox', 'checkout-modal', 'cart-drawer', 'product-modal', 'find-modal', 'chat-modal', 'auth-modal'].some(isVisible);

    try {
      const onOtherTab = typeof DESKTOP_SITE_MQ !== 'undefined' && !DESKTOP_SITE_MQ.matches && typeof activePageTab !== 'undefined' && activePageTab !== 'catalog';
      if (anyModalOpen || onOtherTab) tg.BackButton?.show();
      else tg.BackButton?.hide();
    } catch { /* ignore */ }

    try {
      const mb = tg.MainButton;
      if (!mb) return;
      const qty = state.cart.reduce((s, i) => s + i.qty, 0);
      const total = typeof cartSubtotal === 'function' ? cartSubtotal() : 0;
      const cartOpen = isVisible('cart-drawer');
      const otherBlockingOpen = ['checkout-modal', 'product-modal', 'find-modal', 'chat-modal', 'auth-modal', 'photo-lightbox'].some(isVisible);
      const isLight = document.documentElement.dataset.theme === 'light';

      if (qty > 0 && !otherBlockingOpen) {
        const text = cartOpen
          ? `Оформить заказ • ${formatPrice(total)}`
          : `Корзина (${qty}) • ${formatPrice(total)}`;
        mb.setParams({
          text,
          color: isLight ? '#111318' : '#f1f5f9',
          text_color: isLight ? '#ffffff' : '#0e1014',
          is_active: true,
          is_visible: true,
        });
        mainBtnHandler = cartOpen
          ? () => { haptic('impact', 'medium'); closeCartDrawer(); openCheckoutModal(); }
          : () => { haptic('impact', 'light'); openCartDrawer(); };
      } else {
        mb.hide();
        mainBtnHandler = null;
      }
    } catch { /* ignore */ }
  };

  const applyTelegramUser = () => {
    const u = tg?.initDataUnsafe?.user;
    if (!u || typeof state === 'undefined') return;
    const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
    const username = u.username ? String(u.username).replace(/^@/, '') : '';
    const displayName = fullName || (username ? `@${username}` : 'Клиент Telegram');

    if (!state.user) {
      state.user = {
        name: displayName,
        email: username ? `@${username}` : '',
        phone: '',
        telegramId: u.id,
        telegramUsername: username,
        provider: 'telegram',
      };
      saveStored(STORAGE_KEYS.user, state.user);
    } else {
      if (!state.user.telegramId) state.user.telegramId = u.id;
      if (!state.user.telegramUsername && username) state.user.telegramUsername = username;
      if (!state.user.name && displayName) state.user.name = displayName;
    }

    if (!state.checkoutForm.name && fullName) state.checkoutForm.name = fullName;
    const findNameEl = document.getElementById('find-name');
    if (findNameEl && !findNameEl.value) findNameEl.value = fullName || (username ? `@${username}` : '');
    const findContactEl = document.getElementById('find-contact');
    if (findContactEl && !findContactEl.value && username) findContactEl.value = `@${username}`;
    const reviewAuthorEl = document.getElementById('str-author');
    if (reviewAuthorEl && !reviewAuthorEl.value && fullName) reviewAuthorEl.value = fullName;

    // Регистрируем пользователя Telegram как подписчика для рассылок и уведомлений о скидках
    try {
      fetch('/api/subscribers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramId: String(u.id),
          clientId: typeof getClientId === 'function' ? getClientId() : `tg_${u.id}`,
          username,
          firstName: u.first_name || '',
          lastName: u.last_name || '',
          phone: state.user?.phone || '',
        }),
      }).catch(() => {});
    } catch { /* ignore */ }
  };

  // Запрос номера телефона в 1 клик через нативное окно Telegram (tg.requestContact)
  const canRequestContact = () => Boolean(active && typeof tg?.requestContact === 'function');

  const requestPhoneContact = (onPhone) => {
    if (!canRequestContact()) return false;
    haptic('impact', 'light');
    let handled = false;
    const deliver = (rawPhone) => {
      if (handled || !rawPhone) return;
      handled = true;
      const clean = String(rawPhone).trim();
      const formatted = clean.startsWith('+') ? clean : `+${clean}`;
      haptic('notification', 'success');
      onPhone?.(formatted);
    };

    const onContactEvt = (evt) => {
      const ph = evt?.responseUnsafe?.contact?.phone_number || evt?.contact?.phone_number || '';
      if (ph) deliver(ph);
      try { tg.offEvent?.('contactRequested', onContactEvt); } catch { /* ignore */ }
    };

    try {
      tg.onEvent?.('contactRequested', onContactEvt);
      tg.requestContact((ok, resp) => {
        if (ok) {
          const ph = resp?.responseUnsafe?.contact?.phone_number || resp?.contact?.phone_number || '';
          if (ph) deliver(ph);
        }
        setTimeout(() => {
          try { tg.offEvent?.('contactRequested', onContactEvt); } catch { /* ignore */ }
        }, 1500);
      });
      return true;
    } catch {
      return false;
    }
  };

  // Чтение параметра запуска (?startapp=product_ID или ?product=ID)
  const consumeStartProductId = () => {
    if (deepLinkConsumed) return '';
    let rawParam = String(tg?.initDataUnsafe?.start_param || '').trim();
    if (!rawParam) {
      const sp = new URLSearchParams(window.location.search);
      rawParam = (sp.get('startapp') || sp.get('tgWebAppStartParam') || '').trim();
      if (!rawParam && sp.get('product')) {
        deepLinkConsumed = true;
        return sp.get('product').trim();
      }
    }
    if (rawParam.startsWith('product_')) {
      deepLinkConsumed = true;
      return decodeURIComponent(rawParam.slice('product_'.length));
    }
    return '';
  };

  // Чтение реферального параметра запуска (?startapp=ref_CODE или ?ref=CODE)
  const consumeStartReferralCode = () => {
    if (refLinkConsumed) return '';
    let rawParam = String(tg?.initDataUnsafe?.start_param || '').trim();
    const sp = new URLSearchParams(window.location.search);
    if (!rawParam) {
      rawParam = (sp.get('startapp') || sp.get('tgWebAppStartParam') || '').trim();
    }
    if (rawParam && /^ref_/i.test(rawParam)) {
      refLinkConsumed = true;
      return decodeURIComponent(rawParam.replace(/^ref_/i, '')).trim().toUpperCase();
    }
    const qRef = (sp.get('ref') || '').trim();
    if (qRef) {
      refLinkConsumed = true;
      return qRef.replace(/^ref_/i, '').toUpperCase();
    }
    return '';
  };

  const buildReferralUrl = (refCode) => {
    const baseOrigin = window.location.origin + window.location.pathname.replace(/\/index\.html$/i, '/');
    return `${baseOrigin.replace(/\/$/, '')}/?ref=${encodeURIComponent(refCode)}`;
  };

  const shareReferral = async (refCode, friendBonus = 0) => {
    if (!refCode) return;
    haptic('impact', 'light');
    const shareUrl = buildReferralUrl(refCode);
    const bonusPart = friendBonus > 0 && typeof formatPrice === 'function'
      ? ` — переходи по ссылке и получи +${formatPrice(friendBonus)} приветственных бонусов в DAYZDROP CLUB!`
      : ' — оригинальные кроссовки и стритвир с проверкой качества!';
    const shareText = `DAYZ DROP${bonusPart}`;

    if (active && tg?.openTelegramLink) {
      const tgShare = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
      try {
        tg.openTelegramLink(tgShare);
        return;
      } catch { /* fallback below */ }
    }

    if (navigator.share) {
      try {
        await navigator.share({ title: 'DAYZ DROP CLUB', text: shareText, url: shareUrl });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      if (typeof showToast === 'function') showToast('Реферальная ссылка скопирована');
    } catch {
      if (typeof showToast === 'function') showToast(shareUrl);
    }
  };
  const shareProduct = async (product) => {
    if (!product) return;
    haptic('impact', 'light');
    const baseOrigin = window.location.origin + window.location.pathname.replace(/\/index\.html$/i, '/');
    const shareUrl = `${baseOrigin.replace(/\/$/, '')}/?product=${encodeURIComponent(product.id)}`;
    const titleText = typeof formatProductDisplayName === 'function' ? formatProductDisplayName(product) : product.title;
    const priceText = typeof formatPrice === 'function' ? formatPrice(product.price) : '';
    const shareText = `${titleText}${priceText ? ` — ${priceText}` : ''} в DAYZ DROP`;

    if (active && tg?.openTelegramLink) {
      const tgShare = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
      try {
        tg.openTelegramLink(tgShare);
        return;
      } catch { /* fallback below */ }
    }

    if (navigator.share) {
      try {
        await navigator.share({ title: titleText, text: shareText, url: shareUrl });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      if (typeof showToast === 'function') showToast('Ссылка на товар скопирована');
    } catch {
      if (typeof showToast === 'function') showToast(shareUrl);
    }
  };

  const init = (onThemeChange) => {
    themeApplyCallback = onThemeChange;
    tg = window.Telegram?.WebApp || null;
    active = Boolean(tg && (tg.initData || tg.initDataUnsafe?.user || (tg.platform && tg.platform !== 'unknown')));
    if (!active) return;

    document.documentElement.dataset.tgMiniapp = 'true';
    try {
      tg.ready();
      tg.expand();
      tg.disableVerticalSwipes?.();
    } catch { /* ignore */ }

    // Автоматически передаём подписанный Telegram initData во все запросы к /api/* для серверной HMAC-проверки
    if (tg.initData && !window.__dayzTgFetchPatched) {
      window.__dayzTgFetchPatched = true;
      const origFetch = window.fetch.bind(window);
      window.fetch = (input, init = {}) => {
        try {
          const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
          const isSameOriginApi = urlStr.startsWith('/api/') || urlStr.startsWith(window.location.origin + '/api/');
          if (isSameOriginApi && tg.initData) {
            const headers = new Headers(init.headers || (typeof input !== 'string' ? input?.headers : undefined) || {});
            if (!headers.has('X-Telegram-Init-Data')) {
              headers.set('X-Telegram-Init-Data', tg.initData);
            }
            return origFetch(input, { ...init, headers });
          }
        } catch { /* ignore */ }
        return origFetch(input, init);
      };
    }

    applyTelegramUser();

    try {
      tg.BackButton?.onClick(handleBack);
      tg.MainButton?.onClick(() => mainBtnHandler?.());
      tg.onEvent?.('themeChanged', () => {
        try {
          if (!localStorage.getItem('dayz_theme') && themeApplyCallback) {
            themeApplyCallback(tg.colorScheme === 'light' ? 'light' : 'dark', { animate: true, persist: false });
          }
        } catch { /* ignore */ }
      });
    } catch { /* ignore */ }

    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="https://t.me/"]');
      if (!link || !tg?.openTelegramLink) return;
      e.preventDefault();
      try { tg.openTelegramLink(link.href); } catch { window.open(link.href, '_blank', 'noopener'); }
    });

    syncChrome(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  };

  return {
    init,
    syncChrome,
    syncButtons,
    haptic,
    canRequestContact,
    requestPhoneContact,
    consumeStartProductId,
    consumeStartReferralCode,
    buildReferralUrl,
    shareReferral,
    shareProduct,
    isActive: () => active,
  };
})();
