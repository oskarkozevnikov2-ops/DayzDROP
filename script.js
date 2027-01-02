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
  const rawColorImages = raw.color_images || raw.colorImages;
  const colorImages = (rawColorImages && typeof rawColorImages === 'object' && !Array.isArray(rawColorImages))
    ? Object.fromEntries(Object.entries(rawColorImages).filter(([k, v]) => k && typeof v === 'string' && v.trim()))
    : {};
  const rawStatus = String(raw.availability_status || raw.availabilityStatus || '').trim();
  const baseStatus = ['in_stock', 'preorder', 'out_of_stock'].includes(rawStatus)
    ? rawStatus
    : ((raw.in_stock === false || raw.inStock === false) ? 'out_of_stock' : 'in_stock');
  let availabilityStatus = baseStatus;
  if (colors.length >= 2 && Object.keys(colorStatuses).length > 0) {
    const vals = colors.map((c) => colorStatuses[c] || baseStatus);
    availabilityStatus = vals.includes('in_stock') ? 'in_stock' : (vals.includes('preorder') ? 'preorder' : 'out_of_stock');
  }
  const rawBadge = String(raw.badge || '').trim().toLowerCase();
  const badge = ['new', 'hit', 'soon'].includes(rawBadge) ? rawBadge : '';
  return {
    id: String(raw.id),
    category,
    brand,
    title,
    colorway,
    colors,
    colorStatuses,
    colorImages,
    price: Number(raw.price) || 0,
    oldPrice: raw.old_price != null ? Number(raw.old_price) : (raw.oldPrice ?? null),
    sizes: sizes.length ? sizes : ['One Size'],
    images,
    image: images[0] || '',
    material: raw.material ? String(raw.material) : '',
    season: raw.season ? String(raw.season) : '',
    description: raw.description ? String(raw.description) : '',
    badge,
    availabilityStatus,
    inStock: availabilityStatus !== 'out_of_stock',
    createdAt: raw.created_at ? (Date.parse(raw.created_at) || 0) : (Date.now() - idx * 1000),
  };
}

// Минималистичная отметка товара («Новинка», «Хит», «Скоро в наличии»)
function renderProductBadgeHtml(badge) {
  if (badge === 'new') {
    return '<span class="inline-flex items-center rounded-full border border-white/15 bg-white text-[9px] font-black uppercase tracking-wider text-black px-2 py-0.5 shadow-sm">Новинка</span>';
  }
  if (badge === 'hit') {
    return '<span class="inline-flex items-center rounded-full border border-amber-300/35 bg-amber-400/20 text-[9px] font-black uppercase tracking-wider text-amber-200 px-2 py-0.5 backdrop-blur-md">Хит</span>';
  }
  if (badge === 'soon') {
    return '<span class="inline-flex items-center rounded-full border border-sky-300/30 bg-sky-500/20 text-[9px] font-black uppercase tracking-wider text-sky-200 px-2 py-0.5 backdrop-blur-md">Скоро в наличии</span>';
  }
  return '';
}

// Минималистичный бейдж статуса товара (тонкая точка-индикатор вместо эмодзи)
function renderStatusBadgeHtml(status, compact = true) {
  const sizeCls = compact
    ? 'gap-1.5 px-2 py-0.5 text-[10px]'
    : 'gap-2 px-2.5 py-1 text-[11px]';
  const baseCls = `inline-flex items-center rounded-full border border-white/10 bg-black/55 font-semibold tracking-wide text-slate-200 backdrop-blur-md ${sizeCls}`;
  if (status === 'preorder') {
    return `<span class="${baseCls}"><span class="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden="true"></span>Под заказ</span>`;
  }
  if (status === 'out_of_stock') {
    return `<span class="${baseCls} text-slate-400"><span class="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400/90" aria-hidden="true"></span>Нет в наличии</span>`;
  }
  return `<span class="${baseCls}"><span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" aria-hidden="true"></span>В наличии</span>`;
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
  const catLabel = String(CATEGORY_LABELS[p.category] || '').trim().toLowerCase();
  const titleLower = fullTitle.toLowerCase();
  const aliases = CATEGORY_TITLE_ALIASES[p.category] || (catLabel ? [catLabel] : []);
  const isCategoryOnlyTitle = !fullTitle || aliases.includes(titleLower) || titleLower === catLabel;

  if (p.brand && isCategoryOnlyTitle) {
    return { top: fullTitle || CATEGORY_LABELS[p.category] || '', main: p.brand };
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


// Доступные способы оплаты при оформлении заказа (перевод на карту по реквизитам + чек)
const PAYMENT_METHODS = [
  { id: 'uzcard_humo', title: 'Uzcard / Humo', short: 'Uzcard / Humo' },
  { id: 'visa', title: 'Visa', short: 'Visa' },
  { id: 'cash', title: 'При получении', short: 'Наличные' },
];

let paymentSettings = {
  uzcardCard: '8600 0000 0000 0000',
  visaCard: '4000 0000 0000 0000',
  cardHolder: 'OSKAR KOZEVNIKOV',
  bankNote: 'Проверка платежа обычно занимает до 30 минут. Это ориентировочное время — заказ подтверждается вручную после проверки перевода.',
};
let paymentSettingsLoaded = false;

async function fetchPaymentSettings() {
  try {
    const res = await fetch('/api/payment-settings');
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.settings) {
      paymentSettings = { ...paymentSettings, ...data.settings };
      paymentSettingsLoaded = true;
    }
  } catch { /* fallback defaults */ }
}

// Ключи localStorage для сохранения корзины, отзывов и аккаунта между перезагрузками
const STORAGE_KEYS = {
  cart: 'dayz_drop_cart_v1',
  sneakerReviews: 'dayz_drop_sneaker_reviews_v1',
  storeReviews: 'dayz_drop_store_reviews_v3',
  user: 'dayz_drop_user_v1',
  recent: 'dayz_drop_recent_v1',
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
  paymentMethod: 'uzcard_humo',
  deliveryMethod: 'standard',
  promoCode: '',
  promoDiscount: 0,
  promoDiscountAmount: 0,
  promoLabel: '',
  bonusUsed: 0,
  clubProfile: null,
  checkoutForm: { name: '', phone: '', address: '' },
  checkoutReceiptUrl: '',
  checkoutReceiptName: '',
  checkoutReceiptUploading: false,
  checkoutSuccess: null,
  sneakerReviews: loadStoredArray(STORAGE_KEYS.sneakerReviews, DEFAULT_SNEAKER_REVIEWS),
  storeReviews: loadStoredArray(STORAGE_KEYS.storeReviews, DEFAULT_STORE_REVIEWS),
  user: (() => {
    try {
      const u = JSON.parse(localStorage.getItem(STORAGE_KEYS.user) || 'null');
      return u && (u.name || u.phone || u.email || u.telegramId) ? u : null;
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
  if (tab === 'favorites') return typeof dayzFavorites !== 'undefined' && dayzFavorites.has(p.id);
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
const MODAL_IDS = ['product-modal', 'cart-drawer', 'checkout-modal', 'auth-modal', 'find-modal', 'chat-modal', 'legal-modal', 'photo-lightbox', 'offline-overlay'];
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

// Визуальный отклик кнопки «✓ Добавлено» при добавлении в корзину
const addedBtnTimers = new WeakMap();
function flashAddedButton(btn) {
  if (!btn) return;
  if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
  clearTimeout(addedBtnTimers.get(btn));
  btn.classList.remove('btn-added-feedback');
  btn.innerHTML = `<span class="inline-flex items-center justify-center gap-1"><svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg><span>Добавлено</span></span>`;
  requestAnimationFrame(() => btn.classList.add('btn-added-feedback'));
  const timer = setTimeout(() => {
    btn.classList.remove('btn-added-feedback');
    if (btn.dataset.origHtml && !btn.disabled) {
      btn.innerHTML = btn.dataset.origHtml;
    }
    delete btn.dataset.origHtml;
  }, 1150);
  addedBtnTimers.set(btn, timer);
}

// Плавное появление элементов при скролле (Scroll Reveal)
let scrollRevealObs = null;
function observeScrollReveals(root = document) {
  const targets = root.querySelectorAll('.scroll-reveal:not(.is-revealed)');
  if (!targets.length) return;
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    targets.forEach((el) => el.classList.add('is-revealed'));
    return;
  }
  if (!scrollRevealObs) {
    scrollRevealObs = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        requestAnimationFrame(() => entry.target.classList.add('is-revealed'));
        scrollRevealObs.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -48px 0px', threshold: 0.08 });
  }
  targets.forEach((el) => scrollRevealObs.observe(el));
}

function initStaticScrollReveals() {
  document.querySelectorAll('#advantages article').forEach((el, i) => {
    el.classList.add('scroll-reveal');
    el.style.setProperty('--sr-delay', `${i * 95}ms`);
  });
  ['#find > div', '#reviews .review-bento-panel'].forEach((sel) => {
    document.querySelectorAll(sel).forEach((el) => el.classList.add('scroll-reveal'));
  });
  observeScrollReveals(document);
}

// Добавление товара в корзину и обновление счётчика на иконке
function addToCart(productId, size, color = '', sourceBtn = null) {
  const p = findProduct(productId);
  if (!p) return false;
  const normColor = String(color || getDefaultAvailableColor(p) || '').trim();
  const effectiveStatus = normColor ? getColorStatus(p, normColor) : p.availabilityStatus;
  if (effectiveStatus === 'out_of_stock' || !p.inStock) {
    showToast(normColor ? `Цвет «${normColor}» временно отсутствует` : 'К сожалению, товар временно распродан');
    return false;
  }
  const normSize = String(size);
  const existing = state.cart.find((c) => c.productId === productId && String(c.size) === normSize && String(c.color || '') === normColor);
  existing ? (existing.qty += 1) : state.cart.push({ productId, size: normSize, color: normColor, qty: 1 });
  saveStored(STORAGE_KEYS.cart, state.cart);
  renderCartBadge();
  scheduleAbandonedCartSync();
  const cartBtn = $('open-cart-btn');
  if (cartBtn) {
    cartBtn.classList.remove('cart-pop');
    requestAnimationFrame(() => cartBtn.classList.add('cart-pop'));
  }
  const badge = $('cart-badge');
  if (badge && !badge.classList.contains('hidden')) {
    badge.classList.remove('cart-badge-pop');
    requestAnimationFrame(() => badge.classList.add('cart-badge-pop'));
  }
  if (sourceBtn) flashAddedButton(sourceBtn);
  tgMiniApp.haptic('notification', 'success');
  showCartNotch(p, normSize, normColor);
  return true;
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

// Открытие, закрытие и плавная анимация «перелёта» фото в карточку товара и обратно
let productModalCloseTimer = null, productModalAnimSeq = 0, activeFlyGhost = null, lastProductSourceEl = null;
function clearFlyGhost() {
  if (activeFlyGhost) { activeFlyGhost.remove(); activeFlyGhost = null; }
}

function openProductModal(id, sourceEl = null) {
  const p = findProduct(id);
  if (!p) return;
  clearTimeout(productModalCloseTimer);
  clearFlyGhost();
  lastProductSourceEl = sourceEl || null;
  const seq = ++productModalAnimSeq;
  const modal = $('product-modal'), panel = modal.querySelector('.modal-panel');
  const reducedMotion = REDUCED_MOTION_MQ.matches;
  const srcRect = sourceEl && !reducedMotion ? sourceEl.getBoundingClientRect() : null;
  const canFly = Boolean(srcRect && srcRect.width > 12 && srcRect.height > 12);

  state.selectedId = id;
  state.selectedSize = (state.sizeFilter && p.sizes.includes(state.sizeFilter)) ? state.sizeFilter : defaultSize(p.sizes);
  // Открываем карточку строго на том же фото, что на обложке, и подбираем соответствующий ему цвет
  const coverUrl = (Array.isArray(p.images) && p.images[0]) || p.image || '';
  const coverColorEntry = coverUrl && p.colorImages
    ? Object.entries(p.colorImages).find(([c, url]) => url === coverUrl && getColorStatus(p, c) !== 'out_of_stock')
    : null;
  state.selectedColor = coverColorEntry ? coverColorEntry[0] : getDefaultAvailableColor(p);
  state.selectedImageIdx = 0;
  renderProductModal(true);

  modal.classList.remove('hidden', 'is-open', 'is-closing');
  syncBodyScrollLock(true);
  if (panel) panel.scrollTop = 0;

  let ghost = null, dstImg = null;
  const openTrack = $('modal-gallery-track');
  if (panel) {
    panel.style.transition = 'none';
    panel.style.transform = 'none';
    if (openTrack && state.selectedImageIdx > 0 && openTrack.clientWidth > 0) {
      openTrack.style.scrollBehavior = 'auto';
      openTrack.scrollLeft = state.selectedImageIdx * openTrack.clientWidth;
      openTrack.style.scrollBehavior = '';
    }
    const openSlides = modal.querySelectorAll('#modal-gallery-track img');
    dstImg = openSlides[state.selectedImageIdx] || modal.querySelector('#product-modal-body img');
    const dstRect = canFly && dstImg ? dstImg.getBoundingClientRect() : null;
    panel.style.transform = '';
    void modal.offsetWidth;
    panel.style.transition = '';

    const dstInView = Boolean(
      dstRect && dstRect.width > 12 && dstRect.height > 12 &&
      dstRect.right > 0 && dstRect.left < window.innerWidth
    );
    if (canFly && dstImg && dstInView) {
      const dx = (srcRect.left + srcRect.width / 2) - (dstRect.left + dstRect.width / 2);
      const dy = (srcRect.top + srcRect.height / 2) - (dstRect.top + dstRect.height / 2);
      const scale = Math.max(0.25, Math.min(1.6, Math.min(srcRect.width / dstRect.width, srcRect.height / dstRect.height)));
      dstImg.style.opacity = '0';

      ghost = document.createElement('img');
      ghost.src = dstImg.currentSrc || dstImg.src || sourceEl.currentSrc || sourceEl.src || p.image;
      ghost.alt = '';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.className = 'sneaker-fly-ghost';
      ghost.style.objectFit = getComputedStyle(dstImg).objectFit || 'cover';
      ghost.style.left = `${dstRect.left}px`;
      ghost.style.top = `${dstRect.top}px`;
      ghost.style.width = `${dstRect.width}px`;
      ghost.style.height = `${dstRect.height}px`;
      ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
      document.body.appendChild(ghost);
      activeFlyGhost = ghost;
    }
  }

  // Двойной rAF гарантирует отрисовку стартового кадра до запуска GPU-перехода
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (seq !== productModalAnimSeq) return;
      modal.classList.add('is-open');
      if (ghost) {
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
          if (typeof trackRecentlyViewed === 'function') trackRecentlyViewed(id);
        };
        ghost.addEventListener('transitionend', (e) => { if (e.propertyName === 'transform') finishFly(); }, { once: true });
        setTimeout(finishFly, 880);
      } else if (typeof trackRecentlyViewed === 'function') {
        trackRecentlyViewed(id);
      }
    });
  });
}

