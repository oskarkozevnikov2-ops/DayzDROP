// Каталог товаров (загружается из Supabase)
let PRODUCTS = [];

// Категории одежды, аксессуаров и подписи категорий для универсального каталога
const CLOTHES_CATEGORIES = new Set(['hoodies', 'tshirts', 'pants', 'jackets']);
const ACCESSORY_CATEGORIES = new Set(['accessories', 'belts', 'glasses', 'bags', 'caps', 'jewelry', 'wallets']);
const CATEGORY_LABELS = {
  sneakers: 'Кроссовки',
  hoodies: 'Худи',
  tshirts: 'Футболки',
  pants: 'Штаны',
  jackets: 'Куртки',
  belts: 'Ремни',
  glasses: 'Очки',
  bags: 'Сумки',
  caps: 'Кепки',
  jewelry: 'Украшения',
  wallets: 'Кошельки',
  accessories: 'Аксессуары',
};
const CLOTHES_SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One Size'];

// Приводит любой товар (встроенный или из Supabase) к единому формату витрины
function parseImagesField(raw) {
  if (Array.isArray(raw.images) && raw.images.length) return raw.images.filter(Boolean);
  if (typeof raw.image_url === 'string' && raw.image_url.trim()) {
    const str = raw.image_url.trim();
    if (str.startsWith('[')) {
      try {
        const arr = JSON.parse(str);
        if (Array.isArray(arr)) return arr.filter(Boolean);
      } catch {}
    }
    return [str];
  }
  return raw.image ? [raw.image] : [];
}

function parseProductColors(colorway) {
  return Array.from(new Set(String(colorway || '').split(/[,;/]+/).map((c) => c.trim()).filter(Boolean)));
}

function parseColorStatusesField(raw) {
  let obj = raw;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch { obj = {}; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = String(k || '').trim();
    if (key && ['in_stock', 'preorder', 'out_of_stock'].includes(v)) out[key] = v;
  }
  return out;
}

function getColorStatus(p, color) {
  if (!p) return 'out_of_stock';
  if (color && p.colorStatuses && p.colorStatuses[color]) return p.colorStatuses[color];
  return p.availabilityStatus || (p.inStock === false ? 'out_of_stock' : 'in_stock');
}

function getDefaultAvailableColor(p) {
  if (!p || !Array.isArray(p.colors) || !p.colors.length) return '';
  return p.colors.find((c) => getColorStatus(p, c) === 'in_stock')
    || p.colors.find((c) => getColorStatus(p, c) === 'preorder')
    || p.colors[0];
}

function getOutOfStockColors(p) {
  if (!p || !Array.isArray(p.colors) || p.colors.length < 2 || !p.inStock) return [];
  return p.colors.filter((c) => getColorStatus(p, c) === 'out_of_stock');
}

function normalizeProduct(raw, idx = 0) {
  const images = parseImagesField(raw);
  const rawSizes = typeof raw.sizes === 'string' ? (() => { try { return JSON.parse(raw.sizes); } catch { return [raw.sizes]; } })() : raw.sizes;
  const sizes = (Array.isArray(rawSizes) ? rawSizes : []).map((s) => String(s));
  const rawTitle = String(raw.title || raw.name || '').trim();
  const title = rawTitle.toLowerCase() === 'футболки' ? 'Футболка' : rawTitle;
  const category = CATEGORY_LABELS[raw.category] ? raw.category : 'sneakers';
  const brand = category === 'sneakers'
    ? String(raw.brand || (['Nike', 'Adidas', 'New Balance', 'Balenciaga'].includes(raw.category) ? raw.category : '') || 'Dayz Drop')
    : String(raw.brand || '').trim();
  const colorway = raw.colorway ? String(raw.colorway) : '';
  const colors = parseProductColors(colorway);
  const colorStatuses = parseColorStatusesField(raw.color_statuses || raw.colorStatuses);
  const rawStatus = String(raw.availability_status || raw.availabilityStatus || '').trim();
  const baseStatus = ['in_stock', 'preorder', 'out_of_stock'].includes(rawStatus)
    ? rawStatus
    : ((raw.in_stock === false || raw.inStock === false) ? 'out_of_stock' : 'in_stock');
  let availabilityStatus = baseStatus;
  if (colors.length >= 2 && Object.keys(colorStatuses).length > 0) {
    const vals = colors.map((c) => colorStatuses[c] || baseStatus);
    availabilityStatus = vals.includes('in_stock') ? 'in_stock' : (vals.includes('preorder') ? 'preorder' : 'out_of_stock');
  }
  return {
    id: String(raw.id),
    category,
    brand,
    title,
    colorway,
    colors,
    colorStatuses,
    price: Number(raw.price) || 0,
    oldPrice: raw.old_price != null ? Number(raw.old_price) : (raw.oldPrice ?? null),
    sizes: sizes.length ? sizes : ['One Size'],
    images,
    image: images[0] || '',
    material: raw.material ? String(raw.material) : '',
    season: raw.season ? String(raw.season) : '',
    description: raw.description ? String(raw.description) : '',
    availabilityStatus,
    inStock: availabilityStatus !== 'out_of_stock',
    createdAt: raw.created_at ? (Date.parse(raw.created_at) || 0) : (Date.now() - idx * 1000),
  };
}

// Бейдж статуса товара (🟢 В НАЛИЧИИ / 🟡 ПОД ЗАКАЗ / 🔴 Нет в наличии)
function renderStatusBadgeHtml(status, compact = true) {
  if (status === 'preorder') {
    return compact
      ? `<span class="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-950/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-200 backdrop-blur-sm">🟡 Под заказ</span>`
      : `<span class="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-amber-200">🟡 Под заказ</span>`;
  }
  if (status === 'out_of_stock') {
    return compact
      ? `<span class="inline-flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-950/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-rose-200 backdrop-blur-sm">Нет в наличии</span>`
      : `<span class="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-rose-200">Нет в наличии</span>`;
  }
  return compact
    ? `<span class="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-950/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-200 backdrop-blur-sm">🟢 В наличии</span>`
    : `<span class="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-emerald-200">🟢 В наличии</span>`;
}

// Мета-строка товара: бренд и категория (без дублирования, если категория уже есть в названии)
const CATEGORY_TITLE_ALIASES = {
  sneakers: ['кроссовки', 'кроссовок'],
  hoodies: ['худи'],
  tshirts: ['футболки', 'футболка'],
  pants: ['штаны'],
  jackets: ['куртки', 'куртка'],
  belts: ['ремни', 'ремень'],
  glasses: ['очки'],
  bags: ['сумки', 'сумка', 'рюкзак'],
  caps: ['кепки', 'кепка', 'шапка', 'панама'],
  jewelry: ['украшения', 'украшение', 'кольцо', 'цепь', 'браслет'],
  wallets: ['кошельки', 'кошелёк', 'кошелек', 'картхолдер'],
  accessories: ['аксессуары', 'аксессуар'],
};

function formatProductMeta(p) {
  const catLabel = CATEGORY_LABELS[p.category] || '';
  const titleLower = String(p.title || '').trim().toLowerCase();
  const aliases = CATEGORY_TITLE_ALIASES[p.category] || (catLabel ? [catLabel.toLowerCase()] : []);
  const titleHasCat = Boolean(titleLower && aliases.some((alias) => titleLower.includes(alias)));

  if (p.brand) {
    return (catLabel && !titleHasCat) ? `${p.brand} • ${catLabel}` : p.brand;
  }
  return titleHasCat ? '' : catLabel;
}

function getProductCardHeadings(p) {
  const fullTitle = String(p.title || '').trim();
  const meta = formatProductMeta(p);
  if (p.brand && meta) {
    return { top: fullTitle, main: meta };
  }
  return { top: meta, main: fullTitle };
}

function formatProductDisplayName(p) {
  if (!p) return '';
  const title = String(p.title || '').trim();
  const brand = String(p.brand || '').trim();
  if (!brand) return title;
  if (!title) return brand;
  if (title.toLowerCase().includes(brand.toLowerCase())) return title;
  return `${brand} • ${title}`;
}

function formatProductSpecsHtml(p) {
  return [
    p.colorway ? `<span><span class="font-semibold text-slate-300">Цвет:</span> ${escapeHtml(p.colorway)}</span>` : '',
    p.material ? `<span><span class="font-semibold text-slate-300">Материал:</span> ${escapeHtml(p.material)}</span>` : '',
  ].filter(Boolean).join('<span class="text-slate-600" aria-hidden="true">•</span>');
}


// Доступные способы оплаты при оформлении заказа
const PAYMENT_METHODS = [
  { id: 'card', title: 'Банковская карта', short: 'Карта' },
  { id: 'payme', title: 'Payme', short: 'Payme' },
  { id: 'click', title: 'Click', short: 'Click' },
  { id: 'cash', title: 'При получении', short: 'Наличные' },
];

// Ключи localStorage для сохранения корзины, отзывов и аккаунта между перезагрузками
const STORAGE_KEYS = {
  cart: 'dayz_drop_cart_v1',
  sneakerReviews: 'dayz_drop_sneaker_reviews_v1',
  storeReviews: 'dayz_drop_store_reviews_v3',
  user: 'dayz_drop_user_v1',
};

// Загрузка массива и сохранение данных в localStorage с защитой от ошибок
const loadStoredArray = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

const saveStored = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore quota/privacy errors */ }
};

// Стартовые отзывы на отдельные модели (используются для расчёта рейтинга)
const DEFAULT_SNEAKER_REVIEWS = [
  { id: 1, productId: 'nb-9060', author: 'Дмитрий К.', rating: 5, date: '10 дек 2026', text: 'Невероятно удобная подошва, расцветка Castlerock вживую смотрится очень дорого. Размер 42 сел ровно по ноге.' },
  { id: 2, productId: 'nike-jordan-4', author: 'Тимур А.', rating: 5, date: '08 дек 2026', text: 'Black Cat — просто космос! Нубук плотный, швы идеальные, бирки проверил — 100% оригинал.' },
  { id: 3, productId: 'adidas-samba-og', author: 'Елена М.', rating: 5, date: '04 дек 2026', text: 'Классические Samba на каждый день — мягкая кожа, стильно смотрятся практически с любым образом.' },
];

// Стартовые отзывы о магазине для вертикальной бегущей ленты
const DEFAULT_STORE_REVIEWS = [
  { id: 1, author: 'Илья С.', city: 'Ташкент', rating: 5, date: '11 дек 2026', text: 'Привезли на следующий день два размера на выбор, оплатил только после примерки. Сервис топ.' },
  { id: 2, author: 'Анна Р.', city: 'Самарканд', rating: 5, date: '07 дек 2026', text: 'Заказывала New Balance со скидкой 20%. Коробка целая, всё аккуратно упаковано.' },
  { id: 3, author: 'Максим Т.', city: 'Бухара', rating: 5, date: '02 дек 2026', text: 'Менеджер помог подобрать размер по длине стельки в сантиметрах, подошли идеально.' },
  { id: 4, author: 'Диёр М.', city: 'Ташкент', rating: 5, date: '29 ноя 2026', text: 'Курьер приехал точно ко времени, дал спокойно примерить пару дома перед оплатой.' },
  { id: 5, author: 'Камила Н.', city: 'Ташкент', rating: 5, date: '25 ноя 2026', text: 'Переживала за оригинальность, но все бирки и швы идеальные. Проверила по коду — оригинал.' },
  { id: 6, author: 'Тимур А.', city: 'Фергана', rating: 4, date: '21 ноя 2026', text: 'Доставка в регион заняла 3 дня вместо 2, но упаковано в дополнительную плотную коробку и качество отличное.' },
  { id: 7, author: 'Алина В.', city: 'Ташкент', rating: 5, date: '18 ноя 2026', text: 'Ответили в Telegram за пару минут, сразу подсказали наличие нужного размера.' },
  { id: 8, author: 'Сардор К.', city: 'Наманган', rating: 5, date: '14 ноя 2026', text: 'Брал Jordan на подарок — приехали в идеальном состоянии, без единого залома на коробке.' },
  { id: 9, author: 'Мария Л.', city: 'Ташкент', rating: 5, date: '10 ноя 2026', text: 'Очень удобная оплата через Payme, всё прошло быстро и без лишних вопросов.' },
  { id: 10, author: 'Руслан Д.', city: 'Андижан', rating: 5, date: '06 ноя 2026', text: 'Уже третья пара из Dayz Drop. Всегда чётко по размеру и быстрая отправка.' },
  { id: 11, author: 'Зарина О.', city: 'Ташкент', rating: 5, date: '02 ноя 2026', text: 'Оформила заказ ночью, утром уже подтвердили и вечером доставили к двери.' },
  { id: 12, author: 'Артём Б.', city: 'Нукус', rating: 5, date: '28 окт 2026', text: 'Редко где так внимательно относятся к упаковке и проверке пары перед отправкой.' },
];

// Таблица соответствия размеров EU и длины стопы в сантиметрах
const SIZE_GUIDE = [
  [36, '22.5'], [37, '23.5'], [38, '24.0'], [39, '24.5'], [40, '25.0'],
  [41, '26.0'], [42, '26.5'], [43, '27.5'], [44, '28.0'], [45, '29.0'],
];

// Глобальное состояние приложения (фильтры, корзина, оформление, пользователь)
const state = {
  categoryTab: 'all',
  brand: 'Все',
  clothesType: 'all',
  accessoryType: 'all',
  query: '',
  viewMode: 'grid',
  sizeFilter: '',
  sortBy: 'default',
  cart: loadStoredArray(STORAGE_KEYS.cart, []).filter((c) => c && typeof c.productId === 'string' && Number(c.qty) > 0),
  selectedId: null,
  selectedSize: '',
  selectedColor: '',
  selectedImageIdx: 0,
  paymentMethod: 'card',
  promoCode: '',
  promoDiscount: 0,
  checkoutForm: { name: '', phone: '', address: '' },
  checkoutSuccess: null,
  sneakerReviews: loadStoredArray(STORAGE_KEYS.sneakerReviews, DEFAULT_SNEAKER_REVIEWS),
  storeReviews: loadStoredArray(STORAGE_KEYS.storeReviews, DEFAULT_STORE_REVIEWS),
  user: (() => {
    try {
      const u = JSON.parse(localStorage.getItem(STORAGE_KEYS.user) || 'null');
      return u && (typeof u.email === 'string' && u.email || typeof u.phone === 'string' && u.phone) ? u : null;
    } catch { return null; }
  })(),
};

// Вспомогательные функции: выбор элементов, защита от XSS, поиск товара, форматирование цен и фильтрация
const $ = (id) => document.getElementById(id);
const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (str) => String(str ?? '').replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
let PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.id, p]));
const registerCustomCartProducts = () => {
  state.cart.forEach((c) => {
    if (c && c.customProduct && typeof c.customProduct.id === 'string' && !PRODUCT_MAP.has(c.customProduct.id)) {
      PRODUCT_MAP.set(c.customProduct.id, c.customProduct);
    }
  });
};
const rebuildProductMap = () => {
  PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.id, p]));
  registerCustomCartProducts();
};
registerCustomCartProducts();
const findProduct = (id) => PRODUCT_MAP.get(id);
const PRICE_FMT = new Intl.NumberFormat('ru-RU');
const REDUCED_MOTION_MQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const formatPrice = (n) => PRICE_FMT.format(n) + ' сум';
const discountPct = (p) => (p.oldPrice && p.oldPrice > p.price ? Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100) : 0);
const defaultSize = (sizes) => (sizes.includes('42') ? '42' : (sizes.includes('M') ? 'M' : (sizes[0] || 'One Size')));
const formatSizeLabel = (size, category) => (category === 'sneakers' && /^\d+$/.test(String(size)) ? `${size} EU` : String(size));
const matchesCategoryTab = (p, tab) => {
  if (tab === 'all') return true;
  if (tab === 'sneakers') return p.category === 'sneakers';
  if (tab === 'clothes') return CLOTHES_CATEGORIES.has(p.category);
  if (tab === 'accessories') return ACCESSORY_CATEGORIES.has(p.category);
  return p.category === tab;
};
const itemWord = (c) => {
  if (state.categoryTab === 'sneakers') {
    return c % 10 === 1 && c % 100 !== 11 ? 'пара' : c % 10 >= 2 && c % 10 <= 4 && (c % 100 < 10 || c % 100 >= 20) ? 'пары' : 'пар';
  }
  return c % 10 === 1 && c % 100 !== 11 ? 'товар' : c % 10 >= 2 && c % 10 <= 4 && (c % 100 < 10 || c % 100 >= 20) ? 'товара' : 'товаров';
};
const productRating = (id) => {
  const list = state.sneakerReviews.filter((r) => r.productId === id);
  return list.length ? { avg: (list.reduce((s, r) => s + r.rating, 0) / list.length).toFixed(1), count: list.length } : { avg: '5.0', count: 0 };
};
const matchesSubFilter = (p) => {
  if (state.categoryTab === 'clothes') {
    return state.clothesType === 'all' || p.category === state.clothesType;
  }
  if (state.categoryTab === 'accessories') {
    return state.accessoryType === 'all' || p.category === state.accessoryType;
  }
  return state.brand === 'Все' || p.brand === state.brand;
};

const SEARCH_SYNONYMS = {
  sneakers: 'кроссовки кроссовок кеды обувь shoes sneaker',
  hoodies: 'худи толстовка кофта свитшот hoodie sweatshirt',
  tshirts: 'футболки футболка майка тишка tshirt t-shirt tee',
  pants: 'штаны брюки джинсы джоггеры карго pants trousers jeans cargo',
  jackets: 'куртки куртка ветровка пуховик бомбер жилетка jacket coat',
  belts: 'ремни ремень пояс belt',
  glasses: 'очки солнцезащитные glasses sunglasses',
  bags: 'сумки сумка рюкзак барсетка мессенджер шоппер bag backpack',
  caps: 'кепки кепка бейсболка шапка панама cap hat beanie',
  jewelry: 'украшения украшение кольцо цепь браслет jewelry ring chain',
  wallets: 'кошельки кошелек картхолдер портмоне wallet cardholder',
  accessories: 'аксессуары аксессуар accessories',
};
const COLOR_SYNONYMS = [
  ['черн', 'black'],
  ['бел', 'white'],
  ['сер', 'grey gray graphite графит'],
  ['син', 'blue navy'],
  ['зел', 'green olive хаки khaki'],
  ['красн', 'red burgundy борд'],
  ['беж', 'beige cream кремов'],
  ['коричн', 'brown'],
];
const normSearchStr = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
const stemSearchToken = (tok) => {
  if (tok.length <= 3) return tok;
  return tok.replace(/(ые|ие|ого|его|ому|ему|ой|ый|ий|ая|яя|ое|ее|ов|ев|ами|ями|ах|ях|ам|ям|ом|ем|ки|ка|ку|ке|ы|и|а|я|у|ю|е|о)$/u, '') || tok;
};

