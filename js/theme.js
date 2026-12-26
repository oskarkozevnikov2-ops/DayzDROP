// Переключатель светлой / тёмной темы с сохранением в localStorage и синхронизацией вкладок
function initThemeToggle() {
  const THEME_KEY = 'dayz_theme';
  const root = document.documentElement;
  const toggleBtn = document.getElementById('theme-toggle-btn');
  const mobileBtn = document.getElementById('mobile-theme-btn');
  const mobileLabel = document.getElementById('mobile-theme-label');
  const mobilePill = document.getElementById('mobile-theme-pill');
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  let transitionTimer = null;

  const getCurrentTheme = () => (root.dataset.theme === 'light' ? 'light' : 'dark');

  const syncUI = (theme) => {
    const isLight = theme === 'light';
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(isLight));
      toggleBtn.setAttribute('aria-label', isLight ? 'Включить тёмную тему' : 'Включить светлую тему');
      toggleBtn.setAttribute('title', isLight ? 'Тёмная тема' : 'Светлая тема');
    }
    if (mobileLabel) mobileLabel.textContent = isLight ? 'Тёмная тема' : 'Светлая тема';
    if (mobilePill) mobilePill.textContent = isLight ? 'Светлая' : 'Тёмная';
    if (themeColorMeta) themeColorMeta.setAttribute('content', isLight ? '#f5f4f0' : '#100e0b');
    if (typeof tgMiniApp !== 'undefined') tgMiniApp.syncChrome(theme);
  };

  const applyTheme = (theme, { animate = true, persist = true } = {}) => {
    const isLight = theme === 'light';
    if (animate) {
      root.classList.add('theme-transitioning');
      clearTimeout(transitionTimer);
      transitionTimer = setTimeout(() => root.classList.remove('theme-transitioning'), 320);
    }
    if (isLight) root.dataset.theme = 'light';
    else delete root.dataset.theme;
    syncUI(theme);
    if (persist) {
      try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
    }
  };

  const handleToggle = () => {
    if (typeof tgMiniApp !== 'undefined') tgMiniApp.haptic('selection');
    const next = getCurrentTheme() === 'light' ? 'dark' : 'light';
    applyTheme(next, { animate: true, persist: true });
  };

  syncUI(getCurrentTheme());
  toggleBtn?.addEventListener('click', handleToggle);
  mobileBtn?.addEventListener('click', () => {
    handleToggle();
    if (typeof closeMobileMenu === 'function') closeMobileMenu();
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== THEME_KEY) return;
    applyTheme(e.newValue === 'light' ? 'light' : 'dark', { animate: false, persist: false });
  });
  return applyTheme;
}