function closeProductModal() {
  const modal = $('product-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  clearTimeout(productModalCloseTimer);
  clearFlyGhost();
  const seq = ++productModalAnimSeq;
  const reducedMotion = REDUCED_MOTION_MQ.matches;
  const track = $('modal-gallery-track');
  const activeSlides = modal.querySelectorAll('#modal-gallery-track img');
  activeSlides.forEach((img) => { img.style.opacity = ''; });
  let visibleIdx = state.selectedImageIdx;
  if (track && track.clientWidth > 0 && activeSlides.length > 1) {
    visibleIdx = Math.max(0, Math.min(activeSlides.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
  }
  const modalImg = activeSlides[visibleIdx] || modal.querySelector('#product-modal-body img');
  if (modalImg) modalImg.style.opacity = '';

  let flyBackGhost = null;
  if (!reducedMotion && modalImg && lastProductSourceEl && document.body.contains(lastProductSourceEl)) {
    const fromRect = modalImg.getBoundingClientRect();
    const toRect = lastProductSourceEl.getBoundingClientRect();
    const fromInView = fromRect.width > 12 && fromRect.height > 12 && fromRect.right > 0 && fromRect.left < window.innerWidth && fromRect.bottom > 0 && fromRect.top < window.innerHeight;
    const inView = toRect.width > 12 && toRect.height > 12 && toRect.bottom > 0 && toRect.top < window.innerHeight;
    if (inView && fromInView) {
      const dx = (toRect.left + toRect.width / 2) - (fromRect.left + fromRect.width / 2);
      const dy = (toRect.top + toRect.height / 2) - (fromRect.top + fromRect.height / 2);
      const scale = Math.max(0.25, Math.min(1.6, Math.min(toRect.width / fromRect.width, toRect.height / fromRect.height)));

      flyBackGhost = document.createElement('img');
      flyBackGhost.src = modalImg.currentSrc || modalImg.src || '';
      flyBackGhost.alt = '';
      flyBackGhost.setAttribute('aria-hidden', 'true');
      flyBackGhost.className = 'sneaker-fly-ghost is-closing';
      flyBackGhost.style.objectFit = getComputedStyle(modalImg).objectFit || 'cover';
      flyBackGhost.style.left = `${fromRect.left}px`;
      flyBackGhost.style.top = `${fromRect.top}px`;
      flyBackGhost.style.width = `${fromRect.width}px`;
      flyBackGhost.style.height = `${fromRect.height}px`;
      flyBackGhost.style.transform = 'translate3d(0, 0, 0) scale(1)';
      flyBackGhost.style.opacity = '1';
      document.body.appendChild(flyBackGhost);
      activeFlyGhost = flyBackGhost;
      modalImg.style.opacity = '0';
      flyBackGhost.dataset.dx = String(dx);
      flyBackGhost.dataset.dy = String(dy);
      flyBackGhost.dataset.scale = String(scale);
    }
  }

  state.selectedId = null;

  const finalizeClose = () => {
    if (seq !== productModalAnimSeq) return;
    clearTimeout(productModalCloseTimer);
    if (modalImg) modalImg.style.opacity = '';
    clearFlyGhost();
    modal.classList.remove('is-closing', 'is-open');
    modal.classList.add('hidden');
    syncBodyScrollLock();
  };

  if (reducedMotion) {
    finalizeClose();
    return;
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (seq !== productModalAnimSeq) return;
      modal.classList.add('is-closing');
      modal.classList.remove('is-open');
      if (flyBackGhost) {
        flyBackGhost.style.transform = `translate3d(${flyBackGhost.dataset.dx}px, ${flyBackGhost.dataset.dy}px, 0) scale(${flyBackGhost.dataset.scale})`;
        flyBackGhost.style.opacity = '0';
      }
      productModalCloseTimer = setTimeout(finalizeClose, 620);
    });
  });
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
      <img ${i === 0 ? `id="modal-main-img" data-sneaker-id="${escapeHtml(p.id)}"` : ''} src="${escapeHtml(src)}" data-lightbox-src="${escapeHtml(src)}" alt="${escapeHtml(p.title)} — фото ${i + 1}" decoding="async" class="aspect-square h-auto w-full cursor-zoom-in object-cover md:object-contain" />
    </div>`).join('')
    : `<div class="modal-gallery-slide"><div class="flex aspect-square h-auto w-full items-center justify-center bg-white/[0.04] font-display text-2xl font-black text-slate-500">DD</div></div>`;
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
  const specItems = [
    p.colorway ? ['Цвет', p.colorway] : null,
    p.material ? ['Материал', p.material] : null,
    p.season ? ['Сезон', p.season] : null,
  ].filter(Boolean);
  const specsHtml = specItems.length
    ? `<div class="no-scrollbar flex items-center gap-2.5 overflow-x-auto whitespace-nowrap rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-[11px] text-slate-300">
        ${specItems.map(([lbl, val], idx) => `${idx > 0 ? '<span class="text-white/20" aria-hidden="true">•</span>' : ''}<span><span class="text-slate-500">${lbl}:</span> <span class="font-semibold text-slate-100">${escapeHtml(val)}</span></span>`).join('')}
      </div>`
    : '';
  const showStatusNote = activeStatus !== 'in_stock' || colors.length >= 2;
  const descLong = Boolean(p.description && p.description.length > 110);
  const descHtml = p.description
    ? `<div>
        <p id="modal-desc-text" class="text-xs leading-relaxed text-slate-300/85 sm:text-[13px] ${descLong ? 'line-clamp-3' : ''}">${escapeHtml(p.description)}</p>
        ${descLong ? `<button id="modal-desc-toggle" type="button" aria-expanded="false" class="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold text-slate-300 transition-colors hover:bg-white/[0.1] hover:text-white">Больше</button>` : ''}
      </div>`
    : '';
  body.innerHTML = `<div class="grid grid-cols-1 gap-3 p-0 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-stretch md:gap-0">
    <div class="relative w-full overflow-hidden rounded-t-2xl md:rounded-l-2xl md:rounded-tr-none bg-black/20 flex items-center">
      ${navControlsHtml}
      <div id="modal-gallery-track" class="modal-gallery-track">${slidesHtml}</div>
      ${thumbsHtml}
    </div>
    <div class="${animate ? 'modal-desc-stagger ' : ''}flex min-w-0 flex-col justify-between gap-4 px-4 pb-4 pt-1 sm:px-5 sm:pb-5 md:p-6 lg:p-7">
      <div class="space-y-4">
        <div>
          <div class="flex flex-wrap items-center justify-between gap-2 pr-9 md:pr-10">
            <span class="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400 md:text-[11px]">${escapeHtml(top)}</span>
            <div class="flex items-center gap-1.5">
              ${p.badge ? renderProductBadgeHtml(p.badge) : ''}
              <span id="modal-status-badge">${renderStatusBadgeHtml(activeStatus, true)}</span>
            </div>
          </div>
          <h3 class="mt-1 font-display text-xl font-black leading-tight tracking-tight text-white sm:text-2xl">${escapeHtml(main)}</h3>
          <div class="mt-2.5 flex flex-wrap items-baseline gap-2.5">
            <span class="font-display text-xl font-black text-white sm:text-2xl">${formatPrice(p.price)}</span>
            ${pct > 0 && p.oldPrice ? `<span class="text-xs font-semibold text-slate-500 line-through sm:text-sm">${formatPrice(p.oldPrice)}</span>` : ''}
            ${pct > 0 ? `<span class="rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span>` : ''}
          </div>
          <p id="modal-status-note" class="${showStatusNote ? '' : 'hidden '}mt-1.5 text-[11px] leading-snug md:text-xs ${statusNoteClass(activeStatus)}">${escapeHtml(statusNoteText(activeStatus, colors.length >= 2 ? activeColor : ''))}</p>
        </div>
        ${descHtml}
        ${specsHtml}
        ${colorPickerHtml}
        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <div class="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400 md:text-[11px]">${isSneakers ? 'Размер (EU)' : 'Размер'}</div>
            ${isSneakers ? `<button id="toggle-size-guide" type="button" aria-expanded="false" class="rounded-lg bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold text-slate-400 transition-colors hover:bg-white/[0.09] hover:text-white">Таблица размеров</button>` : ''}
          </div>
          <div class="flex flex-wrap gap-2">${p.sizes.map((s) => `<button type="button" data-size="${escapeHtml(s)}" class="btn-dynamic ${String(s) === String(state.selectedSize) ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-white/[0.04] text-slate-100 border-white/10 hover:border-white/25 hover:bg-white/[0.08]'} min-w-[44px] rounded-xl border px-3 py-2 text-xs font-extrabold md:text-sm">${escapeHtml(s)}</button>`).join('')}</div>
          ${isSneakers ? `<div id="size-guide-panel" class="hidden mt-2.5 overflow-hidden rounded-xl border border-white/10 bg-black/35 p-2.5 text-[11px]">
            <div class="grid grid-cols-5 gap-1.5 text-center">${SIZE_GUIDE.map(([eu, cm]) => `<div class="rounded-lg border border-white/10 bg-[#1d1a16]/80 px-1.5 py-1"><div class="font-bold text-primary">${eu} EU</div><div class="text-muted-foreground">${cm} см</div></div>`).join('')}</div>
          </div>` : ''}
        </div>
      </div>

      <div class="space-y-3 border-t border-white/[0.08] pt-4">
        <div class="flex items-center gap-2">
          <button id="modal-add-btn" type="button" ${activeInStock ? '' : 'disabled'} class="btn-dynamic btn-shine flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-xl ${activeInStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-70'} px-4 text-xs font-extrabold uppercase tracking-wider sm:text-[13px]">${activeInStock ? (activeStatus === 'preorder' ? 'Заказать' : 'В корзину') : 'Нет в наличии'}</button>
          <button id="modal-ask-chat-btn" type="button" class="btn-dynamic flex h-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] px-3.5 text-xs font-bold text-slate-200 hover:bg-white/[0.12] hover:text-white">Вопрос</button>
          <button type="button" data-fav-id="${escapeHtml(p.id)}" aria-label="В избранное" aria-pressed="${dayzFavorites.has(p.id)}" title="Избранное" class="btn-dynamic flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-slate-200 hover:bg-white/[0.12] hover:text-white">
            <svg class="h-4 w-4 ${dayzFavorites.has(p.id) ? 'text-rose-500' : ''}" viewBox="0 0 24 24" fill="${dayzFavorites.has(p.id) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>
          </button>
          <button id="modal-share-btn" type="button" aria-label="Поделиться товаром" title="Поделиться" class="btn-dynamic flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-slate-200 hover:bg-white/[0.12] hover:text-white">
            <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" /></svg>
          </button>
        </div>
        ${reviews.length ? `<div class="border-t border-white/[0.07] pt-3"><h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Отзывы о модели (${reviews.length})</h4><div class="space-y-2 max-h-32 overflow-y-auto pr-1">${reviews.map((r) => `<div class="rounded-xl bg-black/30 p-2.5 text-xs"><div class="flex justify-between font-bold text-foreground"><span>${escapeHtml(r.author)}</span><span>${'★'.repeat(r.rating)}</span></div><p class="mt-1 text-secondary-foreground">${escapeHtml(r.text)}</p></div>`).join('')}</div></div>` : ''}
      </div>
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
      statusNote.className = `mt-1.5 text-[11px] leading-snug md:text-xs ${cSt === 'preorder' ? 'text-amber-300/90' : (cSt === 'out_of_stock' ? 'text-rose-300/90' : 'text-emerald-300/90')}`;
      statusNote.textContent = cSt === 'preorder'
        ? `Цвет «${picked}» привезём для вас под заказ.`
        : (cSt === 'out_of_stock'
          ? `Цвет «${picked}» временно отсутствует — выберите другой доступный цвет или уточните в чате.`
          : `Цвет «${picked}» в наличии — можно заказать сразу.`);
    }
    const addBtn = $('modal-add-btn');
    if (addBtn) {
      addBtn.disabled = !cInStock;
      addBtn.className = `btn-dynamic btn-shine flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-xl ${cInStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-70'} px-4 text-xs font-extrabold uppercase tracking-wider sm:text-[13px]`;
      addBtn.textContent = cInStock ? (cSt === 'preorder' ? 'Заказать' : 'В корзину') : 'Нет в наличии';
    }
    if (p.images && p.images.length > 1) {
      const mappedUrl = p.colorImages && p.colorImages[picked];
      let targetIdx = mappedUrl ? p.images.indexOf(mappedUrl) : -1;
      if (targetIdx === -1) {
        const cIdx = (p.colors || []).indexOf(picked);
        if (cIdx >= 0 && cIdx < p.images.length) targetIdx = cIdx;
      }
      if (targetIdx >= 0 && targetIdx !== state.selectedImageIdx) {
        scrollModalGalleryTo(targetIdx, true);
      }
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
      const expanded = !descEl.classList.toggle('line-clamp-3');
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
  if (e.target.closest('#modal-share-btn')) {
    tgMiniApp.shareProduct(p);
    return;
  }
  if (e.target.closest('#modal-ask-chat-btn')) {
    const prodLabel = formatProductDisplayName(p);
    const colorPart = state.selectedColor ? `, цвет ${state.selectedColor}` : '';
    closeProductModal();
    openChatModal('Вопрос по товару', `Здравствуйте! Подскажите по товару: ${prodLabel} (размер ${formatSizeLabel(state.selectedSize, p.category)}${colorPart})`);
    return;
  }
  const modalAddBtn = e.target.closest('#modal-add-btn');
  if (modalAddBtn) {
    const activeSt = state.selectedColor ? getColorStatus(p, state.selectedColor) : p.availabilityStatus;
    if (activeSt !== 'out_of_stock' && p.inStock) {
      if (addToCart(p.id, state.selectedSize, state.selectedColor, modalAddBtn)) {
        setTimeout(() => closeProductModal(), 360);
      }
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
    switchPageTab('catalog', 'catalog');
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
      ? `<div class="flex h-full flex-col items-center justify-center gap-3 text-center"><div class="h-8 w-8 animate-spin rounded-full border-2 border-white/15 border-t-white"></div><p class="text-xs font-semibold text-slate-400">Загрузка товаров корзины...</p></div>`
      : `<div class="flex h-full flex-col items-center justify-center px-4 text-center">
          <div class="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-slate-300 shadow-inner">
            <svg class="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" /></svg>
          </div>
          <p class="font-display text-base font-black uppercase tracking-tight text-white">Корзина пуста</p>
          <p class="mt-1.5 max-w-[230px] text-xs leading-relaxed text-slate-400">Добавьте понравившиеся модели из коллекции, чтобы оформить заказ.</p>
          <button id="cart-go-catalog" type="button" class="btn-dynamic btn-shine mt-5 rounded-xl bg-primary px-6 py-2.5 text-xs font-extrabold uppercase tracking-wider text-primary-foreground hover:bg-primary-hover">Перейти к коллекции</button>
        </div>`;
    body.innerHTML = emptyMsg;
    footer.innerHTML = '';
    return;
  }

  let total = 0;
  body.innerHTML = `<div class="space-y-3">${resolvedItems.map(({ item, idx, product: p }) => {
    total += p.price * item.qty;
    const isUpdated = animMeta && animMeta.idx === idx;
    const qtyAnim = isUpdated ? (animMeta.delta > 0 ? ' qty-bump-up' : ' qty-bump-down') : '';
    const displayName = formatProductDisplayName(p);
    return `<div data-cart-row="${idx}" class="cart-row-item${isUpdated ? ' cart-row-flash' : ''} flex gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 transition-colors hover:border-white/[0.14]">
      ${p.image ? `<img src="${escapeHtml(p.image)}" data-sneaker-id="${escapeHtml(p.id)}" alt="${escapeHtml(displayName)}" decoding="async" class="h-18 w-18 h-[72px] w-[72px] shrink-0 rounded-xl border border-white/10 bg-black/30 object-cover sm:h-20 sm:w-20" />` : `<div class="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] font-display text-xs font-black text-slate-400 sm:h-20 sm:w-20">DD</div>`}
      <div class="flex flex-1 flex-col justify-between min-w-0">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0"><p class="truncate text-[13px] font-bold text-white">${escapeHtml(displayName)}</p><p class="mt-0.5 text-[11px] text-slate-400">${item.color ? `${escapeHtml(item.color)} • ` : ''}${escapeHtml(formatSizeLabel(item.size, p.category))}</p></div>
          <button type="button" data-remove-idx="${idx}" aria-label="Удалить" class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/[0.08] hover:text-white">✕</button>
        </div>
        <div class="flex items-center justify-between pt-2">
          <div class="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/45 p-0.5 shadow-inner">
            <button type="button" data-qty-idx="${idx}" data-delta="-1" aria-label="${item.qty <= 1 ? 'Удалить из корзины' : 'Уменьшить количество'}" class="cart-qty-btn flex h-7 w-7 items-center justify-center rounded-full transition-all active:scale-90 ${item.qty <= 1 ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25' : 'bg-white/[0.08] text-slate-200 hover:bg-white/[0.18] hover:text-white'}">${item.qty <= 1 ? '<svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>' : '<span class="text-sm font-bold leading-none">−</span>'}</button>
            <span class="cart-qty-val min-w-[22px] text-center font-display text-xs font-black tabular-nums text-white${qtyAnim}">${item.qty}</span>
            <button type="button" data-qty-idx="${idx}" data-delta="1" aria-label="Увеличить количество" class="cart-qty-btn flex h-7 w-7 items-center justify-center rounded-full bg-white text-black shadow-sm transition-all hover:bg-slate-200 active:scale-90"><span class="text-sm font-black leading-none">+</span></button>
          </div>
          <span class="font-display text-sm font-black text-white${isUpdated ? ' price-pulse' : ''}">${formatPrice(p.price * item.qty)}</span>
        </div>
      </div>
    </div>`;
  }).join('')}</div>`;

  footer.innerHTML = `<div class="mb-3 flex items-baseline justify-between">
    <span class="text-xs font-semibold uppercase tracking-wider text-slate-400">Итого</span>
    <span class="font-display text-lg font-black text-white${animMeta ? ' price-pulse' : ''}">${formatPrice(total)}</span>
  </div>
  <button id="checkout-btn" type="button" class="btn-dynamic btn-shine w-full rounded-xl bg-primary px-5 py-3.5 text-sm font-extrabold text-primary-foreground hover:bg-primary-hover">Перейти к оплате</button>
  <button id="clear-cart-btn" type="button" class="btn-dynamic mt-2 w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2 text-xs font-bold text-slate-400 transition-colors hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-200">Очистить корзину</button>
  <p class="mt-2.5 text-center text-[10px] text-slate-500">Uzcard / Humo • Visa • Наличными при получении</p>`;
}

// Подсчёт суммы заказа и управление окном оформления
const cartSubtotal = () => state.cart.reduce((sum, item) => { const p = findProduct(item.productId) || item.customProduct; return sum + (p ? p.price * item.qty : 0); }, 0);
function openCheckoutModal() {
  if (!state.cart.length) return showToast('Сначала добавьте товары в корзину');
  if (!state.checkoutForm.name && state.user?.name) state.checkoutForm.name = state.user.name;
  if (!state.checkoutForm.phone && state.user?.phone) state.checkoutForm.phone = state.user.phone;
  state.checkoutSuccess = null;
  renderCheckoutModal();
  setModalOpen('checkout-modal', true);
  if (!paymentSettingsLoaded) {
    fetchPaymentSettings().then(() => {
      if (!$('checkout-modal')?.classList.contains('hidden')) renderCheckoutModal();
    });
  }
  if (typeof fetchClubProfile === 'function') {
    fetchClubProfile().then(() => {
      if (!$('checkout-modal')?.classList.contains('hidden')) renderCheckoutModal();
    });
  }
}
const closeCheckoutModal = () => setModalOpen('checkout-modal', false);

// Блок реквизитов для перевода (Uzcard / Humo, Visa) и загрузки чека
function renderPaymentDetailsHtml() {
  if (state.paymentMethod === 'cash') {
    return `<p class="mt-2.5 rounded-xl border border-border bg-background px-3 py-2.5 text-xs text-secondary-foreground">Оплата курьеру при получении — наличными или картой.</p>`;
  }

  const isVisa = state.paymentMethod === 'visa';
  const cardNumber = isVisa ? paymentSettings.visaCard : paymentSettings.uzcardCard;
  const cardLabel = isVisa ? 'Visa' : 'Uzcard / Humo';
  const holder = paymentSettings.cardHolder || 'OSKAR KOZEVNIKOV';
  const note = paymentSettings.bankNote || 'Проверка платежа обычно занимает до 30 минут.';

  return `<div class="mt-2.5 space-y-2.5 rounded-2xl border border-white/10 bg-black/30 p-3.5 text-xs">
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Карта для перевода • ${escapeHtml(cardLabel)}</span>
        <p class="mt-1 font-mono text-sm font-black tracking-wider text-white select-all">${escapeHtml(cardNumber)}</p>
        <p class="mt-0.5 text-[11px] font-semibold text-slate-300">Получатель: <span class="text-white">${escapeHtml(holder)}</span></p>
      </div>
      <button type="button" data-copy-card="${escapeHtml(cardNumber)}" class="btn-dynamic shrink-0 rounded-xl border border-white/15 bg-white/[0.08] px-3 py-2 text-[11px] font-bold text-white hover:bg-white/[0.15]">Копировать</button>
    </div>

    <div class="border-t border-white/[0.08] pt-2.5">
      <span class="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Чек / скриншот перевода</span>
      ${state.checkoutReceiptUrl
        ? `<div class="flex items-center gap-2.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-2">
            <button type="button" data-lightbox-src="${escapeHtml(state.checkoutReceiptUrl)}" class="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black/40">
              <img src="${escapeHtml(state.checkoutReceiptUrl)}" alt="Чек" class="h-full w-full object-cover" />
            </button>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[11px] font-bold text-emerald-200">Чек прикреплён</p>
              <p class="truncate text-[10px] text-slate-400">${escapeHtml(state.checkoutReceiptName || 'Изображение чека')}</p>
            </div>
            <button type="button" id="co-receipt-clear" class="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-white/20">✕</button>
          </div>`
        : `<label for="co-receipt-input" class="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[0.03] px-3 py-3 text-center text-xs font-semibold text-slate-200 transition-colors hover:border-white/40 hover:bg-white/[0.06]">
            <svg class="h-4 w-4 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1M12 12V4m0 0l-3.5 3.5M12 4l3.5 3.5"/></svg>
            <span>${state.checkoutReceiptUploading ? 'Загрузка чека...' : 'Прикрепить фото / скриншот чека'}</span>
            <input id="co-receipt-input" type="file" accept="image/*" class="sr-only" ${state.checkoutReceiptUploading ? 'disabled' : ''} />
          </label>`}
      <p class="mt-2 rounded-xl border border-amber-400/20 bg-amber-500/10 px-2.5 py-2 text-[10px] leading-relaxed text-amber-200">
        ⏱ ${escapeHtml(note)}
      </p>
    </div>
  </div>`;
}

// Валидация промокода через сервер (DAYZDROP CLUB) с фолбэком
const INSTAGRAM_DIRECT_URL = 'https://ig.me/m/dayz.drop';

async function validatePromoServer(code, subtotal) {
  const clientId = typeof getClientId === 'function' ? getClientId() : '';
  const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || state.user?.telegramId || '';
  const res = await fetch('/api/club/validate-promo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, subtotal, clientId, telegramId: tgUid ? String(tgUid) : '' }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.valid) throw new Error(data.error || 'Промокод не найден');
  return data;
}

// Отрисовка формы оформления заказа или экрана успешного заказа
function renderCheckoutModal() {
  const body = $('checkout-modal-body');
  if (state.checkoutSuccess) {
    const s = state.checkoutSuccess;
    const isPendingVerify = s.paymentStatus === 'pending_verification' || /ожидает подтвержд/i.test(s.paymentStatusLabel || '');
    const isPendingPay = s.paymentStatus === 'pending_payment' || /ожидает оплаты/i.test(s.paymentStatusLabel || '');
    const deliveryLabel = s.deliveryMethod === 'express' ? 'Экспресс-доставка (до 10 раб. дней)' : 'Обычная доставка (10–18 раб. дней)';
    body.innerHTML = `<div class="py-4 text-center sm:py-6">
      <div class="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"><svg class="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" /></svg></div>
      <p class="mt-4 inline-block rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 font-mono text-xs font-black text-white">${escapeHtml(s.orderId)}</p>
      <h3 class="mt-2 text-xl font-black text-primary sm:text-2xl">Заказ оформлен!</h3>
      <p class="mt-1.5 text-sm text-muted-foreground">Спасибо, ${escapeHtml(s.name)}. Сохраните номер заказа <strong class="font-mono text-foreground">${escapeHtml(s.orderId)}</strong>.</p>
      <div class="mx-auto mt-5 max-w-md space-y-2 rounded-2xl border border-border bg-background p-4 text-left text-xs sm:text-sm">
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Номер заказа:</span><span class="font-mono font-black text-foreground text-right">${escapeHtml(s.orderId)}</span></div>
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Доставка:</span><span class="font-semibold text-foreground text-right">${escapeHtml(deliveryLabel)}</span></div>
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Способ оплаты:</span><span class="font-bold text-foreground text-right">${escapeHtml(s.methodTitle)}</span></div>
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Статус оплаты:</span><span class="font-bold text-primary text-right">${escapeHtml(s.paymentStatusLabel || s.paymentStatus)}</span></div>
        <div class="flex justify-between gap-3"><span class="text-muted-foreground">Адрес доставки:</span><span class="font-semibold text-foreground text-right">${escapeHtml(s.address)}</span></div>
        ${Number(s.bonusUsed) > 0 ? `<div class="flex justify-between gap-3"><span class="text-muted-foreground">Списано бонусов:</span><span class="font-bold text-emerald-300 text-right">−${formatPrice(s.bonusUsed)}</span></div>` : ''}
        <div class="flex justify-between gap-3 border-t border-border pt-2"><span class="font-bold text-foreground">Сумма заказа:</span><span class="font-black text-primary">${formatPrice(s.total)}</span></div>
      </div>
      ${s.deliveryMethod === 'express' ? `<div class="mx-auto mt-3 max-w-md rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-left text-xs text-amber-100">
        <p class="leading-relaxed">Для уточнения стоимости и сроков экспресс-доставки напишите владельцу DayzDrop в Direct Instagram.</p>
        <a href="${INSTAGRAM_DIRECT_URL}" target="_blank" rel="noopener noreferrer" class="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-extrabold text-black hover:bg-slate-200">Написать в Instagram Direct →</a>
      </div>` : ''}
      ${isPendingVerify ? `<p class="mx-auto mt-3 max-w-md rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">⏱ Чек получен! Проверка платежа обычно занимает до 30 минут. После подтверждения вам придёт уведомление.</p>` : ''}
      ${isPendingPay ? `<p class="mx-auto mt-3 max-w-md rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-300">Вы можете прикрепить чек об оплате в любое время в разделе «Мои заказы».</p>` : ''}
      <div class="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <button id="checkout-done-btn" type="button" class="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary-hover">Вернуться к коллекции</button>
      </div>
    </div>`;
    $('checkout-done-btn').addEventListener('click', closeCheckoutModal);
    return;
  }

  const subtotal = cartSubtotal();
  const discount = state.promoDiscountAmount > 0
    ? Math.min(subtotal, Math.round(state.promoDiscountAmount))
    : Math.round(subtotal * state.promoDiscount);
  const afterPromo = Math.max(0, subtotal - discount);
  const availableBonus = Math.max(0, Math.floor(Number(state.clubProfile?.wallet?.balance) || 0));
  const maxUsableBonus = Math.min(availableBonus, afterPromo);
  if (state.bonusUsed > maxUsableBonus) state.bonusUsed = maxUsableBonus;
  const bonusUsed = Math.max(0, Math.floor(Number(state.bonusUsed) || 0));
  const total = Math.max(0, afterPromo - bonusUsed);
  const totalQty = state.cart.reduce((s, i) => s + i.qty, 0);
  const isCash = state.paymentMethod === 'cash';
  const isExpress = state.deliveryMethod === 'express';

  body.innerHTML = `<form id="checkout-form" class="space-y-4">
    <div class="rounded-xl border border-border bg-background px-3.5 py-3">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-semibold text-muted-foreground">Заказ (${totalQty} шт.)</span>
        <div class="flex items-baseline gap-2">
          ${(discount + bonusUsed) > 0 ? `<span class="text-xs text-muted-foreground line-through">${formatPrice(subtotal)}</span>` : ''}
          <span class="text-base font-black text-primary">${formatPrice(total)}</span>
        </div>
      </div>
      <details class="mt-2"${discount > 0 || state.promoCode ? ' open' : ''}>
        <summary class="cursor-pointer select-none text-xs font-medium text-slate-400 hover:text-slate-200">${discount > 0 ? `Промокод ${escapeHtml(state.promoCode)} (−${formatPrice(discount)})` : 'Есть промокод?'}</summary>
        <div class="mt-2 flex gap-2">
          <input id="promo-input" name="promo" type="text" value="${escapeHtml(state.promoCode)}" placeholder="Введите промокод" class="min-w-0 flex-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs uppercase focus:border-primary focus:outline-none" />
          <button id="apply-promo-btn" type="button" class="btn-dynamic shrink-0 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-primary">ОК</button>
          ${discount > 0 ? `<button id="clear-promo-btn" type="button" aria-label="Убрать промокод" class="btn-dynamic shrink-0 rounded-xl border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-muted-foreground hover:border-primary hover:text-foreground">✕</button>` : ''}
        </div>
      </details>
      ${availableBonus > 0 ? `<div class="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5">
        <div class="min-w-0">
          <p class="text-[11px] font-bold text-amber-200">DAYZDROP CLUB • ${PRICE_FMT.format(availableBonus)} бонусов</p>
          <p class="text-[10px] text-slate-400">${bonusUsed > 0 ? `Будет списано −${formatPrice(bonusUsed)}` : `Можно списать до ${formatPrice(maxUsableBonus)}`}</p>
        </div>
        <button id="toggle-bonus-btn" type="button" class="btn-dynamic shrink-0 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition-colors ${bonusUsed > 0 ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' : 'border-white/15 bg-white/[0.06] text-white hover:bg-white/[0.12]'}">${bonusUsed > 0 ? 'Отменить' : 'Списать'}</button>
      </div>` : ''}
    </div>

    <!-- Способ доставки -->
    <div class="space-y-2">
      <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Способ доставки</p>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" data-delivery-method="standard" aria-pressed="${!isExpress}" class="btn-dynamic rounded-xl border p-3 text-left transition-all ${!isExpress ? 'border-primary bg-white/[0.08] ring-1 ring-primary' : 'border-white/10 bg-black/25 hover:border-white/25'}">
          <span class="block text-xs font-extrabold text-white">Обычная доставка</span>
          <span class="mt-0.5 block text-[10px] text-slate-400">~10–18 рабочих дней</span>
          <span class="mt-1 inline-block rounded-full bg-white/[0.07] px-2 py-0.5 text-[9px] font-semibold text-slate-300">Стандарт</span>
        </button>
        <button type="button" data-delivery-method="express" aria-pressed="${isExpress}" class="btn-dynamic rounded-xl border p-3 text-left transition-all ${isExpress ? 'border-amber-300/70 bg-amber-500/10 ring-1 ring-amber-300/50' : 'border-white/10 bg-black/25 hover:border-white/25'}">
          <span class="block text-xs font-extrabold text-white">Экспресс-доставка</span>
          <span class="mt-0.5 block text-[10px] text-slate-400">До 10 рабочих дней</span>
          <span class="mt-1 inline-block rounded-full bg-amber-400/15 px-2 py-0.5 text-[9px] font-semibold text-amber-200">Ускоренная</span>
        </button>
      </div>
      ${isExpress ? `<div class="rounded-2xl border border-amber-400/25 bg-amber-500/[0.08] p-3.5 text-xs space-y-2.5">
        <p class="leading-relaxed text-amber-100">Хотите получить заказ быстрее? Экспресс-доставка доступна по индивидуальному запросу. Напишите владельцу DayzDrop в Direct Instagram, чтобы обсудить стоимость, сроки и все детали.</p>
        <a href="${INSTAGRAM_DIRECT_URL}" target="_blank" rel="noopener noreferrer" class="btn-dynamic inline-flex items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-[11px] font-extrabold text-black transition-colors hover:bg-slate-200">
          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.16c3.2 0 3.58.01 4.85.07 3.25.15 4.77 1.69 4.92 4.92.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.15 3.23-1.66 4.77-4.92 4.92-1.27.06-1.64.07-4.85.07s-3.58-.01-4.85-.07c-3.26-.15-4.77-1.7-4.92-4.92C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85C2.38 3.92 3.9 2.38 7.15 2.23 8.42 2.17 8.8 2.16 12 2.16zM12 0C8.74 0 8.33.01 7.05.07 2.7.27.27 2.69.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.2 4.36 2.62 6.78 6.98 6.98C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c4.35-.2 6.78-2.62 6.98-6.98.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.2-4.35-2.62-6.78-6.98-6.98C15.67.01 15.26 0 12 0zm0 5.84A6.16 6.16 0 1 0 18.16 12 6.16 6.16 0 0 0 12 5.84zM12 16a4 4 0 1 1 4-4 4 4 0 0 1-4 4zm6.4-11.85a1.44 1.44 0 1 0 1.44 1.44 1.44 1.44 0 0 0-1.44-1.44z"/></svg>
          <span>Написать в Instagram Direct</span>
        </a>
      </div>` : ''}
    </div>

    <div class="space-y-2.5">
      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <input id="co-name" name="name" type="text" required maxlength="60" autocomplete="name" aria-label="Имя" value="${escapeHtml(state.checkoutForm.name)}" placeholder="Имя" class="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-primary focus:bg-card focus:outline-none" />
        <div class="relative flex gap-1.5">
          <input id="co-phone" name="phone" type="tel" inputmode="tel" required maxlength="25" autocomplete="tel" aria-label="Телефон" value="${escapeHtml(state.checkoutForm.phone)}" placeholder="+998 90 123 45 67" class="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-primary focus:bg-card focus:outline-none" />
          ${tgMiniApp.canRequestContact() ? `<button id="co-tg-contact-btn" type="button" title="Вставить номер из Telegram" class="btn-dynamic shrink-0 rounded-xl border border-sky-400/35 bg-sky-500/15 px-2.5 py-2 text-[11px] font-bold text-sky-300 hover:bg-sky-500/25">📱 Из TG</button>` : ''}
        </div>
      </div>
      <input id="co-address" name="address" type="text" required maxlength="140" autocomplete="street-address" aria-label="Город и адрес доставки" value="${escapeHtml(state.checkoutForm.address)}" placeholder="Город и адрес доставки" class="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-primary focus:bg-card focus:outline-none" />
    </div>

    <div>
      <div class="grid grid-cols-3 gap-2">${PAYMENT_METHODS.map((m) => {
        const active = m.id === state.paymentMethod;
        return `<button type="button" data-pay-method="${m.id}" aria-pressed="${active}" class="btn-dynamic ${active ? 'border-primary bg-muted/70 text-primary ring-1 ring-primary' : 'border-border bg-card text-secondary-foreground hover:border-border-strong'} rounded-xl border px-2.5 py-2.5 text-center text-[11px] font-bold sm:text-xs">${m.short || m.title}</button>`;
      }).join('')}</div>
      ${renderPaymentDetailsHtml()}
    </div>

    <label class="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-[11px] leading-snug text-slate-300">
      <input id="co-legal-consent" type="checkbox" ${state.checkoutLegalAccepted ? 'checked' : ''} required class="mt-0.5 h-4 w-4 shrink-0 rounded border-white/25 bg-black/40 accent-white" />
      <span>Я согласен(на) с <button type="button" data-legal-tab="offer" class="font-semibold text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">Публичной офертой</button>, <button type="button" data-legal-tab="privacy" class="font-semibold text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">Политикой конфиденциальности</button> и <button type="button" data-legal-tab="delivery" class="font-semibold text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">условиями доставки и возврата</button>.</span>
    </label>

    <button type="submit" ${state.checkoutReceiptUploading ? 'disabled' : ''} class="btn-dynamic btn-shine w-full rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground hover:bg-primary-hover disabled:opacity-60">${isCash ? `Подтвердить заказ • ${formatPrice(total)}` : (state.checkoutReceiptUrl ? `Я оплатил • ${formatPrice(total)}` : `Оформить заказ • ${formatPrice(total)}`)}</button>
  </form>`;

  ['name', 'phone', 'address'].forEach((f) => $('co-' + f)?.addEventListener('input', (e) => { state.checkoutForm[f] = e.target.value; }));
  $('co-legal-consent')?.addEventListener('change', (e) => { state.checkoutLegalAccepted = Boolean(e.target.checked); });
  $('co-tg-contact-btn')?.addEventListener('click', () => {
    tgMiniApp.requestPhoneContact((phone) => {
      state.checkoutForm.phone = phone;
      if ($('co-phone')) $('co-phone').value = phone;
      if ($('pay-wallet-phone') && !$('pay-wallet-phone').value) $('pay-wallet-phone').value = phone;
      if (state.user) { state.user.phone = phone; saveStored(STORAGE_KEYS.user, state.user); }
      showToast('Номер из Telegram подставлен');
    });
  });
  body.querySelectorAll('[data-delivery-method]').forEach((btn) => btn.addEventListener('click', () => {
    state.deliveryMethod = btn.dataset.deliveryMethod === 'express' ? 'express' : 'standard';
    renderCheckoutModal();
  }));
  body.querySelectorAll('[data-pay-method]').forEach((btn) => btn.addEventListener('click', () => { state.paymentMethod = btn.dataset.payMethod; renderCheckoutModal(); }));
  $('toggle-bonus-btn')?.addEventListener('click', () => {
    state.bonusUsed = state.bonusUsed > 0 ? 0 : maxUsableBonus;
    renderCheckoutModal();
  });
  $('promo-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('apply-promo-btn')?.click();
    }
  });
  $('apply-promo-btn')?.addEventListener('click', async () => {
    const code = $('promo-input').value.trim().toUpperCase();
    if (!code) {
      state.promoCode = ''; state.promoDiscount = 0; state.promoDiscountAmount = 0; state.promoLabel = '';
      renderCheckoutModal();
      return;
    }
    const btn = $('apply-promo-btn');
    if (btn) { btn.disabled = true; btn.textContent = '...'; }
    try {
      const res = await validatePromoServer(code, subtotal);
      state.promoCode = res.code || code;
      state.promoDiscountAmount = Number(res.discountAmount) || 0;
      state.promoDiscount = res.discountType === 'percent' ? (Number(res.discountValue) || 0) / 100 : 0;
      state.promoLabel = res.discountType === 'percent' ? `-${res.discountValue}%` : `-${formatPrice(state.promoDiscountAmount)}`;
      showToast(`Промокод ${state.promoCode} применён: −${formatPrice(state.promoDiscountAmount)}`);
    } catch (err) {
      state.promoCode = code; state.promoDiscount = 0; state.promoDiscountAmount = 0; state.promoLabel = '';
      showToast(err.message || 'Промокод не найден');
    } finally {
      renderCheckoutModal();
    }
  });
  $('clear-promo-btn')?.addEventListener('click', () => {
    state.promoCode = ''; state.promoDiscount = 0; state.promoDiscountAmount = 0; state.promoLabel = '';
    renderCheckoutModal();
    showToast('Промокод удалён');
  });
  body.querySelectorAll('[data-copy-card]').forEach((btn) => btn.addEventListener('click', async () => {
    const val = btn.dataset.copyCard || '';
    try {
      await navigator.clipboard.writeText(val);
      showToast('Номер карты скопирован');
    } catch {
      showToast(val);
    }
  }));
  $('co-receipt-clear')?.addEventListener('click', () => {
    state.checkoutReceiptUrl = '';
    state.checkoutReceiptName = '';
    renderCheckoutModal();
  });
  $('co-receipt-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.checkoutReceiptUploading = true;
    renderCheckoutModal();
    try {
      const url = await uploadClientPhotoToSupabase(file, 'receipts');
      state.checkoutReceiptUrl = url;
      state.checkoutReceiptName = file.name || 'Чек оплаты';
      showToast('Чек успешно прикреплён');
    } catch (err) {
      showToast(err.message || 'Не удалось загрузить чек');
    } finally {
      state.checkoutReceiptUploading = false;
      renderCheckoutModal();
    }
  });
  $('checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const customerName = $('co-name').value.trim();
    const customerPhone = $('co-phone').value.trim();
    const customerAddress = $('co-address').value.trim();
    if (!customerName || !customerAddress) return showToast('Заполните имя и адрес доставки');
    if (customerPhone.replace(/\D/g, '').length < 7) return showToast('Введите корректный номер телефона');
    if (!$('co-legal-consent')?.checked) return showToast('Подтвердите согласие с офертой и политикой конфиденциальности');
    if (state.checkoutReceiptUploading) return showToast('Дождитесь завершения загрузки чека');

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const origText = submitBtn ? submitBtn.textContent : '';
    const orderItems = state.cart.map((c) => {
      const p = findProduct(c.productId) || c.customProduct;
      return { productId: c.productId, title: p ? formatProductDisplayName(p) : c.productId, brand: p ? p.brand : '', size: c.size, color: c.color || '', image: p ? p.image : '', qty: c.qty, price: p ? p.price : 0 };
    });
    const method = PAYMENT_METHODS.find((m) => m.id === state.paymentMethod);
    const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || state.user?.telegramId || '';
    let orderId = '';
    let paymentStatus = state.paymentMethod === 'cash' ? 'cash_on_delivery' : (state.checkoutReceiptUrl ? 'pending_verification' : 'pending_payment');
    let paymentStatusLabel = state.paymentMethod === 'cash' ? 'Оплата при получении' : (state.checkoutReceiptUrl ? 'Ожидает подтверждения' : 'Ожидает оплаты');
    let finalTotal = total;
    let finalBonusUsed = bonusUsed;
    let createdAt = new Date().toISOString();
    const receiptUrl = state.paymentMethod === 'cash' ? '' : (state.checkoutReceiptUrl || '');
    const selectedDelivery = state.deliveryMethod === 'express' ? 'express' : 'standard';
    try {
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Оформление...'; }
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customerName,
          phone: customerPhone,
          address: customerAddress,
          clientId: typeof getClientId === 'function' ? getClientId() : '',
          telegramId: tgUid ? String(tgUid) : '',
          telegramUsername: state.user?.telegramUsername || '',
          items: orderItems,
          subtotal,
          discount,
          bonusUsed,
          total,
          promoCode: state.promoCode || '',
          deliveryMethod: selectedDelivery,
          paymentMethod: state.paymentMethod,
          receiptUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Не удалось оформить заказ');
      orderId = data.orderId || 'DD-00001';
      paymentStatus = data.paymentStatus || paymentStatus;
      paymentStatusLabel = data.paymentStatusLabel || paymentStatusLabel;
      createdAt = data.createdAt || createdAt;
      if (typeof data.total === 'number' && Number.isFinite(data.total)) finalTotal = data.total;
      if (typeof data.bonusUsed === 'number' && Number.isFinite(data.bonusUsed)) finalBonusUsed = data.bonusUsed;
    } catch (err) {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origText; }
      return showToast(err.message || 'Ошибка при сохранении заказа');
    }
    if (!state.user || !state.user.phone || !state.user.name) {
      state.user = { ...(state.user || {}), name: customerName, phone: customerPhone };
      saveStored(STORAGE_KEYS.user, state.user);
      if ($('auth-btn-label')) $('auth-btn-label').textContent = state.user.telegramUsername ? `@${state.user.telegramUsername}` : customerName;
    }
    dayzOrders.saveLocalOrder({
      id: orderId,
      customerName,
      customerPhone,
      deliveryAddress: customerAddress,
      deliveryMethod: selectedDelivery,
      items: orderItems,
      subtotal,
      discount,
      bonusUsed: finalBonusUsed,
      total: finalTotal,
      promoCode: state.promoCode || '',
      paymentMethod: state.paymentMethod,
      paymentStatus,
      paymentStatusLabel,
      receiptUrl,
      orderStatus: 'new',
      createdAt,
    });
    tgMiniApp.haptic('notification', 'success');
    state.checkoutSuccess = {
      orderId, name: customerName, phone: customerPhone, address: customerAddress,
      deliveryMethod: selectedDelivery, bonusUsed: finalBonusUsed,
      methodTitle: method ? method.title : 'Перевод на карту', paymentStatus, paymentStatusLabel, total: finalTotal,
    };
    state.cart = []; state.promoCode = ''; state.promoDiscount = 0; state.promoDiscountAmount = 0; state.promoLabel = ''; state.bonusUsed = 0;
    state.deliveryMethod = 'standard'; state.checkoutForm = { name: '', phone: '', address: '' };
    state.checkoutReceiptUrl = ''; state.checkoutReceiptName = ''; state.checkoutReceiptUploading = false;
    saveStored(STORAGE_KEYS.cart, state.cart);
    if (typeof fetchClubProfile === 'function') fetchClubProfile();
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
    ${(r.photoUrl || r.proofUrl) ? `<div class="mt-3 grid ${r.photoUrl && r.proofUrl ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
      ${r.photoUrl ? `<button type="button" data-lightbox-src="${escapeHtml(r.photoUrl)}" class="group relative block w-full overflow-hidden rounded-xl border border-white/10 bg-black/30"><img src="${escapeHtml(r.photoUrl)}" alt="Фото товара от покупателя" loading="lazy" decoding="async" class="h-40 w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" /><span class="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-100 backdrop-blur-sm">Фото товара</span></button>` : ''}
      ${r.proofUrl ? `<button type="button" data-lightbox-src="${escapeHtml(r.proofUrl)}" class="group relative block w-full overflow-hidden rounded-xl border border-emerald-400/20 bg-black/30"><img src="${escapeHtml(r.proofUrl)}" alt="Скриншот подтверждения заказа" loading="lazy" decoding="async" class="h-40 w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" /><span class="absolute bottom-1.5 left-1.5 rounded-md bg-emerald-500/80 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-950 backdrop-blur-sm">Скриншот</span></button>` : ''}
    </div>` : ''}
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
    if (p && p.inStock) addToCart(p.id, state.sizeFilter && p.sizes.includes(state.sizeFilter) ? state.sizeFilter : defaultSize(p.sizes), '', addBtn);
  }
});