const getFilteredProducts = (applyGridFilters = false) => {
  const rawQ = normSearchStr(state.query).trim();
  const tokens = rawQ ? rawQ.split(/\s+/).filter(Boolean) : [];
  let list = PRODUCTS.filter((p) => {
    if (!matchesCategoryTab(p, state.categoryTab) || !matchesSubFilter(p)) return false;
    if (!tokens.length) return true;
    const baseHay = normSearchStr(`${p.title} ${p.brand} ${p.colorway} ${p.material} ${p.season} ${p.description} ${CATEGORY_LABELS[p.category] || ''} ${p.category} ${SEARCH_SYNONYMS[p.category] || ''}`);
    let extraColors = '';
    for (const [ruStem, enWords] of COLOR_SYNONYMS) {
      if (baseHay.includes(ruStem) || enWords.split(' ').some((w) => baseHay.includes(w))) {
        extraColors += ` ${ruStem} ${enWords}`;
      }
    }
    const hay = baseHay + extraColors;
    return tokens.every((tok) => {
      if (hay.includes(tok)) return true;
      const stemmed = stemSearchToken(tok);
      return stemmed.length >= 3 && hay.includes(stemmed);
    });
  });
  if (applyGridFilters) {
    if (state.sizeFilter) list = list.filter((p) => p.sizes.includes(state.sizeFilter));
    if (state.sortBy === 'newest') list = [...list].sort((a, b) => b.createdAt - a.createdAt);
    else if (state.sortBy === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
    else if (state.sortBy === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
    else if (state.sortBy === 'discount') list = [...list].sort((a, b) => discountPct(b) - discountPct(a));
  }
  return list;
};

// Показ всплывающего уведомления (toast) в углу экрана
let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  $('toast-msg').textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// Блокировка прокрутки фона при открытии любого модального окна или офлайн-экрана
const MODAL_IDS = ['product-modal', 'cart-drawer', 'checkout-modal', 'auth-modal', 'find-modal', 'chat-modal', 'photo-lightbox', 'offline-overlay'];
let lockedScrollY = 0, isScrollLocked = false;
const syncBodyScrollLock = (forceLock = false) => {
  const shouldLock = forceLock || MODAL_IDS.some((id) => {
    const el = $(id);
    return el && !el.classList.contains('hidden') && (!el.classList.contains('modal-overlay') || el.classList.contains('is-open'));
  });
  if (shouldLock && !isScrollLocked) {
    lockedScrollY = window.scrollY;
    const sbw = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.classList.add('scroll-locked');
    document.body.classList.add('scroll-locked');
    document.body.style.top = `-${lockedScrollY}px`;
    if (sbw > 0) document.body.style.paddingRight = `${sbw}px`;
    isScrollLocked = true;
  } else if (!shouldLock && isScrollLocked) {
    document.documentElement.classList.remove('scroll-locked');
    document.body.classList.remove('scroll-locked');
    document.body.style.top = '';
    document.body.style.paddingRight = '';
    isScrollLocked = false;
    window.scrollTo({ top: lockedScrollY, behavior: 'instant' });
  }
  tgMiniApp.syncButtons();
};
const setModalOpen = (id, open) => { $(id).classList.toggle('hidden', !open); syncBodyScrollLock(); };

/*
 * Удаление белого студийного фона и тени под подошвой на Canvas:
 * - Сохраняет внутренние пиксели кроссовка (включая белую кожу, сетку и подошву).
 * - Убирает внешний белый фон, тени под носком/пяткой и фон в арках подошвы.
 * - Сглаживает внешний 1px-контур, чтобы на тёмном фоне не оставалось белой окантовки.
 */
const cutoutCache = new Map();
function removeBgOnCanvas(src) {
  if (cutoutCache.has(src)) return cutoutCache.get(src);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = Math.min(1, 640 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const rw = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const rh = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = rw; canvas.height = rh;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, rw, rh);
        const imgData = ctx.getImageData(0, 0, rw, rh), px = imgData.data, N = rw * rh;
        const BG = 1, SHADOW = 2;
        const mark = new Uint8Array(N), queue = new Int32Array(N);
        const lumaArr = new Uint8Array(N), chromaArr = new Uint8Array(N), minRgbArr = new Uint8Array(N);
        for (let p = 0, o = 0; p < N; p++, o += 4) {
          const r = px[o], g = px[o + 1], b = px[o + 2];
          const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
          lumaArr[p] = ((r * 299 + g * 587 + b * 114) / 1000) | 0;
          chromaArr[p] = mx - mn;
          minRgbArr[p] = mn;
        }
        const dx = [1, -1, 0, 0], dy = [0, 0, 1, -1];
        const step = (a, b) => Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]);
        const isWhiteBg = (p) => minRgbArr[p] >= 244 && chromaArr[p] <= 10;

        // Pass 1: flood-fill pure white studio background from image borders
        let head = 0, tail = 0;
        const seed = (p) => { if (!mark[p] && isWhiteBg(p)) { mark[p] = BG; queue[tail++] = p; } };
        for (let x = 0; x < rw; x++) { seed(x); seed((rh - 1) * rw + x); }
        for (let y = 0; y < rh; y++) { seed(y * rw); seed(y * rw + rw - 1); }
        while (head < tail) {
          const cur = queue[head++], cx = cur % rw, cy = (cur / rw) | 0, co = cur * 4;
          for (let k = 0; k < 4; k++) {
            const nx = cx + dx[k], ny = cy + dy[k];
            if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
            const np = ny * rw + nx;
            if (mark[np]) continue;
            if (isWhiteBg(np) && step(co, np * 4) <= 14) { mark[np] = BG; queue[tail++] = np; }
          }
        }

        let minX = rw, maxX = 0, minY = rh, maxY = 0;
        for (let p = 0; p < N; p++) {
          if (!mark[p]) {
            const x = p % rw, y = (p / rw) | 0;
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }

        if (maxY > minY && maxX > minX) {
          const shoeH = maxY - minY, shoeW = maxX - minX;
          const sandwichLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.22));
          const maxSandwichThickness = Math.max(14, Math.round(shoeH * 0.095));

          // Pass 2A: erase detached horizontal floor-shadow tails under upturned heels & toes
          for (let x = minX; x <= maxX; x++) {
            let yBot = -1;
            for (let y = rh - 1; y >= sandwichLimitY; y--) {
              if (!mark[y * rw + x]) { yBot = y; break; }
            }
            if (yBot < 0 || (yBot + 1 < rh && mark[(yBot + 1) * rw + x] !== BG)) continue;
            let yTopBg = -1, minSegL = 255, maxSegCh = 0;
            const limitTop = Math.max(sandwichLimitY, yBot - maxSandwichThickness);
            for (let y = yBot; y >= limitTop; y--) {
              const p = y * rw + x;
              if (mark[p] === BG) { yTopBg = y; break; }
              const L = lumaArr[p], ch = chromaArr[p];
              if (L < minSegL) minSegL = L;
              if (ch > maxSegCh) maxSegCh = ch;
            }
            if (yTopBg >= 0 && minSegL >= 110 && maxSegCh <= 55) {
              for (let y = yBot; y > yTopBg; y--) mark[y * rw + x] = SHADOW;
            }
          }

          // Pass 2B: column-wise bottom-up contact shadow, lug-notch & midfoot arch remover
          const slopeLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.075));
          const shadedCeilLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.078));
          const highArchLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.148));
          const midArchX0 = minX + Math.round(shoeW * 0.20);
          const midArchX1 = minX + Math.round(shoeW * 0.62);
          const lugNotchX1 = minX + Math.round(shoeW * 0.88);
          const maxWhiteArchDist = Math.max(18, Math.round(shoeH * 0.068));
          const maxLugHalfWidth = Math.max(16, Math.round(shoeW * 0.032));

          for (let x = minX; x <= maxX; x++) {
            let yStart = -1;
            for (let y = rh - 1; y >= slopeLimitY; y--) {
              if (!mark[y * rw + x]) { yStart = y; break; }
            }
            if (yStart < 0 || (yStart + 1 < rh && !mark[(yStart + 1) * rw + x])) continue;

            const isMidArch = x >= midArchX0 && x <= midArchX1;
            const inLugZone = x >= midArchX0 && x <= lugNotchX1;
            let prevL = 255, troughY = yStart + 1, troughL = 255, yy = yStart;
            for (; yy >= slopeLimitY; yy--) {
              const p = yy * rw + x;
              if (mark[p]) { troughY = yy; break; }
              const L = lumaArr[p], ch = chromaArr[p];
              if (ch > (L >= 180 ? 34 : 20)) break;
              const minShadowFloor = (isMidArch && yy - 18 >= 0 && lumaArr[(yy - 18) * rw + x] >= 170) ? 84 : 95;
              if (L < minShadowFloor) break;
              if (prevL - L >= 36 && L < 170) {
                const up2 = Math.max(0, yy - 2), up5 = Math.max(0, yy - 5), up14 = Math.max(0, yy - 14), up24 = Math.max(0, yy - 24);
                const l2 = lumaArr[up2 * rw + x], l5 = lumaArr[up5 * rw + x], l14 = lumaArr[up14 * rw + x], l24 = lumaArr[up24 * rw + x];
                const ch2 = chromaArr[up2 * rw + x];
                if ((l2 < 175 && l5 < L + 14 && l14 < 190 && l24 < 225) || ch2 > 20) break;
              }
              if (L > troughL + 3) break;
              mark[p] = SHADOW;
              if (L < troughL) { troughL = L; troughY = yy; }
              prevL = L;
            }

            const scanLim = inLugZone ? highArchLimitY : shadedCeilLimitY;
            if (troughL < 252 && yy >= scanLim) {
              let peakL = troughL, confirmY = -1, prevScanL = troughL, greyRubberCount = 0;
              for (let sy = yy; sy >= scanLim; sy--) {
                const sp = sy * rw + x;
                if (mark[sp] === BG) { confirmY = sy; break; }
                if (mark[sp] === SHADOW) break;
                const sL = lumaArr[sp], sCh = chromaArr[sp];
                const rebound = peakL - troughL;

                if (sy >= troughY - 9 && peakL < 192 && sL < 96 && troughL - sL >= 24) {
                  confirmY = sy + 1; break;
                }

                if (inLugZone && greyRubberCount < 6 && (troughY - sy) <= maxWhiteArchDist && sL >= 246 && rebound >= 16 && sCh <= 10) {
                  let archTop = -1, whiteRows = 0, pureRows = 0, pureMidY = sy, runMaxL = sL;
                  const checkLim = Math.max(minY, highArchLimitY - 10);
                  for (let ay = sy; ay >= checkLim; ay--) {
                    const ap = ay * rw + x;
                    if (mark[ap]) break;
                    const aL = lumaArr[ap], aCh = chromaArr[ap];
                    if (aL >= 244 && aCh <= 10) whiteRows++;
                    if (minRgbArr[ap] >= 253 && aCh <= 2) { pureRows++; pureMidY = ay; }
                    if (isMidArch) {
                      if (whiteRows >= 2 && (runMaxL - aL >= 45 || aCh >= 16 || aL < 115)) { archTop = ay + 1; break; }
                    } else if (troughL < 185 && pureRows >= 6 && aL < 80) {
                      let darkL = false, darkR = false;
                      for (let d = 1; d <= maxLugHalfWidth && x - d >= 0; d++) if (lumaArr[pureMidY * rw + x - d] < 95) { darkL = true; break; }
                      for (let d = 1; d <= maxLugHalfWidth && x + d < rw; d++) if (lumaArr[pureMidY * rw + x + d] < 95) { darkR = true; break; }
                      if (darkL && darkR) archTop = ay + 1;
                      break;
                    }
                    if (aL > runMaxL) runMaxL = aL;
                  }
                  if (archTop >= 0) { confirmY = archTop; break; }
                }

                if (sy >= shadedCeilLimitY) {
                  const up1P = Math.max(0, sy - 1) * rw + x, up2P = Math.max(0, sy - 2) * rw + x;
                  const minAboveL = Math.min(sL, lumaArr[up1P], lumaArr[up2P]);
                  const maxAboveCh = Math.max(sCh, chromaArr[up1P], chromaArr[up2P]);

                  if (sL < 108 && rebound >= 4 && peakL - sL >= 28) { confirmY = sy + 1; break; }
                  if (sCh >= 19 && rebound >= 5 && (peakL - sL >= 18 || sCh >= 45 || sL < 168)) { confirmY = sy + 1; break; }
                  if (greyRubberCount < 5 && rebound >= 12 && peakL >= 155 && sL < 160 && (peakL - sL >= 32 || prevScanL - sL >= 24)) { confirmY = sy + 1; break; }
                  if (sL < troughL - 5 && rebound >= 5) {
                    if ((minAboveL < 108 && peakL - minAboveL >= 30) || (maxAboveCh >= 20 && peakL - minAboveL >= 20) || (greyRubberCount < 5 && peakL >= 160 && peakL - minAboveL >= 38)) {
                      confirmY = (sL < 112 || sCh >= 19) ? sy + 1 : sy; break;
                    }
                  }
                }

                const minGapL = (isMidArch && sy - 16 >= 0 && lumaArr[(sy - 16) * rw + x] >= 170) ? 84 : 96;
                if (sCh > 20 || sL < minGapL) break;
                if (sL < troughL - 6) break;
                if (sL >= 125 && sL <= 170 && sCh >= 8) greyRubberCount++;

                if (sL > peakL) peakL = sL;
                prevScanL = sL;
              }
              if (confirmY >= 0) {
                for (let sy = yy; sy >= confirmY; sy--) {
                  const sp = sy * rw + x;
                  if (!mark[sp]) mark[sp] = SHADOW;
                }
              }
            }
          }

          // Pass 2C: whole-column segment wedge cleaner with topological slope continuity
          const wedgeLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.16));
          const maxWedgeH = Math.max(24, Math.round(shoeH * 0.105));
          for (let iter = 0; iter < 180; iter++) {
            let changed = false;
            for (let dir = 0; dir < 2; dir++) {
              const xStart = dir === 0 ? minX + 1 : maxX - 1;
              const xEnd = dir === 0 ? maxX : minX;
              const xStep = dir === 0 ? 1 : -1;
              const prevX = -xStep;
              for (let x = xStart; x !== xEnd; x += xStep) {
                let yBot = -1;
                for (let y = rh - 2; y >= wedgeLimitY; y--) {
                  if (!mark[y * rw + x]) { yBot = y; break; }
                }
                if (yBot < 4 || !mark[(yBot + 1) * rw + x]) continue;
                if (!mark[yBot * rw + x + prevX] || !mark[(yBot - 2) * rw + x + prevX]) continue;

                const topLim = Math.max(wedgeLimitY, yBot - maxWedgeH);
                let segMaxL = 0, segMaxCh = 0, greySoleCount = 0, prevSegL = -1, cutTop = -1;
                for (let sy = yBot; sy >= topLim; sy--) {
                  const sp = sy * rw + x;
                  if (mark[sp] === BG) { cutTop = sy + 1; break; }
                  if (mark[sp] === SHADOW) break;

                  const sL = lumaArr[sp], sCh = chromaArr[sp];
                  if (sy < yBot) {
                    if (sL < 108 && segMaxL >= 120 && segMaxL - sL >= 24) { cutTop = sy + 1; break; }
                    if (segMaxCh <= 20 && sCh >= 19 && (segMaxL - sL >= 20 || sCh >= 42)) { cutTop = sy + 1; break; }
                    if (segMaxCh > 20 && sCh >= segMaxCh + 24 && (segMaxL - sL >= 18 || sCh >= 75)) { cutTop = sy + 1; break; }
                    if (greySoleCount < 5 && segMaxL >= 172 && sL < 166 && segMaxL - sL >= 36 && (prevSegL - sL >= 18 || segMaxL - sL >= 48)) { cutTop = sy + 1; break; }
                  }

                  if (sL < 108 || sCh > 58) break;
                  if (sL >= 135 && sL <= 168 && sCh >= 10) greySoleCount++;
                  if (sL > segMaxL) segMaxL = sL;
                  if (sCh > segMaxCh) segMaxCh = sCh;
                  prevSegL = sL;
                }
                if (cutTop >= 0 && cutTop <= yBot && mark[Math.min(rh - 1, cutTop + 4) * rw + x + prevX]) {
                  for (let sy = yBot; sy >= cutTop; sy--) {
                    if (!mark[sy * rw + x]) mark[sy * rw + x] = SHADOW;
                  }
                  changed = true;
                }
              }
            }
            if (!changed) break;
          }

          // Pass 2D: remove narrow light shadow crumbs/pins hanging downward from the bottom of the sole
          const crumbLimitY = Math.max(minY, maxY - Math.round(shoeH * 0.075));
          for (let iter = 0; iter < 6; iter++) {
            for (let y = rh - 2; y >= crumbLimitY; y--) {
              for (let x = minX + 1; x < maxX - 1; x++) {
                const p = y * rw + x;
                if (mark[p] || !mark[p + rw]) continue;
                const L = lumaArr[p], ch = chromaArr[p];
                if (L < 110 || ch > 48) continue;
                let leftDist = -1, rightDist = -1;
                for (let d = 1; d <= 9 && x - d >= 0; d++) if (mark[p - d]) { leftDist = d; break; }
                for (let d = 1; d <= 9 && x + d < rw; d++) if (mark[p + d]) { rightDist = d; break; }
                if (leftDist > 0 && rightDist > 0 && leftDist + rightDist <= 16) mark[p] = SHADOW;
              }
            }
          }
        }

        // Pass 3: clean 1px anti-aliased edge while keeping 100% of interior sneaker pixels untouched
        const out = new Uint8ClampedArray(px);
        let bx0 = rw, by0 = rh, bx1 = 0, by1 = 0;
        for (let y = 0; y < rh; y++) {
          for (let x = 0; x < rw; x++) {
            const p = y * rw + x, o = p * 4;
            if (mark[p]) { out[o + 3] = 0; continue; }
            let touchesBg = false, touchesShadow = false, adjBgL = 255;
            for (let k = 0; k < 4; k++) {
              const nx = x + dx[k], ny = y + dy[k];
              if (nx >= 0 && ny >= 0 && nx < rw && ny < rh) {
                const np = ny * rw + nx;
                if (mark[np]) {
                  touchesBg = true;
                  if (mark[np] === SHADOW) {
                    touchesShadow = true;
                    const nl = lumaArr[np];
                    if (nl < adjBgL) adjBgL = nl;
                  }
                }
              }
            }
            if (touchesBg) {
              const L = lumaArr[p];
              let best = -1, bestL = L;
              for (let oy = -2; oy <= 2; oy++) {
                for (let ox = -2; ox <= 2; ox++) {
                  const nx = x + ox, ny = y + oy;
                  if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
                  const np = ny * rw + nx;
                  if (mark[np]) continue;
                  const nl = lumaArr[np];
                  if (nl < bestL) { bestL = nl; best = np * 4; }
                }
              }
              if (touchesShadow) {
                const refW = Math.max(L + 1, adjBgL, 165);
                if (best >= 0 && bestL < L - 10) {
                  const a = Math.max(0.04, Math.min(1, (refW - L) / Math.max(1, refW - bestL)));
                  out[o] = px[best]; out[o + 1] = px[best + 1]; out[o + 2] = px[best + 2];
                  out[o + 3] = Math.round(a * 255);
                }
              } else if (best >= 0 && (L >= 238 || bestL < L - 22) && bestL < L - 8) {
                const a = Math.max(0.08, Math.min(1, (255 - L) / Math.max(1, 255 - bestL)));
                out[o] = px[best]; out[o + 1] = px[best + 1]; out[o + 2] = px[best + 2];
                out[o + 3] = Math.round(a * 255);
              } else if (L >= 242 && chromaArr[p] <= 10) {
                out[o + 3] = 85;
              }
            }
            if (out[o + 3] > 25) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
          }
        }

        if (bx1 <= bx0 || by1 <= by0) { canvas.width = 0; canvas.height = 0; return resolve(src); }
        ctx.putImageData(new ImageData(out, rw, rh), 0, 0);
        const cw = bx1 - bx0 + 1, ch = by1 - by0 + 1, pad = Math.max(8, Math.round(Math.max(cw, ch) * 0.05));
        const res = document.createElement('canvas');
        res.width = cw + pad * 2; res.height = ch + pad * 2;
        res.getContext('2d').drawImage(canvas, bx0, by0, cw, ch, pad, pad, cw, ch);
        canvas.width = 0; canvas.height = 0;
        const done = (url) => { res.width = 0; res.height = 0; resolve(url); };
        if (res.toBlob) {
          res.toBlob((blob) => {
            if (blob) return done(URL.createObjectURL(blob));
            res.toBlob((pngBlob) => done(pngBlob ? URL.createObjectURL(pngBlob) : src), 'image/png');
          }, 'image/webp', 0.92);
        } else {
          done(res.toDataURL('image/png'));
        }
      } catch { resolve(src); }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
  cutoutCache.set(src, promise);
  return promise;
}

// Фоновая поочерёдная очистка фото кроссовок (только студийных фото StockX) в свободное время браузера
let cutoutRunId = 0;
function initTransparentCutouts() {
  const runId = ++cutoutRunId;
  const scheduleIdle = window.requestIdleCallback
    ? (fn) => window.requestIdleCallback(fn, { timeout: 600 })
    : (fn) => setTimeout(fn, 60);
  const targets = PRODUCTS.filter((p) => p.image && p.image.includes('images.stockx.com') && !p.cutoutReady);
  if (!targets.length) return;
  const order = [];
  for (let step = 0, len = targets.length; order.length < len; step++) {
    if (step === 0) order.push(targets[0]);
    else {
      if (step < len) order.push(targets[step]);
      if (len - step > step) order.push(targets[len - step]);
    }
  }
  let idx = 0;
  const prefetch = (i) => {
    if (i < order.length && !cutoutCache.has(order[i].image)) {
      const im = new Image(); im.crossOrigin = 'anonymous'; im.src = order[i].image;
    }
  };
  function next() {
    if (runId !== cutoutRunId || idx >= order.length) return;
    const p = order[idx++];
    const wasCached = cutoutCache.has(p.image);
    prefetch(idx);
    removeBgOnCanvas(p.image).then((cleanUrl) => {
      if (runId !== cutoutRunId) return;
      p.image = cleanUrl;
      if (p.images.length) p.images[0] = cleanUrl;
      p.cutoutReady = true;
      const safeId = window.CSS && CSS.escape ? CSS.escape(p.id) : p.id.replace(/"/g, '\\"');
      document.querySelectorAll(`img[data-sneaker-id="${safeId}"]`).forEach((el) => {
        el.src = cleanUrl;
        el.classList.remove('opacity-0');
      });
      if (wasCached) next();
      else scheduleIdle(next);
    });
  }
  scheduleIdle(next);
}

// Эффект расходящейся волны (ripple) при нажатии на кнопки .btn-dynamic
function bindDynamicRipple() {
  document.addEventListener('pointerdown', (e) => {
    const target = e.target.closest('.btn-dynamic');
    if (!target) return;
    const { clientX, clientY } = e;
    requestAnimationFrame(() => {
      const rect = target.getBoundingClientRect(), size = Math.max(rect.width, rect.height) * 0.85;
      const ripple = document.createElement('span');
      ripple.className = 'btn-ripple';
      Object.assign(ripple.style, { width: size + 'px', height: size + 'px', left: clientX - rect.left - size / 2 + 'px', top: clientY - rect.top - size / 2 + 'px' });
      target.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
    });
  }, { passive: true });
}

// Добавление товара в корзину и обновление счётчика на иконке
function addToCart(productId, size, color = '') {
  const p = findProduct(productId);
  if (!p) return;
  const normColor = String(color || getDefaultAvailableColor(p) || '').trim();
  const effectiveStatus = normColor ? getColorStatus(p, normColor) : p.availabilityStatus;
  if (effectiveStatus === 'out_of_stock' || !p.inStock) {
    return showToast(normColor ? `Цвет «${normColor}» временно отсутствует` : 'К сожалению, товар временно распродан');
  }
  const normSize = String(size);
  const existing = state.cart.find((c) => c.productId === productId && String(c.size) === normSize && String(c.color || '') === normColor);
  existing ? (existing.qty += 1) : state.cart.push({ productId, size: normSize, color: normColor, qty: 1 });
  saveStored(STORAGE_KEYS.cart, state.cart);
  renderCartBadge();
  const cartBtn = $('open-cart-btn');
  if (cartBtn) {
    cartBtn.classList.remove('cart-pop');
    requestAnimationFrame(() => cartBtn.classList.add('cart-pop'));
  }
  tgMiniApp.haptic('notification', 'success');
  showCartNotch(p, normSize, normColor);
}

let cartNotchTimer = null;
function showCartNotch(product, normSize, normColor = '') {
  const notch = $('cart-notch');
  const displayName = formatProductDisplayName(product) || 'Добавлено в корзину';
  const variantMeta = [normColor, formatSizeLabel(normSize, product.category)].filter(Boolean).join(' • ');
  if (!notch) return showToast(`${displayName} (${variantMeta}) добавлено в корзину`);
  const img = $('cart-notch-img');
  const titleEl = $('cart-notch-title');
  const metaEl = $('cart-notch-meta');
  const totalQty = state.cart.reduce((s, i) => s + i.qty, 0);
  if (img) {
    if (product.image) {
      img.src = product.image;
      img.style.visibility = 'visible';
    } else {
      img.removeAttribute('src');
      img.style.visibility = 'hidden';
    }
  }
  if (titleEl) titleEl.textContent = displayName;
  if (metaEl) metaEl.textContent = `${variantMeta} • В корзине: ${totalQty}`;
  const alreadyOpen = notch.classList.contains('is-open');
  notch.classList.add('is-open');
  if (alreadyOpen) {
    notch.classList.remove('is-bump');
    requestAnimationFrame(() => notch.classList.add('is-bump'));
  }
  clearTimeout(cartNotchTimer);
  cartNotchTimer = setTimeout(() => {
    notch.classList.remove('is-open', 'is-bump');
  }, 5000);
}

$('cart-notch')?.addEventListener('click', () => {
  clearTimeout(cartNotchTimer);
  $('cart-notch')?.classList.remove('is-open', 'is-bump');
  openCartDrawer();
});

let lastCartBadgeCount = -1;
const renderCartBadge = () => {
  const badge = $('cart-badge');
  const btn = $('open-cart-btn');
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  btn?.classList.toggle('has-items', count > 0);
  btn?.closest('.cart-btn-wrap')?.classList.toggle('has-items', count > 0);
  if (!badge) return;
  badge.textContent = count > 0 ? String(count) : '';
  badge.classList.toggle('hidden', count <= 0);
  if (count > 0 && count !== lastCartBadgeCount && lastCartBadgeCount !== -1) {
    badge.classList.remove('cart-badge-pop');
    requestAnimationFrame(() => badge.classList.add('cart-badge-pop'));
  }
  lastCartBadgeCount = count;
  tgMiniApp.syncButtons();
};

let spinShutterApi = null;

// Открытие, закрытие и анимация «перелёта» фото кроссовка в модальное окно товара
let productModalCloseTimer = null, productModalAnimSeq = 0, activeFlyGhost = null;
function clearFlyGhost() {
  if (activeFlyGhost) { activeFlyGhost.remove(); activeFlyGhost = null; }
}

function openProductModal(id, sourceEl = null) {
  const p = findProduct(id);
  if (!p) return;
  clearTimeout(productModalCloseTimer);
  clearFlyGhost();
  const seq = ++productModalAnimSeq;
  const modal = $('product-modal'), panel = modal.querySelector('.modal-panel');
  const reducedMotion = REDUCED_MOTION_MQ.matches;
  const srcRect = sourceEl && !reducedMotion ? sourceEl.getBoundingClientRect() : null;
  const canFly = Boolean(srcRect && srcRect.width > 12 && srcRect.height > 12);

  state.selectedId = id;
  state.selectedSize = (state.sizeFilter && p.sizes.includes(state.sizeFilter)) ? state.sizeFilter : defaultSize(p.sizes);
  state.selectedColor = getDefaultAvailableColor(p);
  state.selectedImageIdx = 0;
  renderProductModal(true);

  modal.classList.remove('hidden', 'is-open');
  syncBodyScrollLock(true);
  if (panel) panel.scrollTop = 0;

  let ghost = null, dstImg = null;
  if (canFly && panel) {
    panel.style.transition = 'none';
    panel.style.transform = 'none';
    dstImg = modal.querySelector('#product-modal-body img');
    const dstRect = dstImg ? dstImg.getBoundingClientRect() : null;
    panel.style.transform = '';
    void modal.offsetWidth;
    panel.style.transition = '';

    if (dstImg && dstRect && dstRect.width > 12 && dstRect.height > 12) {
      const dx = (srcRect.left + srcRect.width / 2) - (dstRect.left + dstRect.width / 2);
      const dy = (srcRect.top + srcRect.height / 2) - (dstRect.top + dstRect.height / 2);
      const scale = Math.max(0.25, Math.min(1.6, Math.min(srcRect.width / dstRect.width, srcRect.height / dstRect.height)));
      dstImg.style.opacity = '0';

      const srcRadiusPx = parseFloat(getComputedStyle(sourceEl).borderRadius) || 16;
      const panelRadius = getComputedStyle(panel).borderRadius || '16px';
      const rawDstRadius = parseFloat(getComputedStyle(dstImg).borderRadius) || 0;
      const dstRadius = rawDstRadius > 0
        ? getComputedStyle(dstImg).borderRadius
        : (window.innerWidth < 768 ? `${panelRadius} ${panelRadius} 0px 0px` : `${panelRadius} 0px 0px ${panelRadius}`);
      ghost = document.createElement('img');
      ghost.src = sourceEl.currentSrc || sourceEl.src || p.image;
      ghost.alt = '';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.className = 'sneaker-fly-ghost';
      ghost.style.objectFit = getComputedStyle(dstImg).objectFit || 'cover';
      ghost.style.left = `${dstRect.left}px`;
      ghost.style.top = `${dstRect.top}px`;
      ghost.style.width = `${dstRect.width}px`;
      ghost.style.height = `${dstRect.height}px`;
      ghost.style.borderRadius = `${(srcRadiusPx / scale).toFixed(2)}px`;
      ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
      document.body.appendChild(ghost);
      activeFlyGhost = ghost;
      void ghost.offsetWidth;
      ghost.dataset.dstRadius = dstRadius;
    }
  } else {
    void modal.offsetWidth;
  }

  requestAnimationFrame(() => {
    if (seq !== productModalAnimSeq) return;
    modal.classList.add('is-open');
    if (ghost) {
      ghost.style.borderRadius = ghost.dataset.dstRadius || '12px';
      ghost.style.transform = 'translate3d(0, 0, 0) scale(1)';
      let finished = false;
      const finishFly = () => {
        if (finished || seq !== productModalAnimSeq) return;
        finished = true;
        if (dstImg) {
          dstImg.style.transition = 'none';
          dstImg.style.opacity = '';
          void dstImg.offsetWidth;
          dstImg.style.transition = '';
        }
        clearFlyGhost();
      };
      ghost.addEventListener('transitionend', (e) => { if (e.propertyName === 'transform') finishFly(); }, { once: true });
      setTimeout(finishFly, 520);
    }
  });
}

function closeProductModal() {
  const modal = $('product-modal');
  if (modal.classList.contains('hidden') && !modal.classList.contains('is-open')) return;
  clearTimeout(productModalCloseTimer);
  clearFlyGhost();
  const seq = ++productModalAnimSeq;
  const dstImg = modal.querySelector('#product-modal-body img');
  if (dstImg) dstImg.style.opacity = '';
  state.selectedId = null;
  modal.classList.remove('is-open');
  syncBodyScrollLock();
  const delay = REDUCED_MOTION_MQ.matches ? 0 : 350;
  productModalCloseTimer = setTimeout(() => {
    if (seq === productModalAnimSeq) modal.classList.add('hidden');
  }, delay);
}

// Отрисовка содержимого карточки товара (галерея, универсальные размеры, цена, наличие)
function renderProductModal(animate = false) {
  const p = findProduct(state.selectedId);
  if (!p) return;
  if (!animate) clearFlyGhost();
  const pct = discountPct(p), reviews = state.sneakerReviews.filter((r) => r.productId === p.id), body = $('product-modal-body');
  const images = p.images.length ? p.images : (p.image ? [p.image] : []);
  const hasMultiple = images.length > 1;
  const isSneakers = p.category === 'sneakers';
  const slidesHtml = images.length
    ? images.map((src, i) => `
    <div class="modal-gallery-slide">
      <img ${i === 0 ? `id="modal-main-img" data-sneaker-id="${escapeHtml(p.id)}"` : ''} src="${escapeHtml(src)}" data-lightbox-src="${escapeHtml(src)}" alt="${escapeHtml(p.title)} — фото ${i + 1}" decoding="async" class="h-[195px] w-full cursor-zoom-in rounded-2xl object-contain sm:h-[230px] md:h-auto md:aspect-square" />
    </div>`).join('')
    : `<div class="modal-gallery-slide"><div class="flex h-[195px] w-full items-center justify-center rounded-2xl bg-white/[0.04] font-display text-2xl font-black text-slate-500 sm:h-[230px] md:h-auto md:aspect-square">DD</div></div>`;
  const navControlsHtml = hasMultiple ? `
    <button type="button" data-gallery-nav="-1" aria-label="Предыдущее фото" class="modal-gallery-nav left-3">
      <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" /></svg>
    </button>
    <button type="button" data-gallery-nav="1" aria-label="Следующее фото" class="modal-gallery-nav right-3">
      <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7" /></svg>
    </button>
    <span id="modal-gallery-counter" class="pointer-events-none absolute left-2 top-2 z-[5] rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white backdrop-blur-md md:left-3 md:top-3 md:px-2.5 md:py-1 md:text-[11px]">${state.selectedImageIdx + 1} / ${images.length}</span>` : '';
  const thumbsHtml = hasMultiple
    ? `<div class="pointer-events-none absolute inset-x-0 bottom-1.5 z-[6] flex justify-center px-2 md:bottom-2.5 md:px-3"><div class="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-black/45 p-1 backdrop-blur-md md:gap-1.5 md:rounded-2xl md:p-1.5">${images.map((src, i) => `<button type="button" data-modal-thumb="${i}" aria-label="Фото ${i + 1}" class="h-7 w-7 shrink-0 overflow-hidden rounded-md sm:h-9 sm:w-9 sm:rounded-lg md:h-11 md:w-11 md:rounded-xl ${i === state.selectedImageIdx ? 'ring-2 ring-white/90 opacity-100' : 'opacity-65 hover:opacity-100'} transition-all"><img src="${escapeHtml(src)}" alt="" decoding="async" class="h-full w-full object-cover" /></button>`).join('')}</div></div>`
    : '';
  const { top, main } = getProductCardHeadings(p);
  const colors = Array.isArray(p.colors) ? p.colors : [];
  const activeColor = colors.length ? (colors.includes(state.selectedColor) ? state.selectedColor : getDefaultAvailableColor(p)) : '';
  state.selectedColor = activeColor;
  const activeStatus = activeColor ? getColorStatus(p, activeColor) : p.availabilityStatus;
  const activeInStock = activeStatus !== 'out_of_stock';
  const statusNoteText = (st, col) => {
    if (st === 'preorder') return col ? `Цвет «${col}» привезём для вас под заказ.` : 'Товара сейчас нет на складе — привезём для вас под заказ.';
    if (st === 'out_of_stock') return col ? `Цвет «${col}» временно отсутствует — выберите другой доступный цвет или уточните в чате.` : 'Временно отсутствует — уточните наличие в чате.';
    return col ? `Цвет «${col}» в наличии — можно заказать сразу.` : 'Товар уже у нас — можно заказать сразу.';
  };
  const statusNoteClass = (st) => (st === 'preorder' ? 'text-amber-300/90' : (st === 'out_of_stock' ? 'text-rose-300/90' : 'text-emerald-300/90'));
  const colorPickerHtml = colors.length >= 2
    ? `<div>
        <div class="mb-1.5 flex items-center justify-between gap-2 md:mb-2">
          <div class="text-[11px] font-bold uppercase tracking-wider text-secondary-foreground md:text-xs">Выберите цвет</div>
          <span id="modal-selected-color-label" class="text-[11px] font-semibold text-slate-300">${escapeHtml(activeColor)}</span>
        </div>
        <div class="flex flex-wrap gap-1.5 md:gap-2">${colors.map((c) => {
          const cSt = getColorStatus(p, c);
          const isOut = cSt === 'out_of_stock';
          const isSel = c === activeColor;
          const dotCls = cSt === 'preorder' ? 'bg-amber-400' : (isOut ? 'bg-rose-400' : 'bg-emerald-400');
          return `<button type="button" data-color="${escapeHtml(c)}" class="btn-dynamic inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-all md:px-3 md:py-1.5 ${isSel ? (isOut ? 'border-rose-400/70 bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/50' : 'bg-primary text-primary-foreground border-primary shadow-sm') : (isOut ? 'border-white/10 bg-[#1d1a16]/60 text-slate-500 opacity-65 hover:opacity-90' : 'bg-[#1d1a16] text-foreground border-white/10 hover:border-white/25')}">
            <span class="h-2 w-2 shrink-0 rounded-full ${dotCls}" aria-hidden="true"></span>
            <span class="${isOut ? 'line-through' : ''}">${escapeHtml(c)}</span>
            ${isOut ? `<span class="text-[10px] font-semibold opacity-80">(нет)</span>` : ''}
          </button>`;
        }).join('')}</div>
      </div>`
    : '';
  const descLong = Boolean(p.description && p.description.length > 65);
  const descHtml = p.description
    ? `<div>
        <p id="modal-desc-text" class="text-xs leading-snug text-secondary-foreground sm:text-sm md:leading-relaxed ${descLong ? 'line-clamp-2' : ''}">${escapeHtml(p.description)}</p>
        ${descLong ? `<button id="modal-desc-toggle" type="button" aria-expanded="false" class="mt-0.5 text-xs font-bold text-slate-200 underline underline-offset-2 transition-colors hover:text-white">Больше</button>` : ''}
      </div>`
    : '';
  body.innerHTML = `<div class="grid grid-cols-1 gap-2 p-3 sm:gap-3 sm:p-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:items-center md:gap-0 md:p-0">
    <div class="relative w-full overflow-hidden rounded-2xl md:row-span-2">
      ${navControlsHtml}
      <div id="modal-gallery-track" class="modal-gallery-track">${slidesHtml}</div>
      ${thumbsHtml}
    </div>
    <div class="${animate ? 'modal-desc-stagger ' : ''}min-w-0 space-y-1.5 md:space-y-3 md:p-5 md:pb-2 md:pr-14">
      <div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground md:text-xs">${escapeHtml(top)}</span>
          <span id="modal-status-badge">${renderStatusBadgeHtml(activeStatus, true)}</span>
        </div>
        <h3 class="mt-0.5 text-lg font-black leading-tight text-primary sm:text-xl md:mt-1 md:text-2xl">${escapeHtml(main)}</h3>
        <p id="modal-status-note" class="mt-0.5 text-[11px] leading-snug md:mt-1 md:text-xs ${statusNoteClass(activeStatus)}">${escapeHtml(statusNoteText(activeStatus, colors.length >= 2 ? activeColor : ''))}</p>
      </div>
      ${descHtml}
    </div>
    <div class="${animate ? 'modal-desc-stagger ' : ''}space-y-2 md:col-start-2 md:space-y-3.5 md:px-5 md:pb-5 md:pt-2">
      ${(p.colorway || p.material || p.season) ? `<div class="flex flex-wrap gap-x-3 gap-y-0.5 rounded-xl border border-white/[0.06] bg-black/30 px-2.5 py-1.5 text-[11px] text-secondary-foreground md:block md:space-y-1.5 md:p-3 md:text-xs">${p.colorway ? `<div><span class="font-bold text-foreground">Цвет:</span> ${escapeHtml(p.colorway)}</div>` : ''}${p.material ? `<div><span class="font-bold text-foreground">Материалы:</span> ${escapeHtml(p.material)}</div>` : ''}${p.season ? `<div><span class="font-bold text-foreground">Сезон:</span> ${escapeHtml(p.season)}</div>` : ''}</div>` : ''}
      ${colorPickerHtml}
      <div>
        <div class="mb-1.5 flex items-center justify-between gap-2 md:mb-2">
          <div class="text-[11px] font-bold uppercase tracking-wider text-secondary-foreground md:text-xs">${isSneakers ? 'Выберите размер (EU)' : 'Выберите размер'}</div>
          ${isSneakers ? `<button id="toggle-size-guide" type="button" aria-expanded="false" class="text-[11px] font-semibold text-muted-foreground underline underline-offset-2 transition-colors hover:text-primary">Таблица размеров</button>` : ''}
        </div>
        <div class="flex flex-wrap gap-1.5 md:gap-2">${p.sizes.map((s) => `<button type="button" data-size="${escapeHtml(s)}" class="btn-dynamic ${String(s) === String(state.selectedSize) ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-[#1d1a16] text-foreground border-white/10 hover:border-white/25'} rounded-lg border px-2.5 py-1 text-xs font-bold md:px-3 md:py-1.5 md:text-sm">${escapeHtml(s)}</button>`).join('')}</div>
        ${isSneakers ? `<div id="size-guide-panel" class="hidden mt-2.5 overflow-hidden rounded-xl border border-white/10 bg-black/30 p-2.5 text-[11px] md:mt-3">
          <div class="grid grid-cols-5 gap-1.5 text-center">${SIZE_GUIDE.map(([eu, cm]) => `<div class="rounded-lg border border-white/10 bg-[#1d1a16]/80 px-1.5 py-1"><div class="font-bold text-primary">${eu} EU</div><div class="text-muted-foreground">${cm} см</div></div>`).join('')}</div>
        </div>` : ''}
      </div>
      <div class="flex items-center justify-between gap-2 border-t border-border pt-2.5 md:gap-3 md:pt-4">
        <div class="whitespace-nowrap">${pct > 0 && p.oldPrice ? `<div class="text-xs text-subtle line-through">${formatPrice(p.oldPrice)}</div>` : ''}<div class="text-lg font-black text-primary sm:text-xl md:text-2xl">${formatPrice(p.price)}</div></div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="modal-ask-chat-btn" type="button" class="btn-dynamic rounded-xl border border-slate-400/25 bg-white/[0.05] px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/[0.12] hover:text-white md:py-2.5">Вопрос</button>
          <button id="modal-add-btn" type="button" ${activeInStock ? '' : 'disabled'} class="btn-dynamic btn-shine flex-1 shrink-0 whitespace-nowrap rounded-xl ${activeInStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-70'} px-4 py-2 text-xs font-bold min-[360px]:flex-none md:py-2.5">${activeInStock ? (activeStatus === 'preorder' ? 'Заказать' : 'Добавить в корзину') : 'Нет в наличии'}</button>
        </div>
      </div>
      ${reviews.length ? `<div class="border-t border-border pt-4"><h4 class="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Отзывы о модели (${reviews.length})</h4><div class="space-y-2 max-h-36 overflow-y-auto pr-1">${reviews.map((r) => `<div class="rounded-xl bg-black/30 p-3 text-xs"><div class="flex justify-between font-bold text-foreground"><span>${escapeHtml(r.author)}</span><span>${'★'.repeat(r.rating)}</span></div><p class="mt-1 text-secondary-foreground">${escapeHtml(r.text)}</p></div>`).join('')}</div></div>` : ''}
    </div>
  </div>`;

  const track = $('modal-gallery-track');
  if (track && hasMultiple) {
    if (state.selectedImageIdx > 0) {
      track.scrollTo({ left: state.selectedImageIdx * track.clientWidth, behavior: 'auto' });
    }
    let galleryTicking = false;
    track.addEventListener('scroll', () => {
      if (galleryTicking) return;
      galleryTicking = true;
      requestAnimationFrame(() => {
        const w = track.clientWidth || 1;
        const idx = Math.max(0, Math.min(images.length - 1, Math.round(track.scrollLeft / w)));
        if (idx !== state.selectedImageIdx) syncModalGalleryIndicators(idx, images.length);
        galleryTicking = false;
      });
    }, { passive: true });
  }
}

function syncModalGalleryIndicators(idx, total) {
  state.selectedImageIdx = idx;
  const body = $('product-modal-body');
  if (!body) return;
  const counter = $('modal-gallery-counter');
  if (counter) counter.textContent = `${idx + 1} / ${total}`;
  body.querySelectorAll('[data-modal-thumb]').forEach((btn, i) => {
    btn.className = `h-6 w-6 shrink-0 overflow-hidden rounded-md sm:h-8 sm:w-8 sm:rounded-lg md:h-11 md:w-11 md:rounded-xl ${i === idx ? 'ring-2 ring-white/90 opacity-100' : 'opacity-65 hover:opacity-100'} transition-all`;
  });
}

function scrollModalGalleryTo(idx, smooth = true) {
  const p = findProduct(state.selectedId);
  const track = $('modal-gallery-track');
  if (!p || !track) return;
  const total = p.images.length || 1;
  const target = ((idx % total) + total) % total;
  syncModalGalleryIndicators(target, total);
  track.scrollTo({ left: target * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
}

// Делегирование событий внутри карточки товара (без пересоздания DOM при смене размера/цвета/фото)
$('product-modal-body')?.addEventListener('click', (e) => {
  const p = findProduct(state.selectedId);
  if (!p) return;
  const colorBtn = e.target.closest('[data-color]');
  if (colorBtn) {
    const picked = colorBtn.dataset.color;
    state.selectedColor = picked;
    const cSt = getColorStatus(p, picked);
    const cInStock = cSt !== 'out_of_stock';
    const body = $('product-modal-body');
    body.querySelectorAll('[data-color]').forEach((btn) => {
      const btnColor = btn.dataset.color;
      const btnOut = getColorStatus(p, btnColor) === 'out_of_stock';
      const isSel = btnColor === picked;
      btn.className = `btn-dynamic inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-all ${isSel ? (btnOut ? 'border-rose-400/70 bg-rose-500/20 text-rose-100 ring-1 ring-rose-400/50' : 'bg-primary text-primary-foreground border-primary shadow-sm') : (btnOut ? 'border-white/10 bg-[#1d1a16]/60 text-slate-500 opacity-65 hover:opacity-90' : 'bg-[#1d1a16] text-foreground border-white/10 hover:border-white/25')}`;
    });
    const colorLbl = $('modal-selected-color-label');
    if (colorLbl) colorLbl.textContent = picked;
    const statusBadge = $('modal-status-badge');
    if (statusBadge) statusBadge.innerHTML = renderStatusBadgeHtml(cSt, true);
    const statusNote = $('modal-status-note');
    if (statusNote) {
      statusNote.className = `mt-0.5 text-[10px] leading-snug sm:text-[11px] md:mt-1 md:text-xs ${cSt === 'preorder' ? 'text-amber-300/90' : (cSt === 'out_of_stock' ? 'text-rose-300/90' : 'text-emerald-300/90')}`;
      statusNote.textContent = cSt === 'preorder'
        ? `Цвет «${picked}» привезём для вас под заказ.`
        : (cSt === 'out_of_stock'
          ? `Цвет «${picked}» временно отсутствует — выберите другой доступный цвет или уточните в чате.`
          : `Цвет «${picked}» в наличии — можно заказать сразу.`);
    }
    const addBtn = $('modal-add-btn');
    if (addBtn) {
      addBtn.disabled = !cInStock;
      addBtn.className = `btn-dynamic btn-shine flex-1 shrink-0 whitespace-nowrap rounded-xl ${cInStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-70'} px-4 py-2 text-xs font-bold min-[360px]:flex-none md:py-2.5`;
      addBtn.textContent = cInStock ? (cSt === 'preorder' ? 'Заказать' : 'Добавить в корзину') : 'Нет в наличии';
    }
    return;
  }
  const sizeBtn = e.target.closest('[data-size]');
  if (sizeBtn) {
    state.selectedSize = sizeBtn.dataset.size;
    $('product-modal-body').querySelectorAll('[data-size]').forEach((btn) => {
      const active = btn.dataset.size === state.selectedSize;
      btn.className = `btn-dynamic ${active ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-[#1d1a16] text-foreground border-white/10 hover:border-white/25'} rounded-lg border px-3 py-1.5 text-sm font-bold`;
    });
    return;
  }
  const navBtn = e.target.closest('[data-gallery-nav]');
  if (navBtn) {
    scrollModalGalleryTo(state.selectedImageIdx + Number(navBtn.dataset.galleryNav));
    return;
  }
  const thumbBtn = e.target.closest('[data-modal-thumb]');
  if (thumbBtn) {
    scrollModalGalleryTo(Number(thumbBtn.dataset.modalThumb));
    return;
  }
  const descToggle = e.target.closest('#modal-desc-toggle');
  if (descToggle) {
    const descEl = $('modal-desc-text');
    if (descEl) {
      const expanded = !descEl.classList.toggle('line-clamp-2');
      descToggle.setAttribute('aria-expanded', String(expanded));
      descToggle.textContent = expanded ? 'Свернуть' : 'Больше';
    }
    return;
  }
  const guideBtn = e.target.closest('#toggle-size-guide');
  if (guideBtn) {
    const panel = $('size-guide-panel');
    if (panel) guideBtn.setAttribute('aria-expanded', String(!panel.classList.toggle('hidden')));
    return;
  }
  if (e.target.closest('#modal-ask-chat-btn')) {
    const prodLabel = formatProductDisplayName(p);
    const colorPart = state.selectedColor ? `, цвет ${state.selectedColor}` : '';
    closeProductModal();
    openChatModal('Вопрос по товару', `Здравствуйте! Подскажите по товару: ${prodLabel} (размер ${formatSizeLabel(state.selectedSize, p.category)}${colorPart})`);
    return;
  }
  if (e.target.closest('#modal-add-btn')) {
    const activeSt = state.selectedColor ? getColorStatus(p, state.selectedColor) : p.availabilityStatus;
    if (activeSt !== 'out_of_stock' && p.inStock) {
      addToCart(p.id, state.selectedSize, state.selectedColor);
      closeProductModal();
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const modal = $('product-modal');
  if (!modal || modal.classList.contains('hidden') || !modal.classList.contains('is-open')) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const p = findProduct(state.selectedId);
  if (!p || p.images.length <= 1) return;
  e.preventDefault();
  scrollModalGalleryTo(state.selectedImageIdx + (e.key === 'ArrowRight' ? 1 : -1));
});

// Выдвижная корзина: список товаров, изменение количества, удаление и переход к оплате
const openCartDrawer = () => { renderCartDrawer(); setModalOpen('cart-drawer', true); };
const closeCartDrawer = () => setModalOpen('cart-drawer', false);

function removeCartRow(idx) {
  const targetItem = state.cart[idx];
  if (!targetItem) return;
  const row = $('cart-items-body')?.querySelector(`[data-cart-row="${idx}"]`);
  const commitRemove = (withAnim) => {
    const curIdx = state.cart.indexOf(targetItem);
    if (curIdx === -1) return;
    state.cart.splice(curIdx, 1);
    saveStored(STORAGE_KEYS.cart, state.cart);
    renderCartBadge();
    renderCartDrawer(withAnim ? { idx: -1, delta: -1 } : null);
  };
  if (!row || REDUCED_MOTION_MQ.matches) {
    commitRemove(false);
    return;
  }
  if (row.classList.contains('cart-row-exit')) return;
  row.classList.add('cart-row-exit');
  setTimeout(() => commitRemove(true), 230);
}

$('cart-items-body')?.addEventListener('click', (e) => {
  if (e.target.closest('#cart-go-catalog')) {
    closeCartDrawer();
    switchPageTab('catalog', 'spin-shutter');
    return;
  }
  const qtyBtn = e.target.closest('[data-qty-idx]');
  if (qtyBtn) {
    const idx = Number(qtyBtn.dataset.qtyIdx), delta = Number(qtyBtn.dataset.delta);
    if (!state.cart[idx]) return;
    if (state.cart[idx].qty + delta <= 0) { removeCartRow(idx); return; }
    state.cart[idx].qty += delta;
    saveStored(STORAGE_KEYS.cart, state.cart);
    renderCartBadge(); renderCartDrawer({ idx, delta });
    return;
  }
  const remBtn = e.target.closest('[data-remove-idx]');
  if (remBtn) removeCartRow(Number(remBtn.dataset.removeIdx));
});

$('cart-footer')?.addEventListener('click', (e) => {
  if (e.target.closest('#checkout-btn')) { closeCartDrawer(); openCheckoutModal(); return; }
  if (e.target.closest('#clear-cart-btn')) {
    state.cart = [];
    saveStored(STORAGE_KEYS.cart, state.cart);
    renderCartBadge();
    renderCartDrawer();
    showToast('Корзина очищена');
  }
});

function renderCartDrawer(animMeta = null) {
  const body = $('cart-items-body'), footer = $('cart-footer');
  const resolvedItems = state.cart
    .map((item, idx) => ({ item, idx, product: findProduct(item.productId) || item.customProduct || null }))
    .filter((entry) => entry.product);
  if (!resolvedItems.length) {
    const emptyMsg = state.cart.length && !catalogLoaded
      ? `<div class="flex h-full flex-col items-center justify-center text-center"><p class="text-sm font-semibold text-muted-foreground">Загрузка товаров корзины...</p></div>`
      : `<div class="flex h-full flex-col items-center justify-center text-center"><p class="text-base font-bold text-foreground">Корзина пуста</p><p class="mt-1 text-sm text-muted-foreground">Выберите понравившиеся товары в коллекции.</p><button id="cart-go-catalog" type="button" class="mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover">Перейти к коллекции</button></div>`;
    body.innerHTML = emptyMsg;
    footer.innerHTML = '';
    return;
  }

  let total = 0;
  body.innerHTML = `<div class="space-y-4">${resolvedItems.map(({ item, idx, product: p }) => {
    total += p.price * item.qty;
    const isUpdated = animMeta && animMeta.idx === idx;
    const qtyAnim = isUpdated ? (animMeta.delta > 0 ? ' qty-bump-up' : ' qty-bump-down') : '';
    const displayName = formatProductDisplayName(p);
    return `<div data-cart-row="${idx}" class="cart-row-item${isUpdated ? ' cart-row-flash' : ''} flex gap-3 rounded-xl bg-transparent py-1.5">
      ${p.image ? `<img src="${escapeHtml(p.image)}" data-sneaker-id="${escapeHtml(p.id)}" alt="${escapeHtml(displayName)}" decoding="async" class="h-16 w-16 shrink-0 rounded-xl bg-transparent object-cover sm:h-20 sm:w-20" />` : `<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-[10px] font-bold text-slate-400 sm:h-20 sm:w-20">DD</div>`}
      <div class="flex flex-1 flex-col justify-between min-w-0">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0"><p class="truncate text-sm font-bold text-primary">${escapeHtml(displayName)}</p><p class="text-xs text-muted-foreground">${item.color ? `Цвет: ${escapeHtml(item.color)} • ` : ''}Размер: ${escapeHtml(formatSizeLabel(item.size, p.category))}</p></div>
          <button type="button" data-remove-idx="${idx}" aria-label="Удалить" class="text-subtle hover:text-foreground">✕</button>
        </div>
        <div class="flex items-center justify-between pt-2">
          <div class="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-1.5 py-0.5 text-sm font-bold">
            <button type="button" data-qty-idx="${idx}" data-delta="-1" aria-label="Уменьшить количество" class="cart-qty-btn px-1.5 py-0.5 hover:text-primary">−</button><span class="cart-qty-val${qtyAnim}">${item.qty}</span><button type="button" data-qty-idx="${idx}" data-delta="1" aria-label="Увеличить количество" class="cart-qty-btn px-1.5 py-0.5 hover:text-primary">+</button>
          </div>
          <span class="text-sm font-black text-primary${isUpdated ? ' price-pulse' : ''}">${formatPrice(p.price * item.qty)}</span>
        </div>
      </div>
    </div>`;
  }).join('')}</div>`;

  footer.innerHTML = `<div class="flex items-center justify-between text-base font-black text-primary mb-3"><span>Итого</span><span class="${animMeta ? 'price-pulse' : ''}">${formatPrice(total)}</span></div><button id="checkout-btn" type="button" class="btn-dynamic btn-shine w-full rounded-xl bg-primary px-5 py-3.5 text-sm font-bold text-primary-foreground hover:bg-primary-hover">Перейти к оплате</button><button id="clear-cart-btn" type="button" class="btn-dynamic mt-2 w-full rounded-xl border border-slate-400/20 bg-white/[0.04] px-4 py-2.5 text-xs font-bold text-slate-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200">Очистить корзину</button><p class="mt-2.5 text-center text-[11px] text-muted-foreground">Карта (Uzcard / Humo / Visa / MC), Payme, Click или при получении</p>`;
}

// Подсчёт суммы заказа и управление окном оформления
const cartSubtotal = () => state.cart.reduce((sum, item) => { const p = findProduct(item.productId) || item.customProduct; return sum + (p ? p.price * item.qty : 0); }, 0);
function openCheckoutModal() {
  if (!state.cart.length) return showToast('Сначала добавьте товары в корзину');
  if (!state.user) {
    openCheckoutAfterAuth = true;
    openAuthModal(true);
    showToast('Зарегистрируйтесь или войдите, чтобы оформить заказ');
    return;
  }
  if (!state.checkoutForm.phone && state.user?.phone) state.checkoutForm.phone = state.user.phone;
  state.checkoutSuccess = null; renderCheckoutModal(); setModalOpen('checkout-modal', true);
}
const closeCheckoutModal = () => setModalOpen('checkout-modal', false);

// Поля оплаты в зависимости от выбранного способа (карта, Payme/Click, наличные)
function renderPaymentDetailsHtml() {
  if (state.paymentMethod === 'card') {
    return `<div class="mt-2.5 space-y-2 rounded-xl border border-border bg-background p-3">
      <input id="pay-card-number" name="cardNumber" type="text" inputmode="numeric" autocomplete="cc-number" maxlength="19" required aria-label="Номер карты" placeholder="Номер карты • 0000 0000 0000 0000" class="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium tracking-wider focus:border-primary focus:outline-none" />
      <div class="grid grid-cols-2 gap-2">
        <input id="pay-card-exp" name="cardExp" type="text" inputmode="numeric" autocomplete="cc-exp" maxlength="5" required aria-label="Срок действия" placeholder="MM/YY" class="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium focus:border-primary focus:outline-none" />
        <input id="pay-card-cvv" name="cardCvv" type="password" inputmode="numeric" autocomplete="cc-csc" maxlength="4" aria-label="CVV" placeholder="CVV (если есть)" class="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium focus:border-primary focus:outline-none" />
      </div>
    </div>`;
  }
  if (state.paymentMethod === 'payme' || state.paymentMethod === 'click') {
    const label = state.paymentMethod === 'payme' ? 'Payme' : 'Click';
    return `<div class="mt-2.5 rounded-xl border border-border bg-background p-3">
      <input id="pay-wallet-phone" name="walletPhone" type="tel" inputmode="tel" autocomplete="tel" required value="${escapeHtml(state.checkoutForm.phone)}" aria-label="Телефон для ${label}" placeholder="Телефон для счёта в ${label}" class="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm focus:border-primary focus:outline-none" />
    </div>`;
  }
  return `<p class="mt-2.5 rounded-xl border border-border bg-background px-3 py-2.5 text-xs text-secondary-foreground">Оплата курьеру после примерки — наличными или картой.</p>`;
}

// Доступные промокоды на скидку (10%)
const PROMO_DISCOUNTS = { DAYZ10: 0.1, OSKAR10: 0.1 };

// Отрисовка формы оформления заказа или экрана успешного заказа
function renderCheckoutModal() {
  const body = $('checkout-modal-body');
  if (state.checkoutSuccess) {
    const s = state.checkoutSuccess;
    body.innerHTML = `<div class="py-4 text-center sm:py-6">
      <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"><svg class="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" /></svg></div>
      <h3 class="mt-4 text-xl font-black text-primary sm:text-2xl">Заказ ${escapeHtml(s.orderId)} оформлен!</h3>
      <p class="mt-1.5 text-sm text-muted-foreground">Спасибо, ${escapeHtml(s.name)}. Подробности отправлены на номер ${escapeHtml(s.phone)}.</p>
      <div class="mx-auto mt-5 max-w-md space-y-2 rounded-2xl border border-border bg-background p-4 text-left text-xs sm:text-sm">
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Способ оплаты:</span><span class="font-bold text-foreground text-right">${escapeHtml(s.methodTitle)}</span></div>
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Статус оплаты:</span><span class="font-bold text-primary text-right">${escapeHtml(s.paymentStatus)}</span></div>
        ${s.walletPhone ? `<div class="flex justify-between gap-3"><span class="text-muted-foreground">Счёт на номер:</span><span class="font-semibold text-foreground text-right">${escapeHtml(s.walletPhone)}</span></div>` : ''}
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Адрес доставки:</span><span class="font-semibold text-foreground text-right">${escapeHtml(s.address)}</span></div>
        <div class="flex justify-between gap-3 border-t border-border pt-2"><span class="font-bold text-foreground">Сумма заказа:</span><span class="font-black text-primary">${formatPrice(s.total)}</span></div>
      </div>
      <button id="checkout-done-btn" type="button" class="mt-6 w-full rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary-hover sm:w-auto">Вернуться к коллекции</button>
    </div>`;
    $('checkout-done-btn').addEventListener('click', closeCheckoutModal);
    return;
  }

  const subtotal = cartSubtotal(), discount = Math.round(subtotal * state.promoDiscount), total = Math.max(0, subtotal - discount);
  const totalQty = state.cart.reduce((s, i) => s + i.qty, 0), isCash = state.paymentMethod === 'cash';

  body.innerHTML = `<form id="checkout-form" class="space-y-4">
    <div class="rounded-xl border border-border bg-background px-3.5 py-3">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-semibold text-muted-foreground">Заказ (${totalQty} шт.)</span>
        <div class="flex items-baseline gap-2">
          ${discount > 0 ? `<span class="text-xs text-muted-foreground line-through">${formatPrice(subtotal)}</span>` : ''}
          <span class="text-base font-black text-primary">${formatPrice(total)}</span>
        </div>
      </div>
      <details class="mt-2"${state.promoDiscount > 0 || state.promoCode ? ' open' : ''}>
        <summary class="cursor-pointer select-none text-xs font-medium text-slate-400 hover:text-slate-200">${discount > 0 ? `Промокод ${escapeHtml(state.promoCode)} (−${Math.round(state.promoDiscount * 100)}%)` : 'Есть промокод?'}</summary>
        <div class="mt-2 flex gap-2">
          <input id="promo-input" name="promo" type="text" value="${escapeHtml(state.promoCode)}" placeholder="Промокод" class="min-w-0 flex-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs uppercase focus:border-primary focus:outline-none" />
          <button id="apply-promo-btn" type="button" class="btn-dynamic shrink-0 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-primary">ОК</button>
          ${state.promoDiscount > 0 ? `<button id="clear-promo-btn" type="button" aria-label="Убрать промокод" class="btn-dynamic shrink-0 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-muted-foreground hover:border-primary hover:text-foreground">✕</button>` : ''}
        </div>
      </details>
    </div>

    <div class="space-y-2.5">
      <div class="grid grid-cols-2 gap-2.5">
        <input id="co-name" name="name" type="text" required maxlength="60" autocomplete="name" aria-label="Имя" value="${escapeHtml(state.checkoutForm.name)}" placeholder="Имя" class="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-primary focus:bg-card focus:outline-none" />
        <input id="co-phone" name="phone" type="tel" inputmode="tel" required maxlength="25" autocomplete="tel" aria-label="Телефон" value="${escapeHtml(state.checkoutForm.phone)}" placeholder="+998 90 123 45 67" class="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-primary focus:bg-card focus:outline-none" />
      </div>
      <input id="co-address" name="address" type="text" required maxlength="140" autocomplete="street-address" aria-label="Город и адрес доставки" value="${escapeHtml(state.checkoutForm.address)}" placeholder="Город и адрес доставки" class="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-primary focus:bg-card focus:outline-none" />
    </div>

    <div>
      <div class="grid grid-cols-2 gap-2">${PAYMENT_METHODS.map((m) => {
        const active = m.id === state.paymentMethod;
        return `<button type="button" data-pay-method="${m.id}" aria-pressed="${active}" class="btn-dynamic ${active ? 'border-primary bg-muted/70 text-primary ring-1 ring-primary' : 'border-border bg-card text-secondary-foreground hover:border-border-strong'} rounded-xl border px-3 py-2.5 text-center text-xs font-bold">${m.short || m.title}</button>`;
      }).join('')}</div>
      ${renderPaymentDetailsHtml()}
    </div>

    <button type="submit" class="btn-dynamic btn-shine w-full rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground hover:bg-primary-hover">${isCash ? `Подтвердить • ${formatPrice(total)}` : `Оплатить ${formatPrice(total)}`}</button>
  </form>`;

  ['name', 'phone', 'address'].forEach((f) => $('co-' + f)?.addEventListener('input', (e) => { state.checkoutForm[f] = e.target.value; }));
  body.querySelectorAll('[data-pay-method]').forEach((btn) => btn.addEventListener('click', () => { state.paymentMethod = btn.dataset.payMethod; renderCheckoutModal(); }));
  $('promo-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('apply-promo-btn')?.click();
    }
  });
  $('apply-promo-btn').addEventListener('click', () => {
    const code = $('promo-input').value.trim().toUpperCase();
    if (!code) { state.promoCode = ''; state.promoDiscount = 0; }
    else if (Object.prototype.hasOwnProperty.call(PROMO_DISCOUNTS, code)) {
      state.promoCode = code; state.promoDiscount = PROMO_DISCOUNTS[code];
      showToast(`Промокод применён: скидка ${Math.round(state.promoDiscount * 100)}%`);
    } else { state.promoCode = code; state.promoDiscount = 0; showToast('Промокод не найден'); }
    renderCheckoutModal();
  });
  $('clear-promo-btn')?.addEventListener('click', () => {
    state.promoCode = ''; state.promoDiscount = 0;
    renderCheckoutModal();
    showToast('Промокод удалён');
  });
  $('pay-card-number')?.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 '); });
  $('pay-card-exp')?.addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; });
  $('checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const customerName = $('co-name').value.trim();
    const customerPhone = $('co-phone').value.trim();
    const customerAddress = $('co-address').value.trim();
    if (!customerName || !customerAddress) return showToast('Заполните имя и адрес доставки');
    if (customerPhone.replace(/\D/g, '').length < 7) return showToast('Введите корректный номер телефона');
    if (state.paymentMethod === 'card') {
      if ($('pay-card-number').value.replace(/\D/g, '').length < 16) return showToast('Введите 16 цифр номера карты');
      const exp = $('pay-card-exp').value.trim();
      const expMatch = /^(\d{2})\/(\d{2})$/.exec(exp);
      if (!expMatch) return showToast('Укажите срок действия карты в формате MM/YY');
      const expMonth = Number(expMatch[1]), expYear = 2000 + Number(expMatch[2]);
      const now = new Date();
      if (expMonth < 1 || expMonth > 12 || expYear < now.getFullYear() || (expYear === now.getFullYear() && expMonth < now.getMonth() + 1)) {
        return showToast('Срок действия карты некорректен или истёк');
      }
    }
    const walletPhone = (state.paymentMethod === 'payme' || state.paymentMethod === 'click') ? ($('pay-wallet-phone')?.value.trim() || '') : '';
    if ((state.paymentMethod === 'payme' || state.paymentMethod === 'click') && walletPhone.replace(/\D/g, '').length < 7) {
      return showToast('Введите корректный номер телефона для оплаты');
    }
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const origText = submitBtn ? submitBtn.textContent : '';
    const cardLast4 = state.paymentMethod === 'card' ? $('pay-card-number').value.replace(/\D/g, '').slice(-4) : '';
    const orderItems = state.cart.map((c) => {
      const p = findProduct(c.productId) || c.customProduct;
      return { productId: c.productId, title: p ? formatProductDisplayName(p) : c.productId, brand: p ? p.brand : '', size: c.size, color: c.color || '', qty: c.qty, price: p ? p.price : 0 };
    });
    const method = PAYMENT_METHODS.find((m) => m.id === state.paymentMethod);
    let orderId = '#DD-' + Math.floor(10000 + Math.random() * 90000);
    let paymentStatus = state.paymentMethod === 'cash' ? 'Оплата при получении' : 'Оплачено успешно';
    let finalTotal = total;
    try {
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Оформление...'; }
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customerName,
          phone: customerPhone,
          address: customerAddress,
          items: orderItems,
          subtotal,
          discount,
          total,
          promoCode: state.promoCode || '',
          paymentMethod: state.paymentMethod,
          cardLast4,
          walletPhone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Не удалось оформить заказ');
      orderId = data.orderId || orderId;
      paymentStatus = data.paymentStatus || paymentStatus;
      if (typeof data.total === 'number' && Number.isFinite(data.total)) finalTotal = data.total;
    } catch (err) {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origText; }
      return showToast(err.message || 'Ошибка при сохранении заказа');
    }
    state.checkoutSuccess = {
      orderId, name: customerName, phone: customerPhone, address: customerAddress,
      walletPhone, methodTitle: method ? method.title : 'Оплата', paymentStatus, total: finalTotal,
    };
    state.cart = []; state.promoCode = ''; state.promoDiscount = 0; state.checkoutForm = { name: '', phone: '', address: '' };
    saveStored(STORAGE_KEYS.cart, state.cart);
    renderCartBadge(); renderCheckoutModal(); showToast(`Заказ ${orderId} успешно оформлен!`);
  });
}