function renderCatalogGrid() {
  const grid = $('catalog-grid'), countEl = $('catalog-grid-count');
  if (!grid) return;
  const items = getFilteredProducts(true);
  if (countEl) countEl.textContent = !catalogLoaded ? 'Загрузка коллекции...' : `Найдено: ${items.length} ${itemWord(items.length)}`;
  if (!items.length) {
    const isFavEmpty = state.categoryTab === 'favorites' && !state.query && !state.sizeFilter;
    grid.innerHTML = !catalogLoaded
      ? ''
      : `<div class="col-span-full flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#171411]/85 px-6 py-14 text-center backdrop-blur-md">
      <p class="font-display text-base font-extrabold uppercase text-slate-100">${isFavEmpty ? 'В избранном пока пусто' : 'По вашему запросу ничего не найдено'}</p>
      <p class="mt-1 text-xs text-slate-400 sm:text-sm">${isFavEmpty ? 'Нажмите ♥ на карточке любого товара, чтобы сохранить его на потом.' : 'Попробуйте изменить категорию, бренд, размер или сбросить поиск.'}</p>
      <button id="grid-reset-btn" type="button" class="btn-dynamic mt-4 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover">Показать все товары</button>
    </div>`;
    return;
  }
  grid.innerHTML = items.map((p, idx) => {
    const pct = discountPct(p);
    const { top, main } = getProductCardHeadings(p);
    const eager = idx < 4;
    const safeId = escapeHtml(p.id);
    const outColors = getOutOfStockColors(p);
    const liked = dayzFavorites.has(p.id);
    const hasTopLeftBadge = Boolean(p.badge) || p.availabilityStatus !== 'in_stock' || outColors.length > 0 || (p.inStock && pct > 0);
    const revealDelay = (idx % 4) * 85;
    return `<article style="--sr-delay:${revealDelay}ms" class="catalog-card scroll-reveal flex flex-col justify-between bg-transparent">
      <div class="catalog-media-box relative aspect-square w-full overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.03]">
        <button type="button" data-grid-open="${safeId}" class="block h-full w-full text-left">
          ${hasTopLeftBadge ? `<div class="absolute left-2 top-2 z-10 flex flex-col items-start gap-1">
            ${p.badge ? renderProductBadgeHtml(p.badge) : ''}
            ${p.availabilityStatus !== 'in_stock' ? renderStatusBadgeHtml(p.availabilityStatus, true) : ''}
            ${outColors.length ? `<span class="inline-flex items-center rounded-full border border-white/10 bg-black/55 px-2 py-0.5 text-[9px] font-semibold text-rose-200 backdrop-blur-md">Нет: ${escapeHtml(outColors.join(', '))}</span>` : ''}
            ${p.inStock && pct > 0 ? `<span class="rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span>` : ''}
          </div>` : ''}
          <img src="${escapeHtml(p.image)}" data-sneaker-id="${safeId}" alt="${escapeHtml(p.title)}" loading="${eager ? 'eager' : 'lazy'}" fetchpriority="${eager ? 'high' : 'low'}" decoding="async" class="sneaker-cutout-img h-full w-full rounded-2xl object-cover" />
        </button>
        <button type="button" data-fav-id="${safeId}" aria-label="В избранное" aria-pressed="${liked}" class="absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/45 text-slate-100 backdrop-blur-md transition-transform active:scale-90 hover:scale-105">
          <svg class="h-4 w-4 ${liked ? 'text-rose-500' : ''}" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg>
        </button>
      </div>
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
        <div class="flex items-center gap-1.5 sm:gap-2">
          <button type="button" data-grid-open="${safeId}" class="btn-dynamic flex-1 whitespace-nowrap rounded-xl border border-slate-400/25 bg-white/[0.04] px-2 py-2 text-[11px] font-bold text-slate-100 hover:border-slate-200/50 hover:bg-white/[0.1] sm:px-3 sm:py-2.5 sm:text-xs">Подробнее</button>
          <button type="button" data-grid-add="${safeId}" ${p.inStock ? '' : 'disabled'} class="btn-dynamic btn-shine flex-1 whitespace-nowrap rounded-xl ${p.inStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-60'} px-2 py-2 text-[11px] font-bold sm:px-3 sm:py-2.5 sm:text-xs">${p.inStock ? 'В корзину' : 'Нет'}</button>
        </div>
      </div>
    </article>`;
  }).join('');
  observeScrollReveals(grid);
}