// Вертикальная бегущая лента отзывов о магазине и живая Bento-сводка оценок
const REVIEWS_MQ_SM = window.matchMedia('(min-width: 640px)');
const REVIEWS_MQ_LG = window.matchMedia('(min-width: 1024px)');
let reviewsMqBound = false;

const STAR_SVG_PATH = 'M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.17 3.603a1 1 0 00.95.69h3.788c.969 0 1.371 1.24.588 1.81l-3.064 2.227a1 1 0 00-.364 1.118l1.17 3.603c.3.921-.755 1.688-1.54 1.118l-3.064-2.227a1 1 0 00-1.176 0l-3.064 2.227c-.784.57-1.838-.197-1.539-1.118l1.17-3.603a1 1 0 00-.364-1.118L2.553 9.03c-.783-.57-.38-1.81.588-1.81h3.788a1 1 0 00.95-.69l1.17-3.603z';

function renderReviewStarsSvg(rating, sizeCls = 'h-3.5 w-3.5') {
  const r = Math.max(1, Math.min(5, Math.round(Number(rating) || 5)));
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += `<svg class="${sizeCls} ${i <= r ? 'text-slate-100' : 'text-slate-700'}" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="${STAR_SVG_PATH}"/></svg>`;
  }
  return html;
}

function reviewWord(n) {
  const mod100 = n % 100, mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 19) return 'отзывов';
  if (mod10 === 1) return 'отзыва';
  return 'отзывов';
}

function getAuthorInitials(name) {
  const parts = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'DD';
  return parts.slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('');
}

function updateReviewsSummary(reviews) {
  const total = reviews.length;
  const avg = total ? (reviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / total) : 5;
  const avgEl = $('reviews-avg-score'), starsEl = $('reviews-avg-stars'), countEl = $('reviews-total-count'), barsEl = $('reviews-breakdown-bars');
  if (avgEl) avgEl.textContent = avg.toFixed(1);
  if (starsEl) starsEl.innerHTML = renderReviewStarsSvg(Math.round(avg), 'h-4 w-4');
  if (countEl) countEl.textContent = `На основе ${total} ${reviewWord(total)}`;
  if (barsEl) {
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    reviews.forEach((r) => {
      const k = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5)));
      counts[k]++;
    });
    barsEl.innerHTML = [5, 4, 3, 2, 1].map((star) => {
      const pct = total ? Math.round((counts[star] / total) * 100) : 0;
      return `<div class="flex items-center gap-2.5 text-[11px]">
        <span class="w-7 shrink-0 font-bold text-slate-300">${star} ★</span>
        <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
          <div class="h-full rounded-full bg-gradient-to-r from-slate-400 to-slate-100 transition-all duration-500" style="width:${pct}%"></div>
        </div>
        <span class="w-8 shrink-0 text-right font-semibold tabular-nums text-slate-400">${pct}%</span>
      </div>`;
    }).join('');
  }
}

function renderStoreReviews() {
  const grid = $('store-reviews-grid'), reviews = state.storeReviews;
  updateReviewsSummary(reviews);
  if (!grid) return;
  if (!reviewsMqBound) {
    reviewsMqBound = true;
    REVIEWS_MQ_SM.addEventListener('change', renderStoreReviews);
    REVIEWS_MQ_LG.addEventListener('change', renderStoreReviews);
  }
  if (!reviews.length) { grid.innerHTML = ''; return; }
  const card = (r) => `<article class="review-glass-card relative mx-auto w-full max-w-sm overflow-hidden rounded-2xl p-5">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-0.5">${renderReviewStarsSvg(r.rating)}</div>
      <span class="inline-flex items-center gap-1 rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
        <svg class="h-3 w-3 text-slate-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
        Проверен
      </span>
    </div>
    ${r.photoUrl ? `<button type="button" data-lightbox-src="${escapeHtml(r.photoUrl)}" class="mt-3 block w-full overflow-hidden rounded-xl border border-white/10 bg-black/30"><img src="${escapeHtml(r.photoUrl)}" alt="Фото отзыва" loading="lazy" decoding="async" class="h-44 w-full object-cover transition-transform duration-300 hover:scale-[1.03]" /></button>` : ''}
    <p class="mt-3.5 text-[13.5px] leading-relaxed text-slate-200/95">${escapeHtml(r.text)}</p>
    <div class="mt-4 flex items-center gap-3 border-t border-white/[0.06] pt-3.5">
      <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-200/15 to-slate-500/10 text-xs font-extrabold tracking-tight text-slate-100 ring-1 ring-white/10">${escapeHtml(getAuthorInitials(r.author))}</div>
      <div class="min-w-0 flex-1">
        <p class="truncate text-xs font-bold text-slate-100">${escapeHtml(r.author)}</p>
        <p class="truncate text-[11px] font-medium text-slate-400">${escapeHtml(r.city ? `${r.city} • ${r.date}` : r.date)}</p>
      </div>
    </div>
  </article>`;
  const column = (items, reverse) => {
    if (!items.length) return '';
    const repeated = [];
    while (repeated.length < Math.max(4, items.length)) repeated.push(...items);
    const html = repeated.map(card).join('');
    return `<div class="marquee-v ${reverse ? 'reverse ' : ''}flex flex-1" style="--duration:${Math.max(26, repeated.length * 7)}s"><div class="marquee-v-track">${html}</div><div class="marquee-v-track" aria-hidden="true">${html}</div></div>`;
  };
  const part = (n, i) => reviews.filter((_, k) => k % n === i);
  if (REVIEWS_MQ_LG.matches) {
    grid.innerHTML = column(part(3, 0), false) + column(part(3, 1), true) + column(part(3, 2), false);
  } else if (REVIEWS_MQ_SM.matches) {
    grid.innerHTML = column(part(2, 0), false) + column(part(2, 1), true);
  } else {
    grid.innerHTML = column(reviews, false);
  }
}

// Отрисовка каталога в режиме сетки (карточки с ценой, скидкой и кнопками)
$('catalog-grid')?.addEventListener('click', (e) => {
  if (e.target.closest('#grid-reset-btn')) { resetAllFilters(); return; }
  const openBtn = e.target.closest('[data-grid-open]');
  if (openBtn) { openProductModal(openBtn.dataset.gridOpen, openBtn.closest('article')?.querySelector('img')); return; }
  const addBtn = e.target.closest('[data-grid-add]');
  if (addBtn) {
    const p = findProduct(addBtn.dataset.gridAdd);
    if (p && p.inStock) addToCart(p.id, state.sizeFilter && p.sizes.includes(state.sizeFilter) ? state.sizeFilter : defaultSize(p.sizes));
  }
});