let cutoutsLoadPromise = null;
function ensureCutoutsLoaded() {
  if (typeof initTransparentCutouts === 'function') {
    initTransparentCutouts();
    return;
  }
  if (!cutoutsLoadPromise) {
    cutoutsLoadPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'js/cutouts.js';
      s.async = true;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }
  cutoutsLoadPromise.then((ok) => {
    if (ok && state.viewMode === 'orbit' && typeof initTransparentCutouts === 'function') {
      initTransparentCutouts();
    }
  });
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
  else {
    spinShutterApi?.wake();
    ensureCutoutsLoaded();
  }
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
desktopSearchInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') switchPageTab('catalog', 'catalog'); });
$('desktop-search-clear')?.addEventListener('click', () => { handleSearchInput(''); desktopSearchInput?.focus(); });
$('catalog-search-input')?.addEventListener('input', (e) => handleSearchInput(e.target.value));
$('catalog-search-clear')?.addEventListener('click', () => { handleSearchInput(''); $('catalog-search-input')?.focus(); });
const focusCatalogSearch = () => {
  switchPageTab('catalog', 'catalog');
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

  let reviewPhotoUrl = '';
  let reviewPhotoUploading = false;
  const photoInput = $('str-photo-input');
  const photoPreviewWrap = $('str-photo-preview-wrap');
  const photoPreviewImg = $('str-photo-preview-img');
  const photoClearBtn = $('str-photo-clear');
  const photoLabel = $('str-photo-label');

  const clearReviewPhoto = () => {
    reviewPhotoUrl = '';
    if (photoInput) photoInput.value = '';
    if (photoPreviewImg) photoPreviewImg.src = '';
    photoPreviewWrap?.classList.add('hidden');
    if (photoLabel) photoLabel.textContent = 'Прикрепить фото (необязательно)';
  };

  photoInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    reviewPhotoUploading = true;
    if (photoLabel) photoLabel.textContent = 'Загрузка фото...';
    try {
      const url = await uploadClientPhotoToSupabase(file, 'reviews');
      reviewPhotoUrl = url;
      if (photoPreviewImg) photoPreviewImg.src = url;
      photoPreviewWrap?.classList.remove('hidden');
      if (photoLabel) photoLabel.textContent = 'Фото прикреплено';
      showToast('Фото для отзыва загружено');
    } catch (err) {
      clearReviewPhoto();
      showToast(err.message || 'Не удалось загрузить фото');
    } finally {
      reviewPhotoUploading = false;
    }
  });
  photoClearBtn?.addEventListener('click', clearReviewPhoto);

  $('store-review-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (reviewPhotoUploading) return showToast('Дождитесь завершения загрузки фото');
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
      photoUrl: reviewPhotoUrl || '',
    });
    saveStored(STORAGE_KEYS.storeReviews, state.storeReviews);
    e.target.reset();
    clearReviewPhoto();
    if (ratingInput) ratingInput.value = '5';
    paintStars(5);
    syncCounter();
    renderStoreReviews();
    showToast('Отзыв о магазине Dayz Drop добавлен!');
  });
})();