function renderCatalogGrid() {
  const grid = $('catalog-grid'), countEl = $('catalog-grid-count');
  if (!grid) return;
  const items = getFilteredProducts(true);
  if (countEl) countEl.textContent = !catalogLoaded ? 'Загрузка коллекции...' : `Найдено: ${items.length} ${itemWord(items.length)}`;
  if (!items.length) {
    grid.innerHTML = !catalogLoaded
      ? ''
      : `<div class="col-span-full flex flex-col items-center justify-center rounded-2xl border border-slate-400/15 bg-[#161a22]/60 px-6 py-14 text-center">
      <p class="font-display text-base font-extrabold uppercase text-slate-100">По вашему запросу ничего не найдено</p>
      <p class="mt-1 text-xs text-slate-400 sm:text-sm">Попробуйте изменить категорию, бренд, размер или сбросить поиск.</p>
      <button id="grid-reset-btn" type="button" class="btn-dynamic mt-4 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover">Показать все товары</button>
    </div>`;
    return;
  }
  grid.innerHTML = items.map((p, idx) => {
    const pct = discountPct(p), rating = productRating(p.id);
    const { top, main } = getProductCardHeadings(p);
    const eager = idx < 4;
    const safeId = escapeHtml(p.id);
    const outColors = getOutOfStockColors(p);
    return `<article class="flex flex-col justify-between bg-transparent">
      <button type="button" data-grid-open="${safeId}" class="relative aspect-square w-full overflow-hidden rounded-2xl bg-white/[0.03] text-left">
        <div class="absolute left-2 top-2 z-10 flex flex-col items-start gap-1">
          ${renderStatusBadgeHtml(p.availabilityStatus, true)}
          ${outColors.length ? `<span class="inline-flex items-center rounded-full border border-rose-400/35 bg-rose-950/85 px-2 py-0.5 text-[9px] font-bold text-rose-200 backdrop-blur-sm">Нет: ${escapeHtml(outColors.join(', '))}</span>` : ''}
          ${p.inStock && pct > 0 ? `<span class="rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span>` : ''}
        </div>
        <span class="absolute right-2.5 top-2.5 z-10 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold text-slate-200 backdrop-blur-sm">★ ${rating.avg}</span>
        ${p.images.length > 1 ? `<span aria-label="${p.images.length} фото" class="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold text-slate-100 backdrop-blur-sm"><svg class="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>${p.images.length}</span>` : ''}
        <img src="${escapeHtml(p.image)}" data-sneaker-id="${safeId}" alt="${escapeHtml(p.title)}" loading="${eager ? 'eager' : 'lazy'}" fetchpriority="${eager ? 'high' : 'low'}" decoding="async" class="sneaker-cutout-img h-full w-full rounded-2xl object-cover" />
      </button>
      <div class="flex flex-1 flex-col justify-between gap-2 pt-2.5 sm:gap-3 sm:pt-3">
        <div class="min-w-0">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">${escapeHtml(top)}</p>
          <h3 class="mt-0.5 break-words font-display text-xs font-extrabold uppercase leading-snug tracking-tight text-slate-50 sm:text-sm">${escapeHtml(main)}</h3>
          <div class="mt-1.5 flex items-end justify-between gap-1.5 sm:mt-2 sm:gap-2">
            <div class="flex min-w-0 flex-col gap-0.5 text-[10px] text-slate-400 sm:text-[11px]">
              ${p.colorway ? `<span class="truncate"><span class="font-semibold text-slate-300">Цвет:</span> ${escapeHtml(p.colorway)}</span>` : ''}
              ${p.material ? `<span class="truncate"><span class="font-semibold text-slate-300">Материал:</span> ${escapeHtml(p.material)}</span>` : ''}
            </div>
            <div class="flex shrink-0 flex-col items-end text-right">
              ${pct > 0 && p.oldPrice ? `<span class="text-[10px] font-medium leading-tight text-slate-400 line-through sm:text-[11px]">${formatPrice(p.oldPrice)}</span>` : ''}
              <span class="whitespace-nowrap font-display text-xs font-black leading-tight text-slate-50 sm:text-base">${formatPrice(p.price)}</span>
            </div>
          </div>
        </div>
        <div class="flex items-center gap-1 sm:gap-2">
          <button type="button" data-grid-open="${safeId}" class="btn-dynamic flex-1 whitespace-nowrap rounded-lg border border-slate-400/25 bg-white/[0.04] px-1.5 py-1 text-[10px] font-bold text-slate-100 hover:border-slate-200/50 hover:bg-white/[0.1] sm:rounded-xl sm:px-2.5 sm:py-1.5 sm:text-xs">Подробнее</button>
          <button type="button" data-grid-add="${safeId}" ${p.inStock ? '' : 'disabled'} class="btn-dynamic btn-shine flex-1 whitespace-nowrap rounded-lg ${p.inStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-60'} px-1.5 py-1 text-[10px] font-bold sm:rounded-xl sm:px-2.5 sm:py-1.5 sm:text-xs">${p.inStock ? 'В корзину' : 'Нет'}</button>
        </div>
      </div>
    </article>`;
  }).join('');
}

// Переключение между режимами витрины «Орбита» и «Сетка»
function setViewMode(mode) {
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  const isGrid = mode === 'grid';
  const gridWrap = $('catalog-grid-wrap'), stageEl = $('spin-shutter-stage'), readoutEl = $('shutter-readout');
  gridWrap?.classList.toggle('hidden', !isGrid);
  stageEl?.classList.toggle('hidden', isGrid);
  readoutEl?.classList.toggle('hidden', isGrid || !getFilteredProducts(true).length);
  const entered = isGrid ? [gridWrap] : [stageEl, readoutEl];
  entered.forEach((el) => {
    if (!el || el.classList.contains('hidden')) return;
    el.classList.remove('view-panel-enter');
  });
  requestAnimationFrame(() => {
    entered.forEach((el) => {
      if (el && !el.classList.contains('hidden')) el.classList.add('view-panel-enter');
    });
  });
  const switcher = $('view-mode-switch'), orbitBtn = $('view-orbit-btn'), gridBtn = $('view-grid-btn');
  if (switcher) switcher.dataset.mode = mode;
  if (orbitBtn && gridBtn) {
    orbitBtn.setAttribute('aria-pressed', String(!isGrid));
    gridBtn.setAttribute('aria-pressed', String(isGrid));
    orbitBtn.className = `relative z-10 h-7 rounded-full px-3 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 sm:h-8 sm:px-3.5 ${!isGrid ? 'text-primary-foreground' : 'text-slate-300 hover:text-white'}`;
    gridBtn.className = `relative z-10 h-7 rounded-full px-3 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 sm:h-8 sm:px-3.5 ${isGrid ? 'text-primary-foreground' : 'text-slate-300 hover:text-white'}`;
  }
  if (isGrid) renderCatalogGrid();
  else spinShutterApi?.wake();
}

// Поиск по каталогу, сброс фильтров и привязка событий шапки, меню и модальных окон
function syncSearchClearButtons() {
  const hasQuery = Boolean(state.query.length);
  $('desktop-search-clear')?.classList.toggle('hidden', !hasQuery);
  $('catalog-search-clear')?.classList.toggle('hidden', !hasQuery);
}

// Динамическое обновление доступных брендов и размеров под выбранную категорию
function syncCategoryTabs() {
  document.querySelectorAll('[data-category-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.categoryTab === state.categoryTab));
  });
}

const CLOTHES_FILTER_TYPES = [
  { id: 'all', label: 'Все типы' },
  { id: 'hoodies', label: 'Худи' },
  { id: 'tshirts', label: 'Футболки' },
  { id: 'pants', label: 'Штаны' },
  { id: 'jackets', label: 'Куртки' },
];

const ACCESSORY_FILTER_TYPES = [
  { id: 'all', label: 'Все типы' },
  { id: 'belts', label: 'Ремни' },
  { id: 'glasses', label: 'Очки' },
  { id: 'bags', label: 'Сумки' },
  { id: 'caps', label: 'Кепки' },
  { id: 'jewelry', label: 'Украшения' },
  { id: 'wallets', label: 'Кошельки' },
];

const customSelectSyncers = new Map();
function syncCustomSelect(sel) {
  if (sel) customSelectSyncers.get(sel)?.();
}

function initCustomSelects() {
  const specs = [
    { id: 'catalog-sub-filter', align: 'left-0' },
    { id: 'catalog-size-filter', align: 'left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0' },
    { id: 'catalog-sort', align: 'right-0' },
  ];
  const allMenus = [];
  const closeAll = (except = null) => {
    allMenus.forEach(({ menu, btn, arrow }) => {
      if (menu === except) return;
      menu.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
      arrow.classList.remove('rotate-180');
    });
  };

  specs.forEach(({ id, align }) => {
    const sel = $(id);
    if (!sel || !sel.parentElement || customSelectSyncers.has(sel)) return;
    const wrap = sel.parentElement;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.className = 'flex w-full items-center justify-between gap-1.5 rounded-xl border border-white/10 bg-[#171411] py-2 pl-2.5 pr-2 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-[#1f1c18] hover:text-white focus:border-white/25 focus:outline-none sm:w-auto sm:gap-2 sm:pl-3 sm:pr-2.5 sm:text-xs';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'truncate';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const arrow = document.createElementNS(SVG_NS, 'svg');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.setAttribute('fill', 'none');
    arrow.setAttribute('viewBox', '0 0 24 24');
    arrow.setAttribute('stroke', 'currentColor');
    arrow.setAttribute('stroke-width', '2.2');
    arrow.setAttribute('class', 'h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200');
    const arrowPath = document.createElementNS(SVG_NS, 'path');
    arrowPath.setAttribute('stroke-linecap', 'round');
    arrowPath.setAttribute('stroke-linejoin', 'round');
    arrowPath.setAttribute('d', 'M19 9l-7 7-7-7');
    arrow.appendChild(arrowPath);

    btn.append(labelSpan, arrow);

    const menu = document.createElement('div');
    menu.setAttribute('role', 'listbox');
    menu.className = `hidden absolute ${align} top-full z-30 mt-1.5 max-h-60 min-w-[160px] w-max max-w-[72vw] overflow-y-auto rounded-2xl border border-white/10 bg-[#171411]/95 p-1.5 shadow-2xl backdrop-blur-xl`;

    wrap.append(btn, menu);
    allMenus.push({ menu, btn, arrow });

    const sync = () => {
      const opts = Array.from(sel.options);
      const selectedOpt = opts.find((o) => o.value === sel.value) || opts[0];
      labelSpan.textContent = selectedOpt ? selectedOpt.textContent : '';
      menu.innerHTML = opts.map((o) => {
        const active = o.value === sel.value;
        return `<button type="button" role="option" aria-selected="${active}" data-opt-val="${escapeHtml(o.value)}" class="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors ${active ? 'bg-white/[0.14] text-white' : 'text-slate-300 hover:bg-white/[0.07] hover:text-white'}"><span class="truncate">${escapeHtml(o.textContent)}</span>${active ? '<span class="h-1.5 w-1.5 shrink-0 rounded-full bg-white"></span>' : ''}</button>`;
      }).join('');
    };

    customSelectSyncers.set(sel, sync);
    sync();

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = menu.classList.contains('hidden');
      closeAll(willOpen ? menu : null);
      menu.classList.toggle('hidden', !willOpen);
      btn.setAttribute('aria-expanded', String(willOpen));
      arrow.classList.toggle('rotate-180', willOpen);
    });

    menu.addEventListener('click', (e) => {
      const optBtn = e.target.closest('[data-opt-val]');
      if (!optBtn) return;
      sel.value = optBtn.dataset.optVal;
      sync();
      closeAll();
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });

  document.addEventListener('click', (e) => {
    if (!allMenus.some(({ menu, btn }) => menu.contains(e.target) || btn.contains(e.target))) {
      closeAll();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
  });
}

$('catalog-sub-filter')?.addEventListener('change', (e) => {
  const val = e.target.value;
  if (state.categoryTab === 'clothes') state.clothesType = val;
  else if (state.categoryTab === 'accessories') state.accessoryType = val;
  else state.brand = val;
  syncSizeFilterOptions();
  spinShutterApi?.refresh();
  if (state.viewMode === 'grid') renderCatalogGrid();
});

function renderBrandFilters() {
  const sel = $('catalog-sub-filter');
  if (!sel) return;
  if (state.categoryTab === 'clothes') {
    sel.innerHTML = CLOTHES_FILTER_TYPES.map((t) => `<option value="${t.id}">${t.label}</option>`).join('');
    sel.value = state.clothesType;
    syncCustomSelect(sel);
    return;
  }
  if (state.categoryTab === 'accessories') {
    sel.innerHTML = ACCESSORY_FILTER_TYPES.map((t) => `<option value="${t.id}">${t.label}</option>`).join('');
    sel.value = state.accessoryType;
    syncCustomSelect(sel);
    return;
  }
  const inCategory = PRODUCTS.filter((p) => matchesCategoryTab(p, state.categoryTab));
  const brands = Array.from(new Set(inCategory.map((p) => p.brand).filter(Boolean)));
  if (state.brand !== 'Все' && !brands.includes(state.brand)) state.brand = 'Все';
  sel.innerHTML = ['Все', ...brands].map((b) => `<option value="${escapeHtml(b)}">${b === 'Все' ? 'Все бренды' : escapeHtml(b)}</option>`).join('');
  sel.value = state.brand;
  syncCustomSelect(sel);
}

function syncSizeFilterOptions() {
  const sel = $('catalog-size-filter');
  if (!sel) return;
  const inScope = PRODUCTS.filter((p) => matchesCategoryTab(p, state.categoryTab) && matchesSubFilter(p));
  const sizes = Array.from(new Set(inScope.flatMap((p) => p.sizes))).sort((a, b) => {
    const na = /^\d+$/.test(a), nb = /^\d+$/.test(b);
    if (na && nb) return Number(a) - Number(b);
    if (na !== nb) return na ? -1 : 1;
    const ia = CLOTHES_SIZE_ORDER.indexOf(a), ib = CLOTHES_SIZE_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1 || ib !== -1) return ia !== -1 ? -1 : 1;
    return a.localeCompare(b);
  });
  if (state.sizeFilter && !sizes.includes(state.sizeFilter)) state.sizeFilter = '';
  sel.innerHTML = '<option value="">Все размеры</option>' + sizes.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(/^\d+$/.test(s) ? `${s} EU` : s)}</option>`).join('');
  sel.value = state.sizeFilter;
  syncCustomSelect(sel);
}

function resetAllFilters() {
  state.categoryTab = 'all'; state.brand = 'Все'; state.clothesType = 'all'; state.accessoryType = 'all'; state.query = ''; state.sizeFilter = ''; state.sortBy = 'default';
  if ($('desktop-search')) $('desktop-search').value = '';
  if ($('catalog-search-input')) $('catalog-search-input').value = '';
  if ($('catalog-sort')) { $('catalog-sort').value = 'default'; syncCustomSelect($('catalog-sort')); }
  syncCategoryTabs();
  renderBrandFilters();
  syncSizeFilterOptions();
  syncSearchClearButtons();
  spinShutterApi?.refresh();
  renderCatalogGrid();
}

let searchDebounce = null;
function handleSearchInput(val) {
  state.query = val;
  if ($('desktop-search') && $('desktop-search').value !== val) $('desktop-search').value = val;
  if ($('catalog-search-input') && $('catalog-search-input').value !== val) $('catalog-search-input').value = val;
  syncSearchClearButtons();
  clearTimeout(searchDebounce);
  const apply = () => {
    spinShutterApi?.refresh();
    if (state.viewMode === 'grid') renderCatalogGrid();
  };
  if (!val) apply();
  else searchDebounce = setTimeout(apply, 90);
}
const desktopSearchInput = $('desktop-search');
desktopSearchInput?.addEventListener('input', (e) => {
  if (activePageTab !== 'catalog') switchPageTab('catalog', null, false);
  handleSearchInput(e.target.value);
});
desktopSearchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') switchPageTab('catalog', 'spin-shutter'); });
$('desktop-search-clear')?.addEventListener('click', () => { handleSearchInput(''); desktopSearchInput?.focus(); });
$('catalog-search-input')?.addEventListener('input', (e) => handleSearchInput(e.target.value));
$('catalog-search-clear')?.addEventListener('click', () => { handleSearchInput(''); $('catalog-search-input')?.focus(); });
const focusCatalogSearch = () => {
  switchPageTab('catalog', 'spin-shutter');
  setTimeout(() => $('catalog-search-input')?.focus(), 200);
};
$('open-search-btn')?.addEventListener('click', focusCatalogSearch);
$('view-orbit-btn')?.addEventListener('click', () => setViewMode('orbit'));
$('view-grid-btn')?.addEventListener('click', () => setViewMode('grid'));
$('catalog-size-filter')?.addEventListener('change', (e) => { state.sizeFilter = e.target.value; spinShutterApi?.refresh(); if (state.viewMode === 'grid') renderCatalogGrid(); });
$('catalog-sort')?.addEventListener('change', (e) => { state.sortBy = e.target.value; spinShutterApi?.refresh(); if (state.viewMode === 'grid') renderCatalogGrid(); });
const closeMobileMenu = () => {
  const menu = $('mobile-menu');
  if (menu && !menu.classList.contains('hidden')) {
    menu.classList.add('hidden');
    $('menu-toggle-btn')?.setAttribute('aria-expanded', 'false');
  }
};
$('menu-toggle-btn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('mobile-menu');
  if (!menu) return;
  const open = !menu.classList.toggle('hidden');
  $('menu-toggle-btn')?.setAttribute('aria-expanded', String(open));
});
$('close-settings-btn')?.addEventListener('click', closeMobileMenu);
document.querySelectorAll('.mobile-nav-link').forEach((a) => a.addEventListener('click', closeMobileMenu));
document.addEventListener('click', (e) => {
  const menu = $('mobile-menu');
  const toggleBtn = $('menu-toggle-btn');
  if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target) && !toggleBtn?.contains(e.target)) {
    closeMobileMenu();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMobileMenu();
});

$('open-cart-btn').addEventListener('click', openCartDrawer);
[['close-cart-btn', 'cart-drawer', closeCartDrawer], ['close-modal-btn', 'product-modal', closeProductModal], ['close-checkout-btn', 'checkout-modal', closeCheckoutModal]].forEach(([btnId, boxId, fn]) => {
  $(btnId).addEventListener('click', fn);
  $(boxId).addEventListener('click', (e) => { if (e.target === e.currentTarget) fn(); });
});
let openAuthModal = () => setModalOpen('auth-modal', true);
let closeAuthModal = () => setModalOpen('auth-modal', false);
let openCheckoutAfterAuth = false;
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const lb = $('photo-lightbox');
  if (lb && !lb.classList.contains('hidden')) { closePhotoLightbox(); return; }
  closeMobileMenu(); closeProductModal(); closeCartDrawer(); closeCheckoutModal(); closeAuthModal(); closeFindModal(); closeChatModal();
});
window.addEventListener('resize', () => {
  const track = $('modal-gallery-track');
  if (track && state.selectedId) track.scrollTo({ left: state.selectedImageIdx * track.clientWidth, behavior: 'auto' });
}, { passive: true });

// Интерактивный выбор оценки звёздами, быстрые теги, счётчик символов и публикация отзыва
(() => {
  const RATING_WORDS = {
    1: '1.0 • Плохо',
    2: '2.0 • Слабо',
    3: '3.0 • Нормально',
    4: '4.0 • Хорошо',
    5: '5.0 • Безупречно',
  };
  const starGroup = $('str-star-group'), ratingInput = $('str-rating'), ratingLabel = $('str-rating-label');
  const textInput = $('str-text'), charCount = $('str-char-count'), quickTags = $('str-quick-tags');
  const stars = starGroup ? Array.from(starGroup.querySelectorAll('[data-star-val]')) : [];
  const tagBtns = quickTags ? Array.from(quickTags.querySelectorAll('[data-review-tag]')) : [];

  const paintStars = (val) => {
    stars.forEach((btn) => btn.classList.toggle('is-active', Number(btn.dataset.starVal) <= val));
    if (ratingLabel) ratingLabel.textContent = RATING_WORDS[val] || RATING_WORDS[5];
  };

  if (starGroup && ratingInput) {
    starGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-star-val]');
      if (!btn) return;
      ratingInput.value = btn.dataset.starVal;
      paintStars(Number(ratingInput.value));
    });
    starGroup.addEventListener('mouseover', (e) => {
      const btn = e.target.closest('[data-star-val]');
      if (btn) paintStars(Number(btn.dataset.starVal));
    });
    starGroup.addEventListener('mouseleave', () => paintStars(Number(ratingInput.value) || 5));
  }

  const syncTagsState = () => {
    const val = (textInput?.value || '').toLowerCase();
    tagBtns.forEach((btn) => btn.classList.toggle('is-picked', val.includes(btn.dataset.reviewTag.toLowerCase())));
  };

  const syncCounter = () => {
    if (charCount && textInput) charCount.textContent = `${textInput.value.length} / 200 символов`;
    syncTagsState();
  };
  textInput?.addEventListener('input', syncCounter);

  quickTags?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-review-tag]');
    if (!btn || !textInput) return;
    const phrase = btn.dataset.reviewTag;
    const cur = textInput.value.trim();
    if (cur.toLowerCase().includes(phrase.toLowerCase())) {
      textInput.focus();
      return;
    }
    const sep = cur ? (/[.!?…]$/.test(cur) ? ' ' : ', ') : '';
    const next = `${cur}${sep}${cur ? phrase.charAt(0).toLowerCase() + phrase.slice(1) : phrase}`;
    if (next.length <= 200) {
      textInput.value = next;
      syncCounter();
    }
    textInput.focus();
  });

  $('store-review-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const authorVal = $('str-author').value.trim();
    const textVal = textInput.value.trim();
    if (!authorVal || !textVal) return showToast('Заполните имя и текст отзыва');
    const cityVal = $('str-city')?.value.trim();
    state.storeReviews.unshift({
      id: 'local-' + Date.now(),
      isLocal: true,
      author: authorVal,
      city: cityVal || 'Проверенный покупатель',
      rating: Number(ratingInput?.value) || 5,
      date: 'Сегодня',
      text: textVal,
    });
    saveStored(STORAGE_KEYS.storeReviews, state.storeReviews);
    e.target.reset();
    if (ratingInput) ratingInput.value = '5';
    paintStars(5);
    syncCounter();
    renderStoreReviews();
    showToast('Отзыв о магазине Dayz Drop добавлен!');
  });
})();

// 3D-орбитальная витрина товаров: свайп мышью/пальцем, колесо, стрелки клавиатуры и плавная инерция
function initSpinShutter() {
  const stage = $('spin-shutter-stage'), ring = $('spin-shutter-ring'), readout = $('shutter-readout');
  if (!stage || !ring) return;

  let items = [], n = 0, step = 0, cards = [], stageW = 900, stageH = 400;
  let angle = 0, targetAngle = 0, dragging = false, dragStartX = 0, dragStartAngle = 0, dragMoved = false, focusedIdx = -1, needsLayout = true;
  let rafId = 0, lastTime = 0;
  const scheduleTick = () => {
    if (!rafId && n > 0 && state.viewMode === 'orbit') {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  function updateReadout(idx) {
    if (!n) return;
    const prevIdx = focusedIdx;
    focusedIdx = ((idx % n) + n) % n;
    const p = items[focusedIdx], pct = discountPct(p);
    const { top, main } = getProductCardHeadings(p);
    const outColors = getOutOfStockColors(p);
    $('shutter-meta').innerHTML = `<span class="inline-flex flex-wrap items-center gap-2">${escapeHtml(top)} ${renderStatusBadgeHtml(p.availabilityStatus, true)}${outColors.length ? `<span class="inline-flex items-center rounded-full border border-rose-400/35 bg-rose-950/85 px-2 py-0.5 text-[10px] font-bold text-rose-200">Нет: ${escapeHtml(outColors.join(', '))}</span>` : ''}</span>`;
    $('shutter-title').textContent = main;
    const specsEl = $('shutter-specs');
    if (specsEl) {
      const specsHtml = formatProductSpecsHtml(p);
      specsEl.innerHTML = specsHtml;
      specsEl.classList.toggle('hidden', !specsHtml);
    }
    $('shutter-price').innerHTML = `${pct > 0 && p.oldPrice ? `<div class="flex items-center gap-2"><span class="text-xs font-medium leading-tight text-slate-400 line-through">${formatPrice(p.oldPrice)}</span><span class="rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span></div>` : ''}<span class="text-lg font-black leading-tight text-slate-50">${formatPrice(p.price)}</span>`;
    const addBtn = $('shutter-add-btn');
    if (addBtn) {
      addBtn.disabled = !p.inStock;
      addBtn.classList.toggle('opacity-50', !p.inStock);
      addBtn.classList.toggle('cursor-not-allowed', !p.inStock);
      addBtn.textContent = p.inStock ? 'В корзину' : 'Нет в наличии';
    }
    if (prevIdx >= 0 && prevIdx !== focusedIdx && cards[prevIdx]) cards[prevIdx].classList.remove('is-focused');
    if (cards[focusedIdx]) cards[focusedIdx].classList.add('is-focused');
  }

  function focusIndex(idx) {
    if (!n) return;
    const norm = ((idx % n) + n) % n;
    const desired = -norm * step;
    const diff = Math.atan2(Math.sin(desired - targetAngle), Math.cos(desired - targetAngle));
    targetAngle += diff;
    needsLayout = true;
    updateReadout(norm);
    scheduleTick();
  }

  ring.addEventListener('click', (e) => {
    if (e.target.closest('#shutter-reset-btn')) { resetAllFilters(); return; }
    const card = e.target.closest('.shutter-card');
    if (!card || dragMoved) return;
    const i = Number(card.dataset.shutterIdx);
    if (i === focusedIdx) openProductModal(items[i].id, card.querySelector('img'));
    else focusIndex(i);
  });

  let ringDirty = true;
  function rebuildRing(animate = true) {
    items = getFilteredProducts(true);
    n = items.length;
    const countEl = $('catalog-grid-count');
    if (countEl) countEl.textContent = !catalogLoaded ? 'Загрузка коллекции...' : `Найдено: ${n} ${itemWord(n)}`;
    if (state.viewMode !== 'orbit') {
      ringDirty = true;
      return;
    }
    ringDirty = false;
    step = n ? (Math.PI * 2) / n : 0;
    angle = 0; targetAngle = 0; focusedIdx = -1; needsLayout = true;

    if (!n) {
      cards = [];
      if (readout) readout.classList.add('hidden');
      ring.innerHTML = !catalogLoaded
        ? `<div class="flex h-full flex-col items-center justify-center px-6 text-center"><p class="text-xs font-semibold uppercase tracking-widest text-slate-400">Загрузка каталога...</p></div>`
        : `<div class="flex h-full flex-col items-center justify-center px-6 text-center">
        <p class="font-display text-base font-extrabold uppercase text-slate-100">По вашему запросу ничего не найдено</p>
        <p class="mt-1 text-xs text-slate-400 sm:text-sm">Попробуйте выбрать другую категорию, бренд или сбросить поиск.</p>
        <button id="shutter-reset-btn" type="button" class="btn-dynamic mt-4 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover">Показать все товары</button>
      </div>`;
      return;
    }

    if (readout) readout.classList.toggle('hidden', state.viewMode === 'grid');
    ring.innerHTML = items.map((p, i) => `
      <button type="button" data-shutter-idx="${i}" aria-label="${escapeHtml(p.title)} ${escapeHtml(p.colorway || '')}" class="shutter-card">
        <img src="${escapeHtml(p.image)}" data-sneaker-id="${escapeHtml(p.id)}" alt="${escapeHtml(p.title)}" decoding="async" draggable="false" class="sneaker-cutout-img max-h-full max-w-full object-contain pointer-events-none" />
      </button>`).join('');
    cards = Array.from(ring.querySelectorAll('.shutter-card'));

    if (animate) { ring.classList.remove('shutter-ring-enter'); requestAnimationFrame(() => ring.classList.add('shutter-ring-enter')); }
    updateReadout(0);
    scheduleTick();
  }

  document.querySelectorAll('[data-category-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.categoryTab;
      if (state.categoryTab === tab) return;
      state.categoryTab = tab;
      syncCategoryTabs();
      renderBrandFilters();
      syncSizeFilterOptions();
      rebuildRing(true);
      if (state.viewMode === 'grid') renderCatalogGrid();
    });
  });

  syncCategoryTabs();
  renderBrandFilters();
  syncSizeFilterOptions();

  stage.addEventListener('pointerdown', (e) => {
    if (n <= 1) return;
    dragging = true; dragMoved = false; dragStartX = e.clientX; dragStartAngle = targetAngle;
    scheduleTick();
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    if (Math.abs(dx) > 5) dragMoved = true;
    targetAngle = dragStartAngle + dx * 0.007;
    scheduleTick();
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (n > 1) focusIndex(Math.round(-targetAngle / step));
    setTimeout(() => { dragMoved = false; }, 50);
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  let wheelSnap = null;
  stage.addEventListener('wheel', (e) => {
    if (n <= 1 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    targetAngle -= e.deltaX * 0.004;
    scheduleTick();
    clearTimeout(wheelSnap);
    wheelSnap = setTimeout(() => focusIndex(Math.round(-targetAngle / step)), 140);
  }, { passive: false });

  stage.addEventListener('keydown', (e) => {
    if (!n) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); focusIndex(focusedIdx + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); focusIndex(focusedIdx - 1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProductModal(items[focusedIdx].id, cards[focusedIdx]?.querySelector('img')); }
  });

  $('shutter-open-btn').addEventListener('click', () => { if (items[focusedIdx]) openProductModal(items[focusedIdx].id, cards[focusedIdx]?.querySelector('img')); });
  $('shutter-add-btn').addEventListener('click', () => {
    const p = items[focusedIdx];
    if (p) addToCart(p.id, (state.sizeFilter && p.sizes.includes(state.sizeFilter)) ? state.sizeFilter : defaultSize(p.sizes));
  });

  window.addEventListener('resize', () => { needsLayout = true; scheduleTick(); });
  function tick(now) {
    rafId = 0;
    if (n <= 0 || state.viewMode !== 'orbit') return;
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    const deltaAngle = targetAngle - angle;
    const moving = dragging || needsLayout || Math.abs(deltaAngle) > 0.0005;
    if (!moving) return;

    angle = Math.abs(deltaAngle) <= 0.0005 && !dragging ? targetAngle : angle + deltaAngle * Math.min(1, dt * 10);
    if (needsLayout) {
      stageW = stage.clientWidth || 900;
      stageH = stage.clientHeight || 400;
      needsLayout = false;
    }

    const rx = n === 1 ? 0 : Math.min(stageW * (n <= 4 ? 0.34 : 0.4), n <= 4 ? 330 : 410);
    const ry = n === 1 ? 0 : Math.min(stageH * (n <= 4 ? 0.14 : 0.17), 62);

    let frontIdx = focusedIdx, maxZ = -2;
    for (let i = 0; i < n; i++) {
      const theta = i * step + angle;
      const sinT = Math.sin(theta), cosT = Math.cos(theta);
      const x = sinT * rx, y = cosT * ry;
      const depth = (cosT + 1) * 0.5;
      const focusBoost = Math.pow(Math.max(0, cosT), 8) * 0.14;
      const scale = 0.56 + depth * 0.58 + focusBoost;
      const rotY = -sinT * 28, rotZ = sinT * 3.5;
      const opacity = 0.25 + Math.pow(depth, 1.35) * 0.75;

      const card = cards[i];
      card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotateY(${rotY.toFixed(1)}deg) rotateZ(${rotZ.toFixed(1)}deg)`;
      card.style.zIndex = String(Math.round(depth * 100));
      card.style.opacity = opacity.toFixed(3);
      if (cosT > maxZ) { maxZ = cosT; frontIdx = i; }
    }
    if (frontIdx !== focusedIdx) updateReadout(frontIdx);
    if (dragging || Math.abs(targetAngle - angle) > 0.0005) rafId = requestAnimationFrame(tick);
  }

  spinShutterApi = {
    refresh: () => { rebuildRing(true); },
    wake: () => {
      if (ringDirty) { rebuildRing(true); return; }
      needsLayout = true; scheduleTick();
    },
  };

  rebuildRing(false);
}

// Умная шапка: скрывается при скролле вниз и появляется при скролле вверх
let showSmartHeader = () => {};
function initSmartHeader() {
  const header = $('site-header'), mobileMenu = $('mobile-menu');
  if (!header) return;
  let ticking = false;
  let headerH = 72;
  let isHidden = false;
  let anchorY = Math.max(0, window.scrollY);
  let lastDir = 0;
  let lastToggleAt = 0;

  const isMenuOpen = () => (mobileMenu ? !mobileMenu.classList.contains('hidden') : false);
  const syncHeaderHeight = () => {
    if (isMenuOpen()) return;
    const h = header.offsetHeight || 72;
    headerH = h;
    document.documentElement.style.setProperty('--header-h', `${h}px`);
  };
  const setHidden = (next) => {
    if (next === isHidden) return;
    isHidden = next;
    lastToggleAt = performance.now();
    header.classList.toggle('is-hidden', next);
  };
  showSmartHeader = () => {
    setHidden(false);
    anchorY = 0;
    lastDir = 0;
  };

  syncHeaderHeight();
  window.addEventListener('resize', syncHeaderHeight, { passive: true });
  window.addEventListener('scroll', () => {
    if (ticking || isScrollLocked) return;
    ticking = true;
    requestAnimationFrame(() => {
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.min(maxScroll, Math.max(0, window.scrollY));
      const searchFocused = document.activeElement?.tagName === 'INPUT' && header.contains(document.activeElement);

      if (y <= 24 || isMenuOpen() || searchFocused) {
        setHidden(false);
        anchorY = y;
        lastDir = 0;
        ticking = false;
        return;
      }

      // Игнорируем «пружину» (overscroll bounce) в самом низу на мобильных браузерах
      if (y >= maxScroll - 24) {
        anchorY = y;
        ticking = false;
        return;
      }

      const delta = y - anchorY;
      const dir = delta > 0 ? 1 : (delta < 0 ? -1 : 0);
      if (dir !== 0 && lastDir !== 0 && dir !== lastDir) {
        anchorY = y;
        lastDir = dir;
        ticking = false;
        return;
      }
      if (dir !== 0) lastDir = dir;

      const now = performance.now();
      if (now - lastToggleAt >= 180) {
        if (delta >= 18 && y > headerH + 24) {
          setHidden(true);
          anchorY = y;
        } else if (delta <= -12) {
          setHidden(false);
          anchorY = y;
        }
      }
      ticking = false;
    });
  }, { passive: true });
}

// Пауза бесконечных CSS-анимаций (градиент hero и лента отзывов), когда секции вне экрана
function initOffscreenAnimations() {
  if (!('IntersectionObserver' in window)) return;
  const targets = [$('hero-poster'), $('store-reviews')].filter(Boolean);
  if (!targets.length) return;
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) entry.target.classList.toggle('is-offscreen', !entry.isIntersecting);
  }, { rootMargin: '80px 0px' });
  targets.forEach((el) => io.observe(el));
}

// Отслеживание состояния сети: показ офлайн-экрана при потере интернета
function initOfflineOverlay() {
  const overlay = $('offline-overlay'), retryBtn = $('offline-retry-btn');
  if (!overlay) return;
  const sync = () => setModalOpen('offline-overlay', !navigator.onLine);
  window.addEventListener('offline', sync);
  window.addEventListener('online', sync);
  retryBtn?.addEventListener('click', () => {
    sync();
    if (!navigator.onLine) showToast('Нет подключения к интернету');
  });
  sync();
}

// Авторизация, регистрация, подтверждение номера по 4-значному коду и профиль пользователя
function initAuthModal() {
  const modal = $('auth-modal'), openBtn = $('open-auth-btn'), closeBtn = $('close-auth-btn');
  const brandHead = $('auth-brand-head'), form = $('auth-form'), profileView = $('auth-profile-view'), switchWrap = $('auth-switch-wrap');
  const otpView = $('auth-otp-view'), otpPhoneEl = $('auth-otp-phone'), demoCodeEl = $('auth-demo-code'), otpError = $('auth-otp-error'), otpBack = $('auth-otp-back');
  const socialView = $('auth-social-view'), socialIconEl = $('auth-social-icon'), socialTitleEl = $('auth-social-title'), socialEmailInput = $('auth-social-email'), socialPassInput = $('auth-social-password'), socialBack = $('auth-social-back');
  const otpDigits = Array.from(document.querySelectorAll('.auth-otp-digit'));
  const phoneInput = $('auth-phone'), emailInput = $('auth-email'), passInput = $('auth-password');
  const submitBtn = $('auth-submit-btn'), switchBtn = $('auth-switch-btn'), switchText = $('auth-switch-text');
  const methodPhoneBtn = $('auth-method-phone'), methodEmailBtn = $('auth-method-email');
  const btnLabel = $('auth-btn-label'), googleBtn = $('auth-google-btn'), appleBtn = $('auth-apple-btn'), logoutBtn = $('auth-logout-btn');
  const headerLogo = document.querySelector('#site-header img'), authLogo = $('auth-brand-logo');
  if (headerLogo && authLogo) authLogo.src = headerLogo.src;
  if (!modal || !openBtn || !form) return;

  let isRegister = true, authMethod = 'phone', pendingAuth = null, activeSocialProvider = null, otpCode = '';
  let cachedOAuthProviders = null;
  const getSupabaseAuthCfg = () => {
    const cfg = window.DAYZ_SUPABASE;
    const baseUrl = cfg?.url?.trim().replace(/\/$/, '');
    const anonKey = cfg?.anonKey?.trim();
    return baseUrl && anonKey ? { baseUrl, anonKey } : null;
  };
  const fetchOAuthProviders = async () => {
    if (cachedOAuthProviders) return cachedOAuthProviders;
    const cfg = getSupabaseAuthCfg();
    if (!cfg) return {};
    try {
      const res = await fetch(`${cfg.baseUrl}/auth/v1/settings`, { headers: { apikey: cfg.anonKey } });
      if (!res.ok) return {};
      const data = await res.json();
      cachedOAuthProviders = data?.external || {};
      return cachedOAuthProviders;
    } catch { return {}; }
  };
  const maskPhone = (raw) => {
    const clean = raw.trim();
    if (clean.length <= 6) return clean;
    const head = clean.slice(0, Math.min(7, clean.length - 4)).trimEnd();
    const tail = clean.slice(-4).trimStart();
    return `${head} ••• ${tail}`;
  };
  const syncHeader = () => {
    const tgLabel = state.user?.telegramUsername ? `@${state.user.telegramUsername}` : (state.user?.name || '');
    const name = typeof state.user?.email === 'string' && state.user.email ? state.user.email.split('@')[0] : '';
    const phoneShort = typeof state.user?.phone === 'string' && state.user.phone ? state.user.phone.slice(-4) : '';
    if (btnLabel) btnLabel.textContent = state.user ? (tgLabel || name || (phoneShort ? `••• ${phoneShort}` : 'Профиль')) : 'Войти';
  };
  const clearOtp = () => {
    otpDigits.forEach((el) => { el.value = ''; });
    otpError?.classList.add('hidden');
  };
  const syncMethodUI = () => {
    const isPhone = authMethod === 'phone';
    if (methodPhoneBtn) {
      methodPhoneBtn.setAttribute('aria-selected', String(isPhone));
      methodPhoneBtn.className = `rounded-xl py-2 text-xs font-semibold transition-colors ${isPhone ? 'bg-[#2f2f35] text-white' : 'text-slate-400 hover:text-white'}`;
    }
    if (methodEmailBtn) {
      methodEmailBtn.setAttribute('aria-selected', String(!isPhone));
      methodEmailBtn.className = `rounded-xl py-2 text-xs font-semibold transition-colors ${!isPhone ? 'bg-[#2f2f35] text-white' : 'text-slate-400 hover:text-white'}`;
    }
    if (emailInput) {
      emailInput.classList.toggle('hidden', isPhone);
      emailInput.required = !isPhone;
    }
    if (passInput) {
      passInput.classList.toggle('hidden', isPhone);
      passInput.required = !isPhone;
      passInput.autocomplete = isRegister ? 'new-password' : 'current-password';
    }
    if (phoneInput) phoneInput.required = true;
    if (submitBtn) {
      submitBtn.textContent = isPhone ? 'Получить код' : (isRegister ? 'Зарегистрироваться' : 'Войти');
    }
  };
  const renderMode = () => {
    otpView?.classList.add('hidden');
    socialView?.classList.add('hidden');
    if (state.user) {
      brandHead?.classList.remove('hidden');
      form.classList.add('hidden');
      switchWrap?.classList.add('hidden');
      profileView?.classList.remove('hidden');
      if ($('auth-profile-email')) $('auth-profile-email').textContent = state.user.email || 'Не указан';
      if ($('auth-profile-phone')) $('auth-profile-phone').textContent = state.user.phone || 'Не указан';
      return;
    }
    brandHead?.classList.remove('hidden');
    form.classList.remove('hidden');
    switchWrap?.classList.remove('hidden');
    profileView?.classList.add('hidden');
    syncMethodUI();
    if (switchText) switchText.textContent = isRegister ? 'Уже есть аккаунт?' : 'Нет аккаунта?';
    if (switchBtn) switchBtn.textContent = isRegister ? 'Войти' : 'Зарегистрироваться';
  };
  const showOtpStep = (email, phone) => {
    pendingAuth = { email, phone };
    otpCode = String(Math.floor(1000 + Math.random() * 9000));
    if (otpPhoneEl) otpPhoneEl.textContent = maskPhone(phone);
    if (demoCodeEl) demoCodeEl.textContent = otpCode;
    clearOtp();
    brandHead?.classList.add('hidden');
    form.classList.add('hidden');
    switchWrap?.classList.add('hidden');
    otpView?.classList.remove('hidden');
    otpDigits[0]?.focus();
  };
  const finishAuth = () => {
    if (!pendingAuth) return;
    const goCheckout = openCheckoutAfterAuth;
    openCheckoutAfterAuth = false;
    state.user = pendingAuth;
    saveStored(STORAGE_KEYS.user, state.user);
    if (pendingAuth.phone && !state.checkoutForm.phone) state.checkoutForm.phone = pendingAuth.phone;
    pendingAuth = null;
    syncHeader();
    form.reset();
    closeModal();
    showToast(isRegister ? 'Регистрация прошла успешно!' : 'Вы вошли в аккаунт');
    if (goCheckout && state.cart.length) openCheckoutModal();
  };
  const checkOtp = () => {
    const entered = otpDigits.map((el) => el.value).join('');
    if (entered.length < 4) return;
    if (entered === otpCode) {
      finishAuth();
    } else {
      otpError?.classList.remove('hidden');
      otpDigits.forEach((el) => { el.value = ''; });
      otpDigits[0]?.focus();
    }
  };
  const openModal = (preferRegister = null) => {
    pendingAuth = null;
    if (preferRegister !== null) isRegister = Boolean(preferRegister);
    renderMode();
    setModalOpen('auth-modal', true);
  };
  const closeModal = () => {
    pendingAuth = null;
    openCheckoutAfterAuth = false;
    setModalOpen('auth-modal', false);
  };
  openAuthModal = openModal;
  closeAuthModal = closeModal;

  openBtn.addEventListener('click', () => openModal());
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  switchBtn?.addEventListener('click', () => { isRegister = !isRegister; renderMode(); });
  methodPhoneBtn?.addEventListener('click', () => { authMethod = 'phone'; syncMethodUI(); phoneInput?.focus(); });
  methodEmailBtn?.addEventListener('click', () => { authMethod = 'email'; syncMethodUI(); emailInput?.focus(); });
  otpBack?.addEventListener('click', () => { pendingAuth = null; renderMode(); phoneInput?.focus(); });

  otpDigits.forEach((input, idx) => {
    input.addEventListener('input', (e) => {
      const val = e.target.value.replace(/\D/g, '');
      e.target.value = val.slice(-1);
      otpError?.classList.add('hidden');
      if (e.target.value && idx < otpDigits.length - 1) otpDigits[idx + 1].focus();
      checkOtp();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !e.target.value && idx > 0) otpDigits[idx - 1].focus();
    });
    input.addEventListener('paste', (e) => {
      const digits = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 4);
      if (!digits) return;
      e.preventDefault();
      otpDigits.forEach((el, i) => { el.value = digits[i] || ''; });
      otpDigits[Math.min(digits.length, 3)].focus();
      checkOtp();
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const phone = phoneInput.value.trim();
    const email = authMethod === 'email' ? emailInput.value.trim() : '';
    if (!phone || phone.replace(/\D/g, '').length < 7) return showToast('Введите корректный номер телефона');
    if (authMethod === 'email' && !email) return;
    showOtpStep(email, phone);
  });

  const openSocialStep = (provider) => {
    activeSocialProvider = provider;
    const isApple = provider === 'apple';
    if (socialTitleEl) socialTitleEl.textContent = isApple ? 'Вход через Apple' : 'Вход через Google';
    if (socialEmailInput) {
      socialEmailInput.value = '';
      socialEmailInput.placeholder = isApple ? 'example@icloud.com' : 'example@gmail.com';
    }
    if (socialPassInput) socialPassInput.value = '';
    if (socialIconEl) {
      socialIconEl.innerHTML = isApple
        ? '<svg class="h-4 w-4 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"/></svg>'
        : '<svg class="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.2-1.5 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"/><path fill="#34A853" d="M3.3 7.5l3.2 2.4C7.4 7.7 9.5 6.2 12 6.2c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2.2 12 2.2 8.2 2.2 4.9 4.4 3.3 7.5z"/><path fill="#FBBC05" d="M12 21.8c2.6 0 4.8-.9 6.4-2.3l-3-2.5c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.6 3.2 4.9 5.4 8.8 5.4z"/><path fill="#4285F4" d="M21.4 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.3-1 2.4-2 3.1l3 2.5c1.8-1.7 3-4.2 3-7.9z"/></svg>';
    }
    form.classList.add('hidden');
    switchWrap?.classList.add('hidden');
    otpView?.classList.add('hidden');
    socialView?.classList.remove('hidden');
    socialEmailInput?.focus();
  };

  const startSocialAuth = async (provider) => {
    const cfg = getSupabaseAuthCfg();
    const providers = await fetchOAuthProviders();
    if (cfg && providers[provider]) {
      try {
        if (openCheckoutAfterAuth) sessionStorage.setItem('dayz_drop_checkout_after_auth', '1');
      } catch {}
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      window.location.href = `${cfg.baseUrl}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${encodeURIComponent(redirectTo)}`;
      return;
    }
    openSocialStep(provider);
  };

  socialBack?.addEventListener('click', () => { activeSocialProvider = null; renderMode(); });
  socialView?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = socialEmailInput?.value.trim() || '';
    const password = socialPassInput?.value || '';
    if (!email || !email.includes('@')) return showToast('Введите корректный Email');
    if (password.length < 6) return showToast('Пароль должен содержать минимум 6 символов');
    const provider = activeSocialProvider || 'google';
    const label = provider === 'apple' ? 'Apple' : 'Google';
    const goCheckout = openCheckoutAfterAuth;
    openCheckoutAfterAuth = false;
    state.user = { email, phone: phoneInput?.value.trim() || '', provider };
    saveStored(STORAGE_KEYS.user, state.user);
    syncHeader();
    socialView.reset();
    closeModal();
    showToast(`Вход через ${label} выполнен`);
    if (goCheckout && state.cart.length) openCheckoutModal();
  });

  appleBtn?.addEventListener('click', () => startSocialAuth('apple'));
  googleBtn?.addEventListener('click', () => startSocialAuth('google'));

  // Обработка возврата после реального OAuth входа (Google / Apple через Supabase Auth)
  (async () => {
    const hash = window.location.hash || '';
    if (!hash.includes('access_token=')) return;
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    const token = params.get('access_token');
    const cfg = getSupabaseAuthCfg();
    if (!token || !cfg) return;
    try {
      const res = await fetch(`${cfg.baseUrl}/auth/v1/user`, {
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const u = await res.json();
      if (u?.email || u?.phone) {
        state.user = { email: u.email || '', phone: u.phone || '', provider: u.app_metadata?.provider || 'oauth' };
        saveStored(STORAGE_KEYS.user, state.user);
        syncHeader();
        showToast('Вход выполнен');
        history.replaceState(null, '', window.location.pathname + window.location.search);
        const goCheckout = sessionStorage.getItem('dayz_drop_checkout_after_auth') === '1';
        sessionStorage.removeItem('dayz_drop_checkout_after_auth');
        if (goCheckout && state.cart.length) openCheckoutModal();
      }
    } catch { /* ignore oauth callback errors */ }
  })();

  logoutBtn?.addEventListener('click', () => {
    state.user = null;
    try { localStorage.removeItem(STORAGE_KEYS.user); } catch {}
    syncHeader();
    isRegister = true;
    renderMode();
    showToast('Вы вышли из аккаунта');
  });

  syncHeader();
}

const CATALOG_CACHE_KEY = 'dayz_drop_catalog_cache_v1';
const STORAGE_MAP_CACHE_KEY = 'dayz_drop_storage_map_v1';

function readTimedCache(key, maxAgeMs) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (!raw || !raw.ts || Date.now() - raw.ts > maxAgeMs) return null;
    return raw.data;
  } catch { return null; }
}