// Coverflow-витрина товаров (Option 1): крупная центральная карточка, затемнённые соседние без наложений
function initSpinShutter() {
  const stage = $('spin-shutter-stage'), ring = $('spin-shutter-ring'), readout = $('shutter-readout'), dotsEl = $('shutter-dots');
  if (!stage || !ring) return;

  let items = [], n = 0, cards = [], stageW = 900, cardW = 280;
  let pos = 0, targetPos = 0, dragging = false, dragStartX = 0, dragStartPos = 0, dragMoved = false, focusedIdx = -1, needsLayout = true;
  let rafId = 0, lastTime = 0;
  const scheduleTick = () => {
    if (!rafId && n > 0 && state.viewMode === 'orbit') {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  function wrapDelta(d) {
    if (n <= 1) return 0;
    let r = ((d % n) + n) % n;
    if (r > n / 2) r -= n;
    return r;
  }

  function renderDots(activeIdx) {
    if (!dotsEl) return;
    if (n <= 1) { dotsEl.innerHTML = ''; return; }
    const maxDots = Math.min(n, 7);
    const activeDot = n <= 7 ? activeIdx : Math.round((activeIdx / (n - 1)) * (maxDots - 1));
    let html = '';
    for (let i = 0; i < maxDots; i++) {
      const act = i === activeDot;
      html += `<span class="h-1.5 rounded-full transition-all duration-300 ${act ? 'w-5 bg-white' : 'w-1.5 bg-white/25'}"></span>`;
    }
    dotsEl.innerHTML = html;
  }

  function updateReadout(idx) {
    if (!n) return;
    const prevIdx = focusedIdx;
    focusedIdx = ((idx % n) + n) % n;
    const p = items[focusedIdx], pct = discountPct(p);
    const { top, main } = getProductCardHeadings(p);
    const outColors = getOutOfStockColors(p);
    $('shutter-meta').innerHTML = `${escapeHtml(top)}${outColors.length ? ` <span class="ml-1.5 inline-flex items-center rounded-full border border-white/10 bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-rose-200">Нет: ${escapeHtml(outColors.join(', '))}</span>` : ''}`;
    $('shutter-title').textContent = main;
    const specsEl = $('shutter-specs');
    if (specsEl) {
      const specsHtml = formatProductSpecsHtml(p);
      specsEl.innerHTML = specsHtml;
      specsEl.classList.toggle('hidden', !specsHtml);
    }
    const statusDotColor = p.availabilityStatus === 'preorder' ? 'bg-amber-400' : (p.availabilityStatus === 'out_of_stock' ? 'bg-rose-400' : 'bg-emerald-400');
    const statusLabel = p.availabilityStatus === 'preorder' ? 'Под заказ' : (p.availabilityStatus === 'out_of_stock' ? 'Нет в наличии' : 'В наличии');
    $('shutter-price').innerHTML = `${pct > 0 && p.oldPrice ? `<div class="flex items-center gap-2"><span class="text-xs font-medium leading-tight text-slate-400 line-through">${formatPrice(p.oldPrice)}</span><span class="rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span></div>` : ''}<span class="text-lg font-black leading-tight text-slate-50">${formatPrice(p.price)}</span><span class="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><span class="h-1.5 w-1.5 rounded-full ${statusDotColor}" aria-hidden="true"></span>${statusLabel}</span>`;
    const addBtn = $('shutter-add-btn');
    if (addBtn) {
      addBtn.disabled = !p.inStock;
      addBtn.classList.toggle('opacity-50', !p.inStock);
      addBtn.classList.toggle('cursor-not-allowed', !p.inStock);
      addBtn.textContent = p.inStock ? 'В корзину' : 'Нет в наличии';
    }
    if (prevIdx >= 0 && prevIdx !== focusedIdx && cards[prevIdx]) cards[prevIdx].classList.remove('is-focused');
    if (cards[focusedIdx]) cards[focusedIdx].classList.add('is-focused');
    renderDots(focusedIdx);
  }

  function focusIndex(idx) {
    if (!n) return;
    const norm = ((idx % n) + n) % n;
    const diff = wrapDelta(norm - targetPos);
    targetPos += diff;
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

  $('shutter-prev-btn')?.addEventListener('click', () => focusIndex(focusedIdx - 1));
  $('shutter-next-btn')?.addEventListener('click', () => focusIndex(focusedIdx + 1));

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
    pos = 0; targetPos = 0; focusedIdx = -1; needsLayout = true;

    const showNav = n > 1;
    $('shutter-prev-btn')?.classList.toggle('hidden', !showNav);
    $('shutter-next-btn')?.classList.toggle('hidden', !showNav);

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
        <img src="${escapeHtml(p.image)}" data-sneaker-id="${escapeHtml(p.id)}" alt="${escapeHtml(p.title)}" decoding="async" draggable="false" class="h-full w-full object-cover pointer-events-none" />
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
    if (n <= 1 || e.target.closest('.shutter-nav-btn')) return;
    dragging = true; dragMoved = false; dragStartX = e.clientX; dragStartPos = targetPos;
    scheduleTick();
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    if (Math.abs(dx) > 6) dragMoved = true;
    targetPos = dragStartPos - dx / Math.max(180, cardW * 0.9);
    scheduleTick();
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    if (n > 1) focusIndex(Math.round(targetPos));
    setTimeout(() => { dragMoved = false; }, 50);
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  let wheelSnap = null;
  stage.addEventListener('wheel', (e) => {
    if (n <= 1 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    targetPos += e.deltaX / Math.max(200, cardW);
    scheduleTick();
    clearTimeout(wheelSnap);
    wheelSnap = setTimeout(() => focusIndex(Math.round(targetPos)), 120);
  }, { passive: false });

  stage.addEventListener('keydown', (e) => {
    if (!n) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); focusIndex(focusedIdx + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); focusIndex(focusedIdx - 1); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProductModal(items[focusedIdx].id, cards[focusedIdx]?.querySelector('img')); }
  });

  $('shutter-open-btn').addEventListener('click', () => { if (items[focusedIdx]) openProductModal(items[focusedIdx].id, cards[focusedIdx]?.querySelector('img')); });
  $('shutter-add-btn').addEventListener('click', (e) => {
    const p = items[focusedIdx];
    if (p) addToCart(p.id, (state.sizeFilter && p.sizes.includes(state.sizeFilter)) ? state.sizeFilter : defaultSize(p.sizes), '', e.currentTarget);
  });

  window.addEventListener('resize', () => { needsLayout = true; scheduleTick(); });
  function tick(now) {
    rafId = 0;
    if (n <= 0 || state.viewMode !== 'orbit') return;
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    const delta = targetPos - pos;
    const moving = dragging || needsLayout || Math.abs(delta) > 0.001;
    if (!moving) return;

    pos = Math.abs(delta) <= 0.001 && !dragging ? targetPos : pos + delta * Math.min(1, dt * 11);
    if (needsLayout) {
      stageW = stage.clientWidth || 900;
      cardW = cards[0]?.offsetWidth || 280;
      needsLayout = false;
    }

    const gap = stageW < 640 ? 18 : 28;
    const sideStep = cardW * 0.89 + gap;
    const farStep = cardW * 1.62 + gap * 1.9;
    const maxVisibleDist = stageW >= 1024 ? 2.4 : 1.6;

    let frontIdx = focusedIdx, minAbs = 999;
    for (let i = 0; i < n; i++) {
      const d = wrapDelta(i - pos);
      const ad = Math.abs(d);
      const sign = d < 0 ? -1 : 1;

      let x;
      if (ad <= 1) x = d * sideStep;
      else x = sign * (sideStep + (ad - 1) * (farStep - sideStep));

      const scale = ad <= 1 ? (1 - ad * 0.22) : Math.max(0.56, 0.78 - (ad - 1) * 0.16);
      const opacity = ad <= 1
        ? (1 - ad * 0.48)
        : (ad <= maxVisibleDist ? Math.max(0, 0.52 - (ad - 1) * 0.36) : 0);

      const card = cards[i];
      card.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0) scale(${scale.toFixed(3)})`;
      card.style.zIndex = String(Math.round((10 - ad) * 10));
      card.style.opacity = opacity.toFixed(3);
      card.style.pointerEvents = opacity > 0.15 ? 'auto' : 'none';
      if (ad < minAbs) { minAbs = ad; frontIdx = i; }
    }
    if (frontIdx !== focusedIdx) updateReadout(frontIdx);
    if (dragging || Math.abs(targetPos - pos) > 0.001) rafId = requestAnimationFrame(tick);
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
    // Измеряем именно строку шапки (без выпадающего меню настроек), с безопасным лимитом
    const innerRow = header.firstElementChild;
    const rawH = innerRow ? innerRow.getBoundingClientRect().height : header.offsetHeight;
    const headerPadTop = parseFloat(getComputedStyle(header).paddingTop) || 0;
    const h = Math.min(130, Math.max(56, Math.round((rawH || 68) + headerPadTop)));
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
  const targets = [$('hero-poster'), $('reviews')].filter(Boolean);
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

// Недавно просмотренные товары (храним до 10 позиций в localStorage)
function loadRecentIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEYS.recent) || '[]');
    return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
  } catch { return []; }
}