function writeTimedCache(key, data) {
  try { localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data })); } catch {}
}

// Рекурсивный индекс файлов в Supabase Storage (с кешем в localStorage)
async function buildStorageUrlMap(baseUrl, anonKey, bucket, forceRefresh = false) {
  if (!bucket) return { exactPaths: new Set(), byFileName: new Map() };
  if (!forceRefresh) {
    const cached = readTimedCache(STORAGE_MAP_CACHE_KEY, 30 * 60 * 1000);
    if (cached && Array.isArray(cached.exact) && Array.isArray(cached.entries)) {
      return { exactPaths: new Set(cached.exact), byFileName: new Map(cached.entries) };
    }
  }
  const exactPaths = new Set();
  const byFileName = new Map();
  const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
  if (anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${anonKey}`;
  const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
  const walk = async (prefix, depth = 0) => {
    if (depth > 3) return;
    const res = await fetch(`${baseUrl}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ prefix, limit: 200, offset: 0 }),
    });
    if (!res.ok) return;
    const entries = await res.json();
    if (!Array.isArray(entries)) return;
    const subFolders = [];
    for (const entry of entries) {
      if (!entry?.name || entry.name === '.emptyFolderPlaceholder') continue;
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id) {
        exactPaths.add(fullPath);
        const key = entry.name.toLowerCase();
        if (!byFileName.has(key)) {
          byFileName.set(key, `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodePath(fullPath)}`);
        }
      } else {
        subFolders.push(fullPath);
      }
    }
    if (subFolders.length) await Promise.all(subFolders.map((dir) => walk(dir, depth + 1)));
  };
  try {
    await walk('');
    if (byFileName.size) {
      writeTimedCache(STORAGE_MAP_CACHE_KEY, { exact: Array.from(exactPaths), entries: Array.from(byFileName.entries()) });
    }
  } catch { /* ignore storage list errors */ }
  return { exactPaths, byFileName };
}

function resolveStorageImageUrl(url, publicPrefix, storageMap) {
  if (!url || !storageMap || !url.startsWith(publicPrefix)) return url;
  const rawRel = url.slice(publicPrefix.length).split('?')[0];
  let rel = rawRel;
  try { rel = decodeURIComponent(rawRel); } catch {}
  if (storageMap.exactPaths.has(rel)) return url;
  const fileName = rel.split('/').pop()?.toLowerCase();
  return (fileName && storageMap.byFileName.get(fileName)) || url;
}

function needsStorageResolution(products, publicPrefix) {
  return products.some((p) => p.images.some((u) => {
    if (!u || !u.startsWith(publicPrefix)) return false;
    const rel = u.slice(publicPrefix.length).split('?')[0];
    return rel.split('/').length <= 2;
  }));
}

let siteSkeletonDismissed = false;
function dismissSiteSkeleton() {
  if (siteSkeletonDismissed) return;
  siteSkeletonDismissed = true;
  const sk = $('site-skeleton');
  if (!sk) return;
  sk.classList.add('is-hidden');
  setTimeout(() => sk.remove(), 420);
}

function preloadProductImages(urls, timeoutMs = 1500) {
  const unique = Array.from(new Set(urls.filter(Boolean)));
  if (!unique.length) return Promise.resolve();
  const loaders = unique.map((src) => new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = img.onerror = () => resolve();
    img.src = src;
    if (img.complete) resolve();
  }));
  return Promise.race([
    Promise.all(loaders),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

function applyProductsCatalog(nextProducts) {
  PRODUCTS = nextProducts;
  rebuildProductMap();
  const prevLen = state.cart.length;
  state.cart = state.cart.filter((c) => PRODUCT_MAP.has(c.productId) || Boolean(c.customProduct));
  if (state.cart.length !== prevLen) saveStored(STORAGE_KEYS.cart, state.cart);
  renderCartBadge();
  renderBrandFilters();
  syncSizeFilterOptions();
  spinShutterApi?.refresh();
  if (state.viewMode === 'grid') renderCatalogGrid();
}

let catalogLoaded = false;
// Подгрузка актуального каталога из Supabase REST API с мгновенным кешем (SWR)
async function loadProductsFromSupabase() {
  const cfg = window.DAYZ_SUPABASE;
  const baseUrl = cfg?.url?.trim().replace(/\/$/, '');
  const anonKey = cfg?.anonKey?.trim();
  const bucket = (cfg?.bucket || 'product-images').trim() || 'product-images';
  const failsafe = setTimeout(dismissSiteSkeleton, 3200);

  if (!baseUrl || !anonKey) {
    catalogLoaded = true;
    spinShutterApi?.refresh();
    if (state.viewMode === 'grid') renderCatalogGrid();
    clearTimeout(failsafe);
    dismissSiteSkeleton();
    return;
  }

  // 1. Мгновенный показ из кеша на повторных заходах (обновляется в фоне)
  const cachedProducts = readTimedCache(CATALOG_CACHE_KEY, 10 * 60 * 1000);
  if (Array.isArray(cachedProducts) && cachedProducts.length) {
    catalogLoaded = true;
    applyProductsCatalog(cachedProducts);
    await preloadProductImages(cachedProducts.slice(0, 4).map((p) => p.image), 800);
    clearTimeout(failsafe);
    dismissSiteSkeleton();
  }

  try {
    const headers = { apikey: anonKey };
    if (anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${anonKey}`;
    const res = await fetch(`${baseUrl}/rest/v1/products?select=*&order=created_at.desc`, { headers });
    if (!res.ok) return;
    const rows = await res.json();
    const publicPrefix = `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/`;
    const fresh = Array.isArray(rows) ? rows.map((row, idx) => normalizeProduct(row, idx)) : [];

    // Запрашиваем индекс папок Storage только если есть старые плоские пути
    if (needsStorageResolution(fresh, publicPrefix)) {
      const storageMap = await buildStorageUrlMap(baseUrl, anonKey, bucket);
      if (storageMap.byFileName.size) {
        fresh.forEach((p) => {
          p.images = p.images.map((u) => resolveStorageImageUrl(u, publicPrefix, storageMap));
          p.image = p.images[0] || '';
        });
      }
    }

    writeTimedCache(CATALOG_CACHE_KEY, fresh);
    const serializeCatalog = (list) => JSON.stringify(list.map((p) => [
      p.id, p.category, p.brand, p.title, p.colorway, p.colorStatuses, p.price, p.oldPrice,
      p.inStock, p.availabilityStatus, p.material, p.season, p.description, p.images, p.sizes,
    ]));
    const changed = serializeCatalog(fresh) !== serializeCatalog(PRODUCTS);
    if (!siteSkeletonDismissed || changed) {
      applyProductsCatalog(fresh);
    }
    if (!siteSkeletonDismissed) {
      await preloadProductImages(fresh.slice(0, 4).map((p) => p.image), 1500);
    }
    initTransparentCutouts();
  } catch { /* Офлайн или ошибка сети */ }
  finally {
    catalogLoaded = true;
    if (!PRODUCTS.length) {
      spinShutterApi?.refresh();
      if (state.viewMode === 'grid') renderCatalogGrid();
    }
    clearTimeout(failsafe);
    dismissSiteSkeleton();
  }
}

// Автовосстановление битых ссылок на фото, если файл был перемещён между подпапками в Supabase Storage
let storageHealPromise = null;
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || img.dataset.storageHealed) return;
  const cfg = window.DAYZ_SUPABASE;
  const baseUrl = cfg?.url?.trim().replace(/\/$/, '');
  const anonKey = cfg?.anonKey?.trim();
  const bucket = (cfg?.bucket || 'product-images').trim() || 'product-images';
  if (!baseUrl || !anonKey) return;
  const publicPrefix = `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/`;
  if (!img.src || !img.src.startsWith(publicPrefix)) return;
  img.dataset.storageHealed = '1';
  if (!storageHealPromise) {
    storageHealPromise = buildStorageUrlMap(baseUrl, anonKey, bucket, true).finally(() => {
      setTimeout(() => { storageHealPromise = null; }, 10000);
    });
  }
  storageHealPromise.then((storageMap) => {
    const nextUrl = resolveStorageImageUrl(img.src, publicPrefix, storageMap);
    if (nextUrl && nextUrl !== img.src) {
      img.src = nextUrl;
      PRODUCTS.forEach((p) => {
        p.images = p.images.map((u) => resolveStorageImageUrl(u, publicPrefix, storageMap));
        p.image = p.images[0] || '';
      });
      writeTimedCache(CATALOG_CACHE_KEY, PRODUCTS);
    }
  });
}, true);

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
  return `<div class="mt-2 overflow-hidden rounded-2xl border border-white/15 bg-[#11141c] text-left shadow-xl">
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
      <div class="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed sm:text-[13px] ${isClient ? 'rounded-br-sm bg-primary text-primary-foreground font-medium' : 'rounded-bl-sm border border-white/10 bg-[#1c202c] text-slate-100'}">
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
  chatPollTimer = setInterval(() => fetchChatMessages(true, false), 4000);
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
const ALL_PAGE_SECTIONS = ['hero-section', 'advantages', 'spin-shutter', 'dayzdrop-find', 'store-reviews'];
const PAGE_SECTIONS = {
  catalog: ['hero-section', 'advantages', 'spin-shutter'],
  find: ['dayzdrop-find'],
  reviews: ['store-reviews'],
};
const TAB_SCROLL_TARGETS = {
  catalog: 'spin-shutter',
  find: 'dayzdrop-find',
  reviews: 'store-reviews',
};

function setActiveBottomTab(tab) {
  document.querySelectorAll('[data-bottom-tab]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.bottomTab === tab);
  });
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
}

function switchPageTab(tab, scrollTargetId = null, shouldScroll = true) {
  const nextTab = PAGE_SECTIONS[tab] ? tab : 'catalog';
  activePageTab = nextTab;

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

// Переключение между вкладками (Каталог ↔ По фото ↔ Отзывы ↔ Чат) свайпом влево/вправо (только на телефонах)
(() => {
  const SWIPE_TABS = ['catalog', 'find', 'reviews', 'chat'];
  const IGNORE_SEL = '#spin-shutter-stage, #category-tabs, #chat-topic-bar, .modal-gallery-track, [role="listbox"], input, textarea, select';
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
    if (dt > 650 || Math.abs(dx) < 65 || Math.abs(dx) < Math.abs(dy) * 1.6) return;

    const chatOpen = $('chat-modal') && !$('chat-modal').classList.contains('hidden');
    if (chatOpen) {
      if (dx > 0) {
        closeChatModal();
        switchPageTab('reviews');
      }
      return;
    }

    const curIdx = SWIPE_TABS.indexOf(activePageTab);
    if (curIdx === -1) return;
    const nextIdx = dx < 0 ? curIdx + 1 : curIdx - 1;
    if (nextIdx < 0 || nextIdx >= SWIPE_TABS.length) return;
    const targetTab = SWIPE_TABS[nextIdx];
    if (targetTab === 'chat') openChatModal();
    else switchPageTab(targetTab);
  }, { passive: true });
})();

// Telegram Mini App (WebApp SDK): нативные кнопки, тема, автологин, хаптики и безопасные зоны
const tgMiniApp = (() => {
  let tg = null;
  let active = false;
  let mainBtnHandler = null;
  let themeApplyCallback = null;

  const isVisible = (id) => {
    const el = $(id);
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
    const bg = isLight ? '#f5f4f0' : '#100e0b';
    try {
      tg.setHeaderColor?.(bg);
      tg.setBackgroundColor?.(bg);
      tg.setBottomBarColor?.(bg);
    } catch { /* ignore */ }
    syncButtons();
  };

  const handleBack = () => {
    haptic('impact', 'light');
    if (isVisible('photo-lightbox')) return closePhotoLightbox();
    if (isVisible('checkout-modal')) return closeCheckoutModal();
    if (isVisible('cart-drawer')) return closeCartDrawer();
    if (isVisible('product-modal')) return closeProductModal();
    if (isVisible('find-modal')) return closeFindModal();
    if (isVisible('chat-modal')) return closeChatModal();
    if (isVisible('auth-modal')) { setModalOpen('auth-modal', false); return; }
    if (activePageTab !== 'catalog') switchPageTab('catalog');
  };

  const syncButtons = () => {
    if (!active || !tg) return;
    const anyModalOpen = ['photo-lightbox', 'checkout-modal', 'cart-drawer', 'product-modal', 'find-modal', 'chat-modal', 'auth-modal'].some(isVisible);

    // Нативная кнопка «Назад» в шапке Telegram
    try {
      if (anyModalOpen || (!DESKTOP_SITE_MQ.matches && activePageTab !== 'catalog')) tg.BackButton?.show();
      else tg.BackButton?.hide();
    } catch { /* ignore */ }

    // Нативная главная кнопка (MainButton) для быстрого перехода в корзину / оформление
    try {
      const mb = tg.MainButton;
      if (!mb) return;
      const qty = state.cart.reduce((s, i) => s + i.qty, 0);
      const total = cartSubtotal();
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
    if (!u) return;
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
    }

    if (!state.checkoutForm.name && fullName) state.checkoutForm.name = fullName;
    const findNameEl = $('find-name');
    if (findNameEl && !findNameEl.value) findNameEl.value = fullName || (username ? `@${username}` : '');
    const findContactEl = $('find-contact');
    if (findContactEl && !findContactEl.value && username) findContactEl.value = `@${username}`;
    const reviewAuthorEl = $('str-author');
    if (reviewAuthorEl && !reviewAuthorEl.value && fullName) reviewAuthorEl.value = fullName;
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

    // Открываем t.me ссылки нативно внутри Telegram
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="https://t.me/"]');
      if (!link || !tg?.openTelegramLink) return;
      e.preventDefault();
      try { tg.openTelegramLink(link.href); } catch { window.open(link.href, '_blank', 'noopener'); }
    });

    syncChrome(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  };

  return { init, syncChrome, syncButtons, haptic, isActive: () => active };
})();

// Переключатель светлой / тёмной темы с сохранением в localStorage и синхронизацией вкладок
function initThemeToggle() {
  const THEME_KEY = 'dayz_theme';
  const root = document.documentElement;
  const toggleBtn = $('theme-toggle-btn');
  const mobileBtn = $('mobile-theme-btn');
  const mobileLabel = $('mobile-theme-label');
  const mobilePill = $('mobile-theme-pill');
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
    tgMiniApp.syncChrome(theme);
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
    tgMiniApp.haptic('selection');
    const next = getCurrentTheme() === 'light' ? 'dark' : 'light';
    applyTheme(next, { animate: true, persist: true });
  };

  syncUI(getCurrentTheme());
  toggleBtn?.addEventListener('click', handleToggle);
  mobileBtn?.addEventListener('click', () => {
    handleToggle();
    closeMobileMenu();
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== THEME_KEY) return;
    applyTheme(e.newValue === 'light' ? 'light' : 'dark', { animate: false, persist: false });
  });
  return applyTheme;
}

// Инициализация всех модулей при загрузке страницы
const applySiteTheme = initThemeToggle(); tgMiniApp.init(applySiteTheme); bindDynamicRipple(); initCustomSelects(); initSmartHeader(); initOffscreenAnimations(); initSpinShutter(); renderStoreReviews(); renderCartBadge(); initOfflineOverlay(); initAuthModal(); switchPageTab('catalog', null, false); loadProductsFromSupabase(); loadReviewsFromSupabase(); checkChatUnreadBackground(); setInterval(checkChatUnreadBackground, 20000);