function trackRecentlyViewed(productId) {
  const id = String(productId || '').trim();
  if (!id) return;
  const list = [id, ...loadRecentIds().filter((x) => x !== id)].slice(0, 10);
  try { localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(list)); } catch {}
  renderRecentlyViewed();
}

function renderRecentlyViewed() {
  const section = $('recently-viewed');
  const container = $('recently-viewed-list');
  if (!section || !container) return;
  const items = loadRecentIds().map((id) => findProduct(id)).filter(Boolean);
  if (!items.length || (typeof activePageTab !== 'undefined' && activePageTab !== 'catalog')) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');
  container.innerHTML = items.map((p) => {
    const { top, main } = getProductCardHeadings(p);
    return `<button type="button" data-recent-open="${escapeHtml(p.id)}" class="group flex w-36 shrink-0 flex-col rounded-2xl border border-white/[0.07] bg-white/[0.03] p-2 text-left transition-all hover:border-white/20 hover:bg-white/[0.06] sm:w-44">
      <div class="relative aspect-square w-full overflow-hidden rounded-xl bg-black/30">
        <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.title)}" loading="lazy" decoding="async" class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
        ${p.badge ? `<div class="absolute left-1.5 top-1.5">${renderProductBadgeHtml(p.badge)}</div>` : ''}
      </div>
      <p class="mt-2 truncate text-[9px] font-semibold uppercase tracking-wider text-slate-400">${escapeHtml(top)}</p>
      <p class="truncate font-display text-xs font-extrabold uppercase text-slate-100">${escapeHtml(main)}</p>
      <p class="mt-0.5 font-display text-xs font-black text-white">${formatPrice(p.price)}</p>
    </button>`;
  }).join('');
}

$('recently-viewed-list')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-recent-open]');
  if (!btn) return;
  openProductModal(btn.dataset.recentOpen, btn.querySelector('img'));
});

$('clear-recent-btn')?.addEventListener('click', () => {
  try { localStorage.removeItem(STORAGE_KEYS.recent); } catch {}
  renderRecentlyViewed();
  showToast('История просмотров очищена');
});

// DAYZDROP CLUB: загрузка профиля (баланс, история бонусов, доступные и использованные промокоды)
async function fetchClubProfile() {
  const clientId = typeof getClientId === 'function' ? getClientId() : '';
  const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || state.user?.telegramId || '';
  const tgUsername = window.Telegram?.WebApp?.initDataUnsafe?.user?.username || state.user?.telegramUsername || '';
  const customerName = state.user?.name || '';
  if (!clientId && !tgUid) return null;
  try {
    const qs = new URLSearchParams({
      clientId,
      telegramId: tgUid ? String(tgUid) : '',
      telegramUsername: tgUsername || '',
      customerName: customerName || '',
    });
    const res = await fetch(`/api/club/profile?${qs.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    state.clubProfile = data;
    syncClubBadges();
    return data;
  } catch {
    return null;
  }
}

function syncClubBadges() {
  const bal = Math.max(0, Math.floor(Number(state.clubProfile?.wallet?.balance) || 0));
  const promosCount = Array.isArray(state.clubProfile?.availablePromos) ? state.clubProfile.availablePromos.length : 0;
  if ($('settings-club-balance')) $('settings-club-balance').textContent = PRICE_FMT.format(bal);
  if ($('profile-club-balance')) $('profile-club-balance').textContent = `${PRICE_FMT.format(bal)} бонусов`;
  const promoBadge = $('profile-promos-count');
  if (promoBadge) {
    promoBadge.textContent = String(promosCount);
    promoBadge.classList.toggle('hidden', promosCount <= 0);
  }
}

function renderClubBonusesHtml(profile) {
  const w = profile?.wallet || { balance: 0, totalEarned: 0, totalSpent: 0 };
  const txs = Array.isArray(profile?.transactions) ? profile.transactions : [];
  const headerHtml = `<div class="rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.07] to-white/[0.02] p-4 space-y-3">
    <div class="flex items-center justify-between gap-2">
      <span class="text-[10px] font-black uppercase tracking-[0.22em] text-amber-200">DAYZDROP CLUB</span>
      <span class="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[10px] font-bold text-slate-300">1 бонус = 1 сум</span>
    </div>
    <div>
      <p class="text-[11px] text-slate-400">Текущий баланс</p>
      <p class="font-display text-2xl font-black text-white">${PRICE_FMT.format(Math.floor(w.balance || 0))} <span class="text-sm font-bold text-slate-400">бонусов</span></p>
    </div>
    <div class="grid grid-cols-2 gap-2 border-t border-white/[0.07] pt-2.5 text-xs">
      <div>
        <p class="text-[10px] text-slate-400">Начислено всего</p>
        <p class="font-bold text-emerald-300">+${PRICE_FMT.format(Math.floor(w.totalEarned || 0))}</p>
      </div>
      <div>
        <p class="text-[10px] text-slate-400">Использовано</p>
        <p class="font-bold text-slate-200">−${PRICE_FMT.format(Math.floor(w.totalSpent || 0))}</p>
      </div>
    </div>
  </div>`;

  const ref = profile?.referral || { enabled: true, refCode: '', referredBy: '', referrerBonus: 30000, friendBonus: 20000, invitedCount: 0, rewardedCount: 0, earnedTotal: 0 };
  const refUrl = ref.refCode && typeof tgMiniApp?.buildReferralUrl === 'function'
    ? tgMiniApp.buildReferralUrl(ref.refCode)
    : (ref.refCode ? `${window.location.origin}/?ref=${encodeURIComponent(ref.refCode)}` : '');

  const referralHtml = ref.enabled !== false && ref.refCode
    ? `<div class="rounded-2xl border border-white/10 bg-black/30 p-3.5 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-slate-300">Пригласи друга</p>
            <p class="mt-0.5 text-[11px] leading-snug text-slate-400">
              ${ref.friendBonus > 0 ? `Другу <span class="font-bold text-slate-200">+${PRICE_FMT.format(ref.friendBonus)}</span> сразу • ` : ''}Вам <span class="font-bold text-amber-200">+${PRICE_FMT.format(ref.referrerBonus || 0)}</span> после его заказа
            </p>
          </div>
          <span class="rounded-xl border border-white/10 bg-white/[0.05] px-2.5 py-1 font-mono text-xs font-black tracking-wider text-white">${escapeHtml(ref.refCode)}</span>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" data-share-ref="${escapeHtml(ref.refCode)}" data-friend-bonus="${Number(ref.friendBonus) || 0}" class="btn-dynamic btn-shine rounded-xl bg-primary py-2 text-[11px] font-extrabold text-primary-foreground hover:bg-primary-hover">Поделиться</button>
          <button type="button" data-copy-ref="${escapeHtml(refUrl)}" class="btn-dynamic rounded-xl border border-white/12 bg-white/[0.05] py-2 text-[11px] font-bold text-slate-200 hover:bg-white/[0.12] hover:text-white">Копировать ссылку</button>
        </div>
        <div class="flex items-center justify-between border-t border-white/[0.06] pt-2 text-[11px] text-slate-400">
          <span>Приглашено друзей: <strong class="text-white">${Number(ref.invitedCount) || 0}</strong></span>
          <span>Заработано: <strong class="text-emerald-300">+${PRICE_FMT.format(Math.floor(ref.earnedTotal || 0))}</strong></span>
        </div>
        ${!ref.referredBy && !(Number(profile?.ordersCount) > 0) ? `<details class="border-t border-white/[0.06] pt-2">
          <summary class="cursor-pointer select-none text-[11px] font-medium text-slate-400 hover:text-slate-200">Есть код приглашения от друга?</summary>
          <div class="mt-2 flex gap-1.5">
            <input id="manual-ref-input" type="text" maxlength="20" placeholder="Код друга (например DD1A2B3C)" class="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#1e1e22] px-3 py-1.5 font-mono text-xs uppercase text-white placeholder:text-slate-500 focus:border-white/30 focus:outline-none" />
            <button id="apply-manual-ref-btn" type="button" class="btn-dynamic shrink-0 rounded-xl border border-white/15 bg-white/[0.08] px-3 py-1.5 text-xs font-bold text-white hover:bg-white/[0.15]">ОК</button>
          </div>
        </details>` : ''}
      </div>`
    : '';

  const historyHtml = txs.length
    ? `<div class="space-y-2">
        <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">История операций</p>
        ${txs.map((tx) => {
          const isPos = Number(tx.amount) >= 0;
          const dateStr = tx.createdAt ? new Date(tx.createdAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
          return `<div class="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-black/30 px-3.5 py-2.5">
            <div class="min-w-0">
              <p class="truncate text-xs font-bold text-slate-100">${escapeHtml(tx.reason || (isPos ? 'Начисление бонусов' : 'Списание бонусов'))}</p>
              <p class="text-[10px] text-slate-400">${escapeHtml(dateStr)}${tx.orderId ? ` • ${escapeHtml(tx.orderId)}` : ''}</p>
            </div>
            <span class="shrink-0 font-display text-xs font-black ${isPos ? 'text-emerald-300' : 'text-rose-300'}">${isPos ? '+' : ''}${PRICE_FMT.format(Math.round(tx.amount))}</span>
          </div>`;
        }).join('')}
      </div>`
    : `<div class="rounded-2xl border border-white/10 bg-black/25 p-5 text-center">
        <p class="text-xs font-bold text-slate-200">Операций пока нет</p>
        <p class="mt-1 text-[11px] text-slate-400">Начисленные и списанные бонусы DAYZDROP CLUB появятся здесь.</p>
      </div>`;

  return headerHtml + referralHtml + historyHtml;
}

function renderClubPromosHtml(profile) {
  const avail = Array.isArray(profile?.availablePromos) ? profile.availablePromos : [];
  const used = Array.isArray(profile?.usedPromos) ? profile.usedPromos : [];

  const availHtml = avail.length
    ? `<div class="space-y-2">
        <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Доступные промокоды</p>
        ${avail.map((p) => {
          const discLabel = p.discountType === 'percent' ? `−${p.discountValue}%` : `−${formatPrice(p.discountValue)}`;
          const expStr = p.expiresAt ? `До ${new Date(p.expiresAt).toLocaleDateString('ru-RU')}` : 'Бессрочный';
          const isPersonal = Boolean(p.isPersonal || p.targetClientId || p.targetTelegramId);
          return `<div class="rounded-2xl border border-white/10 bg-black/30 p-3.5 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="font-mono text-sm font-black tracking-wider text-white">${escapeHtml(p.code)}</span>
                ${isPersonal ? '<span class="rounded-full bg-amber-400/15 px-2 py-0.5 text-[9px] font-bold uppercase text-amber-200">Персональный</span>' : ''}
              </div>
              <span class="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-black text-black">${discLabel}</span>
            </div>
            ${p.note ? `<p class="text-[11px] text-slate-300">${escapeHtml(p.note)}</p>` : ''}
            <div class="flex items-center justify-between gap-2 pt-1">
              <span class="text-[10px] text-slate-400">${escapeHtml(expStr)}</span>
              <button type="button" data-apply-club-promo="${escapeHtml(p.code)}" class="btn-dynamic rounded-xl bg-primary px-3 py-1.5 text-[11px] font-extrabold text-primary-foreground hover:bg-primary-hover">Применить</button>
            </div>
          </div>`;
        }).join('')}
      </div>`
    : `<div class="rounded-2xl border border-white/10 bg-black/25 p-5 text-center">
        <p class="text-xs font-bold text-slate-200">Нет активных промокодов</p>
        <p class="mt-1 text-[11px] text-slate-400">Персональные промокоды и акции DAYZDROP CLUB появятся здесь.</p>
      </div>`;

  const usedHtml = used.length
    ? `<div class="space-y-2 pt-2">
        <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Использованные</p>
        ${used.map((u) => {
          const dateStr = u.usedAt ? new Date(u.usedAt).toLocaleDateString('ru-RU') : '';
          return `<div class="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 opacity-80">
            <div class="min-w-0">
              <p class="font-mono text-xs font-bold text-slate-200">${escapeHtml(u.code)}</p>
              <p class="text-[10px] text-slate-400">${escapeHtml(dateStr)}${u.orderId ? ` • ${escapeHtml(u.orderId)}` : ''}</p>
            </div>
            <span class="text-xs font-bold text-emerald-300">−${formatPrice(u.discountAmount || 0)}</span>
          </div>`;
        }).join('')}
      </div>`
    : '';

  return availHtml + usedHtml;
}

// Личный кабинет покупателя: профиль, «Мои заказы», «Бонусы» и «Промокоды» (DAYZDROP CLUB)
function initAuthModal() {
  const modal = $('auth-modal'), openBtn = $('open-auth-btn'), closeBtn = $('close-auth-btn');
  const form = $('auth-form'), nameInput = $('auth-name'), phoneInput = $('auth-phone');
  const tgContactBtn = $('auth-tg-contact-btn'), logoutBtn = $('auth-logout-btn');
  const btnLabel = $('auth-btn-label'), subtitleEl = $('auth-modal-subtitle');
  const tabEls = {
    profile: $('account-tab-profile'),
    orders: $('account-tab-orders'),
    bonuses: $('account-tab-bonuses'),
    promos: $('account-tab-promos'),
  };
  const panelEls = {
    profile: $('account-panel-profile'),
    orders: $('account-panel-orders'),
    bonuses: $('account-panel-bonuses'),
    promos: $('account-panel-promos'),
  };
  const ordersListEl = $('profile-orders-list');
  const bonusesContentEl = $('club-bonuses-content');
  const promosContentEl = $('club-promos-content');

  if (!modal) return;
  let activeTab = 'profile';

  const syncHeader = () => {
    const tgLabel = state.user?.telegramUsername ? `@${state.user.telegramUsername}` : '';
    const name = state.user?.name || (state.user?.email ? state.user.email.split('@')[0] : '');
    const phoneShort = state.user?.phone ? state.user.phone.slice(-4) : '';
    if (btnLabel) btnLabel.textContent = state.user ? (tgLabel || name || (phoneShort ? `••• ${phoneShort}` : 'Профиль')) : 'Войти';
    if (subtitleEl) {
      subtitleEl.textContent = state.user
        ? ([name, tgLabel, state.user.phone].filter(Boolean).join(' • ') || 'Профиль сохранён')
        : 'Данные для быстрых заказов';
    }
    logoutBtn?.classList.toggle('hidden', !state.user || state.user.provider === 'telegram');
  };

  const renderClubTabs = (profile) => {
    if (bonusesContentEl) bonusesContentEl.innerHTML = renderClubBonusesHtml(profile);
    if (promosContentEl) promosContentEl.innerHTML = renderClubPromosHtml(profile);
  };

  const setAccountTab = async (tab) => {
    activeTab = ['profile', 'orders', 'bonuses', 'promos'].includes(tab) ? tab : 'profile';
    Object.entries(tabEls).forEach(([key, el]) => {
      if (!el) return;
      const isAct = key === activeTab;
      el.setAttribute('aria-selected', String(isAct));
      el.className = `inline-flex items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-bold transition-colors ${isAct ? 'bg-[#2f2f35] text-white' : 'text-slate-400 hover:text-white'}`;
    });
    Object.entries(panelEls).forEach(([key, el]) => {
      el?.classList.toggle('hidden', key !== activeTab);
    });

    if (activeTab === 'orders' && ordersListEl) {
      const cached = dayzOrders.loadLocal();
      ordersListEl.innerHTML = cached.length
        ? dayzOrders.renderOrdersHtml(cached)
        : '<p class="py-6 text-center text-xs text-slate-400">Загрузка заказов...</p>';
      const clientId = typeof getClientId === 'function' ? getClientId() : '';
      const merged = await dayzOrders.fetchMergedOrders(clientId);
      ordersListEl.innerHTML = dayzOrders.renderOrdersHtml(merged);
    } else if (activeTab === 'bonuses' || activeTab === 'promos') {
      if (state.clubProfile) renderClubTabs(state.clubProfile);
      else {
        if (bonusesContentEl) bonusesContentEl.innerHTML = '<p class="py-6 text-center text-xs text-slate-400">Загрузка DAYZDROP CLUB...</p>';
        if (promosContentEl) promosContentEl.innerHTML = '<p class="py-6 text-center text-xs text-slate-400">Загрузка промокодов...</p>';
      }
      const fresh = await fetchClubProfile();
      renderClubTabs(fresh || state.clubProfile);
    }
  };

  const openModal = (initialTab = 'profile') => {
    if (nameInput) nameInput.value = state.user?.name || state.checkoutForm.name || '';
    if (phoneInput) phoneInput.value = state.user?.phone || state.checkoutForm.phone || '';
    tgContactBtn?.classList.toggle('hidden', !tgMiniApp.canRequestContact());
    dayzFavorites.syncBadges();
    dayzOrders.syncOrderBadges();
    syncHeader();
    syncClubBadges();
    setAccountTab(initialTab);
    setModalOpen('auth-modal', true);
    if (typeof setActiveBottomTab === 'function') setActiveBottomTab('account');
    fetchClubProfile().then((p) => {
      if (p) renderClubTabs(p);
    });
  };

  const closeModal = () => {
    setModalOpen('auth-modal', false);
    if (typeof setActiveBottomTab === 'function' && typeof activePageTab !== 'undefined') {
      setActiveBottomTab(activePageTab);
    }
  };
  openAuthModal = openModal;
  closeAuthModal = closeModal;

  openBtn?.addEventListener('click', () => openModal('profile'));
  $('open-orders-btn')?.addEventListener('click', () => openModal('orders'));
  $('open-club-btn')?.addEventListener('click', () => openModal('bonuses'));
  $('profile-go-bonuses-btn')?.addEventListener('click', () => setAccountTab('bonuses'));
  $('open-favorites-btn')?.addEventListener('click', () => {
    state.categoryTab = 'favorites';
    syncCategoryTabs();
    renderBrandFilters();
    syncSizeFilterOptions();
    if (typeof switchPageTab === 'function') switchPageTab('catalog', 'catalog');
    spinShutterApi?.refresh();
    if (state.viewMode === 'grid') renderCatalogGrid();
  });
  $('profile-go-favorites-btn')?.addEventListener('click', () => {
    closeModal();
    $('open-favorites-btn')?.click();
  });
  $('profile-go-chat-btn')?.addEventListener('click', () => {
    closeModal();
    if (typeof openChatModal === 'function') openChatModal();
  });

  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  Object.entries(tabEls).forEach(([key, el]) => el?.addEventListener('click', () => setAccountTab(key)));

  bonusesContentEl?.addEventListener('click', async (e) => {
    const shareBtn = e.target.closest('[data-share-ref]');
    if (shareBtn) {
      tgMiniApp.shareReferral(shareBtn.dataset.shareRef, Number(shareBtn.dataset.friendBonus) || 0);
      return;
    }
    const copyBtn = e.target.closest('[data-copy-ref]');
    if (copyBtn) {
      const url = copyBtn.dataset.copyRef || '';
      try {
        await navigator.clipboard.writeText(url);
        showToast('Реферальная ссылка скопирована');
      } catch {
        showToast(url);
      }
      return;
    }
    if (e.target.closest('#apply-manual-ref-btn')) {
      const inp = $('manual-ref-input');
      const code = inp?.value.trim().toUpperCase();
      if (!code) return showToast('Введите код приглашения');
      await submitReferralClaim(code, false);
      const fresh = await fetchClubProfile();
      renderClubTabs(fresh || state.clubProfile);
    }
  });
  bonusesContentEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'manual-ref-input') {
      e.preventDefault();
      $('apply-manual-ref-btn')?.click();
    }
  });

  promosContentEl?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-apply-club-promo]');
    if (!btn) return;
    const code = btn.dataset.applyClubPromo;
    state.promoCode = code;
    if (state.cart.length) {
      try {
        const res = await validatePromoServer(code, cartSubtotal());
        state.promoDiscountAmount = Number(res.discountAmount) || 0;
        state.promoDiscount = res.discountType === 'percent' ? (Number(res.discountValue) || 0) / 100 : 0;
        showToast(`Промокод ${code} применён!`);
        closeModal();
        openCheckoutModal();
      } catch (err) {
        showToast(err.message || `Промокод ${code} сохранён для заказа`);
      }
    } else {
      try { await navigator.clipboard.writeText(code); } catch {}
      showToast(`Промокод ${code} сохранён — добавьте товар в корзину`);
    }
  });

  tgContactBtn?.addEventListener('click', () => {
    tgMiniApp.requestPhoneContact((phone) => {
      if (phoneInput) phoneInput.value = phone;
      state.user = { ...(state.user || {}), phone };
      saveStored(STORAGE_KEYS.user, state.user);
      state.checkoutForm.phone = phone;
      syncHeader();
      showToast('Номер из Telegram сохранён');
    });
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nameInput?.value.trim() || '';
    const phone = phoneInput?.value.trim() || '';
    if (!name) return showToast('Укажите ваше имя');
    if (phone.replace(/\D/g, '').length < 7) return showToast('Введите корректный номер телефона');
    state.user = { ...(state.user || {}), name, phone };
    saveStored(STORAGE_KEYS.user, state.user);
    state.checkoutForm.name = name;
    state.checkoutForm.phone = phone;
    syncHeader();
    showToast('Профиль сохранён');
    if (openCheckoutAfterAuth && state.cart.length) {
      openCheckoutAfterAuth = false;
      closeModal();
      openCheckoutModal();
    }
  });

  logoutBtn?.addEventListener('click', () => {
    state.user = null;
    try { localStorage.removeItem(STORAGE_KEYS.user); } catch {}
    if (nameInput) nameInput.value = '';
    if (phoneInput) phoneInput.value = '';
    syncHeader();
    showToast('Данные профиля очищены');
  });

  ordersListEl?.addEventListener('click', (e) => {
    const askBtn = e.target.closest('[data-ask-order]');
    if (!askBtn) return;
    const orderId = askBtn.dataset.askOrder;
    closeModal();
    if (typeof openChatModal === 'function') {
      openChatModal('Вопрос по заказу', `Здравствуйте! Подскажите статус заказа ${orderId}`);
    }
  });

  syncHeader();
  dayzFavorites.syncBadges();
  dayzOrders.syncOrderBadges();
  fetchClubProfile();
}

// Глобальный клик по кнопкам «Избранное» (♥) на карточках и в модалке
document.addEventListener('click', (e) => {
  const favBtn = e.target.closest('[data-fav-id]');
  if (!favBtn) return;
  e.preventDefault();
  e.stopPropagation();
  const added = dayzFavorites.toggle(favBtn.dataset.favId);
  showToast(added ? 'Добавлено в избранное ♥' : 'Убрано из избранного');
});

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
  initStaticScrollReveals();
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
  renderRecentlyViewed();
  dayzFavorites.syncBadges();

  const deepLinkProdId = tgMiniApp.consumeStartProductId();
  if (deepLinkProdId && PRODUCT_MAP.has(deepLinkProdId)) {
    setTimeout(() => openProductModal(deepLinkProdId), 120);
  }
  if (state.cart.length) scheduleAbandonedCartSync();
}

// Синхронизация корзины с сервером для напоминаний о брошенной корзине в Telegram
let cartSyncTimer = null;
function scheduleAbandonedCartSync() {
  clearTimeout(cartSyncTimer);
  cartSyncTimer = setTimeout(() => {
    try {
      const clientId = typeof getClientId === 'function' ? getClientId() : '';
      const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || state.user?.telegramId || '';
      if (!clientId && !tgUid) return;
      const items = state.cart
        .map((c) => {
          const p = findProduct(c.productId) || c.customProduct;
          if (!p) return null;
          return {
            productId: c.productId,
            title: formatProductDisplayName(p),
            size: c.size || '',
            color: c.color || '',
            qty: Number(c.qty) || 1,
            price: Number(p.price) || 0,
            image: p.image || '',
          };
        })
        .filter(Boolean);
      fetch('/api/cart/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          telegramId: tgUid ? String(tgUid) : '',
          username: window.Telegram?.WebApp?.initDataUnsafe?.user?.username || state.user?.telegramUsername || '',
          customerName: state.user?.name || '',
          items,
        }),
      }).catch(() => {});
    } catch { /* ignore */ }
  }, 1200);
}

async function submitReferralClaim(refCode, silentIfDuplicate = true) {
  const clean = String(refCode || '').trim().toUpperCase();
  if (!clean) return;
  const clientId = typeof getClientId === 'function' ? getClientId() : '';
  const tgUid = window.Telegram?.WebApp?.initDataUnsafe?.user?.id || state.user?.telegramId || '';
  try {
    const res = await fetch('/api/club/referral', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refCode: clean,
        clientId,
        telegramId: tgUid ? String(tgUid) : '',
        username: window.Telegram?.WebApp?.initDataUnsafe?.user?.username || state.user?.telegramUsername || '',
        customerName: state.user?.name || '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      try { localStorage.setItem('dayz_drop_claimed_ref_v1', clean); } catch {}
      const bonusMsg = Number(data.friendBonus) > 0 ? ` Начислено +${formatPrice(data.friendBonus)} бонусов!` : '';
      showToast(`Приглашение активировано!${bonusMsg}`);
      fetchClubProfile();
      return true;
    }
    if (!silentIfDuplicate && data.error) showToast(data.error);
  } catch {
    if (!silentIfDuplicate) showToast('Не удалось применить код приглашения');
  }
  return false;
}

setTimeout(() => {
  const incomingRef = typeof tgMiniApp?.consumeStartReferralCode === 'function' ? tgMiniApp.consumeStartReferralCode() : '';
  if (incomingRef) {
    let already = '';
    try { already = localStorage.getItem('dayz_drop_claimed_ref_v1') || ''; } catch {}
    if (already !== incomingRef) submitReferralClaim(incomingRef, true);
  }
}, 600);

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
      p.id, p.category, p.brand, p.title, p.colorway, p.colorStatuses, p.colorImages, p.price, p.oldPrice,
      p.inStock, p.availabilityStatus, p.badge, p.material, p.season, p.description, p.images, p.sizes,
    ]));
    const changed = serializeCatalog(fresh) !== serializeCatalog(PRODUCTS);
    if (!siteSkeletonDismissed || changed) {
      applyProductsCatalog(fresh);
    }
    if (!siteSkeletonDismissed) {
      await preloadProductImages(fresh.slice(0, 4).map((p) => p.image), 1500);
    }
    if (state.viewMode === 'orbit') ensureCutoutsLoaded();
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

// Модальное окно правовой информации (Оферта, Политика конфиденциальности, Доставка и возврат)
(() => {
  const modal = $('legal-modal');
  if (!modal) return;
  const tabs = ['offer', 'privacy', 'delivery'];
  const switchLegalTab = (tab) => {
    const active = tabs.includes(tab) ? tab : 'offer';
    tabs.forEach((t) => {
      const panel = $(`legal-panel-${t}`);
      if (panel) panel.classList.toggle('hidden', t !== active);
      const btn = modal.querySelector(`[data-legal-switch="${t}"]`);
      if (btn) {
        const isCur = t === active;
        btn.setAttribute('aria-selected', String(isCur));
        btn.classList.toggle('bg-[#2f2f35]', isCur);
        btn.classList.toggle('text-white', isCur);
        btn.classList.toggle('text-slate-400', !isCur);
      }
    });
  };
  const openLegalModal = (tab = 'offer') => {
    switchLegalTab(tab);
    setModalOpen('legal-modal', true);
  };
  const closeLegalModal = () => setModalOpen('legal-modal', false);

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-legal-tab]');
    if (!trigger) return;
    e.preventDefault();
    e.stopPropagation();
    openLegalModal(trigger.dataset.legalTab || 'offer');
  });
  modal.querySelectorAll('[data-legal-switch]').forEach((btn) => {
    btn.addEventListener('click', () => switchLegalTab(btn.dataset.legalSwitch));
  });
  $('close-legal-btn')?.addEventListener('click', closeLegalModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeLegalModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeLegalModal();
  });
})();

