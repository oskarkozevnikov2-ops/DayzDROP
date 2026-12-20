// Формирует URL изображения кроссовка через StockX CDN с едиными параметрами сжатия
const SX = (slug) => `https://images.stockx.com/images/${slug}?fit=fill&bg=FFFFFF&w=1000&h=714&fm=webp&auto=compress&trim=color&q=92`;

// Категории одежды и подписи категорий для универсального каталога (кроссовки, одежда, аксессуары)
const CLOTHES_CATEGORIES = new Set(['hoodies', 'tshirts', 'pants', 'jackets']);
const CATEGORY_LABELS = {
  sneakers: 'Кроссовки',
  hoodies: 'Худи',
  tshirts: 'Футболки',
  pants: 'Штаны',
  jackets: 'Куртки',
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

function normalizeProduct(raw, idx = 0) {
  const images = parseImagesField(raw);
  const rawSizes = typeof raw.sizes === 'string' ? (() => { try { return JSON.parse(raw.sizes); } catch { return [raw.sizes]; } })() : raw.sizes;
  const sizes = (Array.isArray(rawSizes) ? rawSizes : []).map((s) => String(s));
  const title = String(raw.title || raw.name || '');
  const category = CATEGORY_LABELS[raw.category] ? raw.category : 'sneakers';
  const brand = category === 'sneakers'
    ? String(raw.brand || (['Nike', 'Adidas', 'New Balance', 'Balenciaga'].includes(raw.category) ? raw.category : '') || 'Dayz Drop')
    : '';
  return {
    id: String(raw.id),
    category,
    brand,
    title,
    name: title,
    colorway: raw.colorway ? String(raw.colorway) : '',
    price: Number(raw.price) || 0,
    oldPrice: raw.old_price != null ? Number(raw.old_price) : (raw.oldPrice ?? null),
    sizes: sizes.length ? sizes : ['One Size'],
    images,
    image: images[0] || '',
    material: raw.material ? String(raw.material) : '',
    season: raw.season ? String(raw.season) : '',
    description: raw.description ? String(raw.description) : '',
    inStock: raw.in_stock !== false && raw.inStock !== false,
    createdAt: raw.created_at ? (Date.parse(raw.created_at) || 0) : (Date.now() - idx * 1000),
  };
}

// Мета-строка товара: для кроссовок — бренд и категория, для одежды/аксессуаров — только тип
function formatProductMeta(p) {
  const catLabel = CATEGORY_LABELS[p.category] || '';
  if (p.category === 'sneakers') {
    return catLabel ? `${p.brand} • ${catLabel}` : p.brand;
  }
  return catLabel;
}

// Встроенный стартовый каталог (используется до подключения Supabase или как резервный)
const DEFAULT_PRODUCTS = [
  {
    id: 'nike-air-max-95',
    category: 'sneakers',
    brand: 'Nike',
    title: 'Nike Air Max 95',
    colorway: 'Triple Black',
    price: 2290000,
    old_price: 2790000,
    sizes: ['39', '40', '41', '42', '43', '44'],
    images: [SX('Nike-Air-Max-95-Essential-Triple-Black-Product.jpg')],
    material: 'Многослойная кожа, замша, текстильная сетка',
    season: 'Демисезон / Осень',
    description: 'Культовый силуэт в монохромном тотал-блэк исполнении с волнистыми боковыми панелями и двойной амортизацией Max Air.',
  },
  {
    id: 'nike-jordan-4',
    category: 'sneakers',
    brand: 'Nike',
    title: 'Air Jordan 4 Retro',
    colorway: 'Black Cat',
    price: 2950000,
    sizes: ['40', '41', '42', '43', '44', '45'],
    images: [SX('Air-Jordan-4-Retro-Black-Cat-2020-Product.jpg')],
    material: 'Премиальный чёрный нубук, графитовые крылья фиксации',
    season: 'Демисезон / Весна-Осень',
    description: 'Легендарная расцветка Black Cat из матового чёрного нубука — главный силуэт для тёмного уличного гардероба.',
  },
  {
    id: 'nike-vomero-5',
    category: 'sneakers',
    brand: 'Nike',
    title: 'Nike Zoom Vomero 5',
    colorway: 'Metallic Silver / Black',
    price: 2190000,
    sizes: ['38', '39', '40', '41', '42', '43', '44'],
    images: [SX('Nike-Zoom-Vomero-5-Metallic-Silver-Black-Product.jpg')],
    material: 'Дышащая сетка, металлические накладки, каркас TPU',
    season: 'Весна / Лето / Осень',
    description: 'Технологичный беговой силуэт с серебристым металликом и двойными подушками Zoom Air для комфорта на весь день.',
  },
  {
    id: 'nike-dunk-low',
    category: 'sneakers',
    brand: 'Nike',
    title: 'Nike Dunk Low',
    colorway: 'Grey Fog',
    price: 1790000,
    sizes: ['37', '38', '39', '40', '41', '42', '43', '44'],
    images: [SX('Nike-Dunk-Low-Grey-Fog-Product.jpg')],
    material: 'Гладкая натуральная кожа, плотная резиновая подошва',
    season: 'Весна / Лето / Осень',
    description: 'Минималистичные низкие данки в холодном туманно-сером оттенке Grey Fog — чистая база под любой образ.',
  },
  {
    id: 'nb-9060',
    category: 'sneakers',
    brand: 'New Balance',
    title: 'New Balance 9060',
    colorway: 'Black Castlerock',
    price: 2150000,
    old_price: 2690000,
    sizes: ['38', '39', '40', '41', '42', '43', '44'],
    images: [SX('New-Balance-9060-Black-Castlerock-Grey-Product.jpg')],
    material: 'Замша премиум-класса, дышащая сетка, ABZORB + SBS',
    season: 'Весна / Осень',
    description: 'Флагманский футуристичный силуэт в графитово-чёрной гамме Castlerock с объёмной волнистой подошвой двойной плотности.',
  },
  {
    id: 'nb-9060-rain',
    category: 'sneakers',
    brand: 'New Balance',
    title: 'New Balance 9060',
    colorway: 'Rain Cloud Grey',
    price: 2290000,
    sizes: ['38', '39', '40', '41', '42', '43', '44'],
    images: [SX('New-Balance-9060-Rain-Cloud-Grey-Product.jpg')],
    material: 'Мягкая серая замша, сетчатый текстиль, амортизация ABZORB',
    season: 'Весна / Лето / Осень',
    description: 'Знаковая расцветка Rain Cloud в холодных стальных оттенках с массивной геометрией Y2K и мягкой посадкой.',
  },
  {
    id: 'nb-1906r',
    category: 'sneakers',
    brand: 'New Balance',
    title: 'New Balance 1906R',
    colorway: 'Triple Black',
    price: 1990000,
    sizes: ['39', '40', '41', '42', '43', '44', '45'],
    images: [SX('New-Balance-1906R-Triple-Black-Product.jpg')],
    material: 'Синтетический каркас, сетка, амортизация N-ergy',
    season: 'Весна / Лето / Осень',
    description: 'Технологичный ретро-раннер в полностью чёрном исполнении с жёсткой фиксацией пятки Heel Web и лёгкой подошвой.',
  },
  {
    id: 'nb-530-silver',
    category: 'sneakers',
    brand: 'New Balance',
    title: 'New Balance 530',
    colorway: 'White Silver Navy',
    price: 1590000,
    sizes: ['36', '37', '38', '39', '40', '41', '42', '43'],
    images: [SX('New-Balance-530-White-Silver-Navy-Product.jpg')],
    material: 'Воздушная сетка, серебристые панели, подошва ABZORB',
    season: 'Весна / Лето',
    description: 'Ультралёгкая классика 2000-х с серебристыми акцентами — невесомая пара для динамичного городского ритма.',
  },
  {
    id: 'balenciaga-track',
    category: 'sneakers',
    brand: 'Balenciaga',
    title: 'Balenciaga Track',
    colorway: 'Triple Black',
    price: 9400000,
    sizes: ['39', '40', '41', '42', '43', '44'],
    images: [SX('Balenciaga-Track-Black-Product.jpg')],
    material: 'Многослойная сетка и нейлон (96 деталей без кожи)',
    season: 'Демисезон / Осень',
    description: 'Иконический многослойный силуэт в глубоком чёрном цвете с динамичной архитектурой и агрессивным протектором.',
  },
  {
    id: 'balenciaga-track-grey',
    category: 'sneakers',
    brand: 'Balenciaga',
    title: 'Balenciaga Track',
    colorway: 'Graphite Grey',
    price: 9550000,
    sizes: ['39', '40', '41', '42', '43', '44'],
    images: [SX('Balenciaga-Track-Grey-Product.jpg')],
    material: 'Многослойный нейлон, сетка, двухслойная подошва',
    season: 'Весна / Осень',
    description: 'Архитектурный дизайн Track в холодной графитово-серой палитре — идеальное сочетание люкса и стритвира.',
  },
  {
    id: 'balenciaga-runner',
    category: 'sneakers',
    brand: 'Balenciaga',
    title: 'Balenciaga Runner',
    colorway: 'Washed Black',
    price: 9600000,
    sizes: ['39', '40', '41', '42', '43', '44'],
    images: [SX('Balenciaga-Runner-Black-Product.jpg')],
    material: 'Сетка и полиуретан с фирменной винтажной обработкой',
    season: 'Демисезон / Весна-Осень',
    description: 'Деконструированный беговой силуэт в монохромном чёрном цвете с открытыми швами и эффектом ручной сборки.',
  },
  {
    id: 'balenciaga-3xl',
    category: 'sneakers',
    brand: 'Balenciaga',
    title: 'Balenciaga 3XL',
    colorway: 'Metallic Grey',
    price: 9800000,
    sizes: ['39', '40', '41', '42', '43', '44'],
    images: [SX('Balenciaga-3XL-Grey-Product.jpg')],
    material: 'Техническая сетка, металлизированные вставки, резина',
    season: 'Весна / Осень',
    description: 'Флагманская модель 3XL в стальном графитовом оттенке с фирменной расширенной геометрией подошвы.',
  },
  {
    id: 'adidas-yeezy-onyx',
    category: 'sneakers',
    brand: 'Adidas',
    title: 'Adidas Yeezy Boost 350 V2',
    colorway: 'Onyx',
    price: 3290000,
    sizes: ['38', '39', '40', '41', '42', '43', '44', '45'],
    images: [SX('adidas-Yeezy-Boost-350-V2-Onyx-Product.jpg')],
    material: 'Плетёный верх Primeknit, полноразмерная пена Boost',
    season: 'Весна / Лето / Осень',
    description: 'Легендарный силуэт в угольно-чёрной расцветке Onyx с бесшовной посадкой и непревзойдённой мягкостью Boost.',
  },
  {
    id: 'adidas-campus-black',
    category: 'sneakers',
    brand: 'Adidas',
    title: 'Adidas Campus 00s',
    colorway: 'Core Black',
    price: 1650000,
    sizes: ['37', '38', '39', '40', '41', '42', '43', '44'],
    images: [SX('adidas-Campus-00s-Core-Black-Product.jpg')],
    material: 'Плотная чёрная замша, широкие шнурки, резиновая подошва',
    season: 'Весна / Осень',
    description: 'Хит скейт-эстетики 2000-х с объёмным язычком, мягкой чёрной замшей и контрастными белыми полосками.',
  },
  {
    id: 'adidas-samba-og',
    category: 'sneakers',
    brand: 'Adidas',
    title: 'Adidas Samba OG',
    colorway: 'Cloud White / Core Black',
    price: 1790000,
    sizes: ['36', '37', '38', '39', '40', '41', '42', '43', '44'],
    images: [SX('adidas-Samba-OG-Cloud-White-Core-Black-Product.jpg')],
    material: 'Гладкая кожа, замшевый T-мысок, подошва Gum',
    season: 'Весна / Лето / Осень',
    description: 'Иконический низкопрофильный силуэт с контрастными чёрными полосками и классической подошвой из натурального каучука.',
  },
  {
    id: 'adidas-superstar-black',
    category: 'sneakers',
    brand: 'Adidas',
    title: 'Adidas Superstar',
    colorway: 'Core Black / White',
    price: 1690000,
    sizes: ['37', '38', '39', '40', '41', '42', '43', '44'],
    images: [SX('adidas-Superstar-Core-Black-Cloud-White-Product.jpg')],
    material: 'Натуральная кожа, легендарный резиновый мысок shell-toe',
    season: 'Весна / Осень',
    description: 'Вневременная классика уличной культуры в контрастной чёрно-белой гамме с износостойкой кожаной основой.',
  },
];

let PRODUCTS = DEFAULT_PRODUCTS.map(normalizeProduct);

// Доступные способы оплаты при оформлении заказа
const PAYMENT_METHODS = [
  { id: 'card', title: 'Банковская карта' },
  { id: 'payme', title: 'Payme' },
  { id: 'click', title: 'Click' },
  { id: 'cash', title: 'При получении' },
];

// Ключи localStorage для сохранения корзины, отзывов и аккаунта между перезагрузками
const STORAGE_KEYS = {
  cart: 'dayz_drop_cart_v1',
  sneakerReviews: 'dayz_drop_sneaker_reviews_v1',
  storeReviews: 'dayz_drop_store_reviews_v2',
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
  { id: 6, author: 'Тимур А.', city: 'Фергана', rating: 5, date: '21 ноя 2026', text: 'Доставка в регион заняла всего 2 дня. Упаковано в дополнительную плотную коробку.' },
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
  query: '',
  viewMode: 'orbit',
  sizeFilter: '',
  sortBy: 'default',
  cart: loadStoredArray(STORAGE_KEYS.cart, []).filter((c) => c && typeof c.productId === 'string' && Number(c.qty) > 0 && PRODUCTS.some((p) => p.id === c.productId)),
  selectedId: null,
  selectedSize: '',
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
      return u && typeof u.email === 'string' ? u : null;
    } catch { return null; }
  })(),
};

// Вспомогательные функции: выбор элементов, защита от XSS, поиск товара, форматирование цен и фильтрация
const $ = (id) => document.getElementById(id);
const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (str) => String(str ?? '').replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
let PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.id, p]));
const rebuildProductMap = () => { PRODUCT_MAP = new Map(PRODUCTS.map((p) => [p.id, p])); };
const findProduct = (id) => PRODUCT_MAP.get(id);
const PRICE_FMT = new Intl.NumberFormat('ru-RU');
const formatPrice = (n) => PRICE_FMT.format(n) + ' сум';
const discountPct = (p) => (p.oldPrice && p.oldPrice > p.price ? Math.round(((p.oldPrice - p.price) / p.oldPrice) * 100) : 0);
const defaultSize = (sizes) => (sizes.includes('42') ? '42' : (sizes.includes('M') ? 'M' : (sizes[0] || 'One Size')));
const formatSizeLabel = (size, category) => (category === 'sneakers' && /^\d+$/.test(String(size)) ? `${size} EU` : String(size));
const matchesCategoryTab = (p, tab) => {
  if (tab === 'all') return true;
  if (tab === 'sneakers') return p.category === 'sneakers';
  if (tab === 'clothes') return CLOTHES_CATEGORIES.has(p.category);
  if (tab === 'accessories') return p.category === 'accessories';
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
  if (state.categoryTab === 'accessories') return true;
  return state.brand === 'Все' || p.brand === state.brand;
};

const getFilteredProducts = (applyGridFilters = false) => {
  const q = state.query.trim().toLowerCase();
  let list = PRODUCTS.filter((p) =>
    matchesCategoryTab(p, state.categoryTab) &&
    matchesSubFilter(p) &&
    (!q || `${p.title} ${p.colorway} ${p.brand} ${CATEGORY_LABELS[p.category] || ''}`.toLowerCase().includes(q)),
  );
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
const MODAL_IDS = ['product-modal', 'cart-drawer', 'checkout-modal', 'auth-modal', 'offline-overlay'];
let lockedScrollY = 0, isScrollLocked = false;
const syncBodyScrollLock = () => {
  const shouldLock = MODAL_IDS.some((id) => {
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
};
const setModalOpen = (id, open) => { $(id).classList.toggle('hidden', !open); syncBodyScrollLock(); };

/*
 * Удаление белого студийного фона и тени под подошвой на Canvas:
 * - Сохраняет внутренние пиксели кроссовка (включая белую кожу, сетку и подошву).
 * - Убирает внешний белый фон, тени под носком/пяткой и фон в арках подошвы.
 * - Сглаживает внешний 1px-контур, чтобы на тёмном фоне не оставалось белой окантовки.
 */
function removeBgOnCanvas(src) {
  return new Promise((resolve) => {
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
        const dx = [1, -1, 0, 0], dy = [0, 0, 1, -1];
        const luma = (o) => ((px[o] * 299 + px[o + 1] * 587 + px[o + 2] * 114) / 1000) | 0;
        const chroma = (o) => {
          const r = px[o], g = px[o + 1], b = px[o + 2];
          return (r > g ? (r > b ? r : b) : (g > b ? g : b)) - (r < g ? (r < b ? r : b) : (g < b ? g : b));
        };
        const minRgb = (o) => {
          const r = px[o], g = px[o + 1], b = px[o + 2];
          return r < g ? (r < b ? r : b) : (g < b ? g : b);
        };
        const step = (a, b) => Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]);
        const isWhiteBg = (o) => minRgb(o) >= 244 && chroma(o) <= 10;

        // Pass 1: flood-fill pure white studio background from image borders
        let head = 0, tail = 0;
        const seed = (p) => { if (!mark[p] && isWhiteBg(p * 4)) { mark[p] = BG; queue[tail++] = p; } };
        for (let x = 0; x < rw; x++) { seed(x); seed((rh - 1) * rw + x); }
        for (let y = 0; y < rh; y++) { seed(y * rw); seed(y * rw + rw - 1); }
        while (head < tail) {
          const cur = queue[head++], cx = cur % rw, cy = (cur / rw) | 0, co = cur * 4;
          for (let k = 0; k < 4; k++) {
            const nx = cx + dx[k], ny = cy + dy[k];
            if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
            const np = ny * rw + nx;
            if (mark[np]) continue;
            const no = np * 4;
            if (isWhiteBg(no) && step(co, no) <= 14) { mark[np] = BG; queue[tail++] = np; }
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
              const o = p * 4, L = luma(o), ch = chroma(o);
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
              const p = yy * rw + x, o = p * 4;
              if (mark[p]) { troughY = yy; break; }
              const L = luma(o), ch = chroma(o);
              if (ch > (L >= 180 ? 34 : 20)) break;
              const minShadowFloor = (isMidArch && yy - 18 >= 0 && luma(((yy - 18) * rw + x) * 4) >= 170) ? 84 : 95;
              if (L < minShadowFloor) break;
              if (prevL - L >= 36 && L < 170) {
                const up2 = Math.max(0, yy - 2), up5 = Math.max(0, yy - 5), up14 = Math.max(0, yy - 14), up24 = Math.max(0, yy - 24);
                const l2 = luma((up2 * rw + x) * 4), l5 = luma((up5 * rw + x) * 4), l14 = luma((up14 * rw + x) * 4), l24 = luma((up24 * rw + x) * 4);
                const ch2 = chroma((up2 * rw + x) * 4);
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
                const so = sp * 4, sL = luma(so), sCh = chroma(so);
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
                    const ao = ap * 4, aL = luma(ao), aCh = chroma(ao);
                    if (aL >= 244 && aCh <= 10) whiteRows++;
                    if (minRgb(ao) >= 253 && aCh <= 2) { pureRows++; pureMidY = ay; }
                    if (isMidArch) {
                      if (whiteRows >= 2 && (runMaxL - aL >= 45 || aCh >= 16 || aL < 115)) { archTop = ay + 1; break; }
                    } else if (troughL < 185 && pureRows >= 6 && aL < 80) {
                      let darkL = false, darkR = false;
                      for (let d = 1; d <= maxLugHalfWidth && x - d >= 0; d++) if (luma((pureMidY * rw + x - d) * 4) < 95) { darkL = true; break; }
                      for (let d = 1; d <= maxLugHalfWidth && x + d < rw; d++) if (luma((pureMidY * rw + x + d) * 4) < 95) { darkR = true; break; }
                      if (darkL && darkR) archTop = ay + 1;
                      break;
                    }
                    if (aL > runMaxL) runMaxL = aL;
                  }
                  if (archTop >= 0) { confirmY = archTop; break; }
                }

                if (sy >= shadedCeilLimitY) {
                  const up1O = (Math.max(0, sy - 1) * rw + x) * 4, up2O = (Math.max(0, sy - 2) * rw + x) * 4;
                  const minAboveL = Math.min(sL, luma(up1O), luma(up2O));
                  const maxAboveCh = Math.max(sCh, chroma(up1O), chroma(up2O));

                  if (sL < 108 && rebound >= 4 && peakL - sL >= 28) { confirmY = sy + 1; break; }
                  if (sCh >= 19 && rebound >= 5 && (peakL - sL >= 18 || sCh >= 45 || sL < 168)) { confirmY = sy + 1; break; }
                  if (greyRubberCount < 5 && rebound >= 12 && peakL >= 155 && sL < 160 && (peakL - sL >= 32 || prevScanL - sL >= 24)) { confirmY = sy + 1; break; }
                  if (sL < troughL - 5 && rebound >= 5) {
                    if ((minAboveL < 108 && peakL - minAboveL >= 30) || (maxAboveCh >= 20 && peakL - minAboveL >= 20) || (greyRubberCount < 5 && peakL >= 160 && peakL - minAboveL >= 38)) {
                      confirmY = (sL < 112 || sCh >= 19) ? sy + 1 : sy; break;
                    }
                  }
                }

                const minGapL = (isMidArch && sy - 16 >= 0 && luma(((sy - 16) * rw + x) * 4) >= 170) ? 84 : 96;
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

                  const so = sp * 4, sL = luma(so), sCh = chroma(so);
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
                const o = p * 4, L = luma(o), ch = chroma(o);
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
                    const nl = luma(np * 4);
                    if (nl < adjBgL) adjBgL = nl;
                  }
                }
              }
            }
            if (touchesBg) {
              const L = luma(o);
              let best = -1, bestL = L;
              for (let oy = -2; oy <= 2; oy++) {
                for (let ox = -2; ox <= 2; ox++) {
                  const nx = x + ox, ny = y + oy;
                  if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
                  const np = ny * rw + nx;
                  if (mark[np]) continue;
                  const nl = luma(np * 4);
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
              } else if (L >= 242 && chroma(o) <= 10) {
                out[o + 3] = 85;
              }
            }
            if (out[o + 3] > 25) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
          }
        }

        if (bx1 <= bx0 || by1 <= by0) return resolve(src);
        ctx.putImageData(new ImageData(out, rw, rh), 0, 0);
        const cw = bx1 - bx0 + 1, ch = by1 - by0 + 1, pad = Math.max(8, Math.round(Math.max(cw, ch) * 0.05));
        const res = document.createElement('canvas');
        res.width = cw + pad * 2; res.height = ch + pad * 2;
        res.getContext('2d').drawImage(canvas, bx0, by0, cw, ch, pad, pad, cw, ch);
        if (res.toBlob) {
          res.toBlob((blob) => {
            if (blob) return resolve(URL.createObjectURL(blob));
            res.toBlob((pngBlob) => resolve(pngBlob ? URL.createObjectURL(pngBlob) : src), 'image/png');
          }, 'image/webp', 0.92);
        } else {
          resolve(res.toDataURL('image/png'));
        }
      } catch { resolve(src); }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

// Фоновая поочерёдная очистка фото кроссовок (только студийных фото StockX) в свободное время браузера
function initTransparentCutouts() {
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
    if (i < order.length) { const im = new Image(); im.crossOrigin = 'anonymous'; im.src = order[i].image; }
  };
  function next() {
    if (idx >= order.length) return;
    const p = order[idx++];
    prefetch(idx);
    removeBgOnCanvas(p.image).then((cleanUrl) => {
      p.image = cleanUrl;
      if (p.images.length) p.images[0] = cleanUrl;
      p.cutoutReady = true;
      document.querySelectorAll(`img[data-sneaker-id="${p.id}"]`).forEach((el) => {
        el.src = cleanUrl;
        el.classList.remove('opacity-0');
      });
      scheduleIdle(next);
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
function addToCart(productId, size) {
  const p = findProduct(productId);
  if (!p) return;
  if (!p.inStock) return showToast('К сожалению, товар временно распродан');
  const normSize = String(size);
  const existing = state.cart.find((c) => c.productId === productId && String(c.size) === normSize);
  existing ? (existing.qty += 1) : state.cart.push({ productId, size: normSize, qty: 1 });
  saveStored(STORAGE_KEYS.cart, state.cart);
  renderCartBadge();
  const cartBtn = $('open-cart-btn');
  if (cartBtn) {
    cartBtn.classList.remove('cart-pop');
    requestAnimationFrame(() => cartBtn.classList.add('cart-pop'));
  }
  showToast(`${p.title} (${formatSizeLabel(normSize, p.category)}) добавлено в корзину`);
}

const renderCartBadge = () => {
  const badge = $('cart-badge');
  if (!badge) return;
  const count = state.cart.reduce((s, i) => s + i.qty, 0);
  badge.textContent = count > 0 ? String(count) : '';
  badge.classList.toggle('hidden', count <= 0);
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
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const srcRect = sourceEl && !reducedMotion ? sourceEl.getBoundingClientRect() : null;
  const canFly = Boolean(srcRect && srcRect.width > 12 && srcRect.height > 12);

  state.selectedId = id; state.selectedSize = defaultSize(p.sizes); state.selectedImageIdx = 0;
  renderProductModal(true);

  modal.classList.remove('hidden', 'is-open');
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

      ghost = document.createElement('img');
      ghost.src = sourceEl.currentSrc || sourceEl.src || p.image;
      ghost.alt = '';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.className = 'sneaker-fly-ghost';
      ghost.style.left = `${dstRect.left}px`;
      ghost.style.top = `${dstRect.top}px`;
      ghost.style.width = `${dstRect.width}px`;
      ghost.style.height = `${dstRect.height}px`;
      ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
      document.body.appendChild(ghost);
      activeFlyGhost = ghost;
      void ghost.offsetWidth;
    }
  } else {
    void modal.offsetWidth;
  }

  requestAnimationFrame(() => {
    if (seq !== productModalAnimSeq) return;
    modal.classList.add('is-open');
    syncBodyScrollLock();
    if (ghost) {
      ghost.style.transform = 'translate3d(0, 0, 0) scale(1)';
      const finishFly = () => {
        if (seq !== productModalAnimSeq) return;
        if (dstImg) dstImg.style.opacity = '';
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
  const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350;
  productModalCloseTimer = setTimeout(() => {
    if (seq === productModalAnimSeq) modal.classList.add('hidden');
  }, delay);
}

// Отрисовка содержимого карточки товара (галерея, универсальные размеры, цена, наличие)
function renderProductModal(animate = false) {
  const p = findProduct(state.selectedId);
  if (!p) return;
  if (!animate) clearFlyGhost();
  const pct = discountPct(p), rating = productRating(p.id), reviews = state.sneakerReviews.filter((r) => r.productId === p.id), body = $('product-modal-body');
  const activeImg = p.images[state.selectedImageIdx] || p.image;
  const isSneakers = p.category === 'sneakers';
  const catLabel = CATEGORY_LABELS[p.category] || '';
  const thumbsHtml = p.images.length > 1
    ? `<div class="mt-3 flex flex-wrap items-center justify-center gap-2">${p.images.map((src, i) => `<button type="button" data-modal-thumb="${i}" aria-label="Фото ${i + 1}" class="h-12 w-12 overflow-hidden rounded-lg border ${i === state.selectedImageIdx ? 'border-primary ring-1 ring-primary' : 'border-border/60 opacity-70 hover:opacity-100'} bg-background p-1 transition-all"><img src="${escapeHtml(src)}" alt="" class="h-full w-full object-contain" /></button>`).join('')}</div>`
    : '';
  body.innerHTML = `<div class="grid grid-cols-1 md:grid-cols-2">
    <div class="sneaker-stage flex flex-col items-center justify-center p-6 sm:p-8">
      <img src="${escapeHtml(activeImg)}" ${state.selectedImageIdx === 0 ? `data-sneaker-id="${p.id}"` : ''} alt="${escapeHtml(p.title)}" class="sneaker-cutout-img max-h-64 max-w-full object-contain sm:max-h-80" />
      ${thumbsHtml}
    </div>
    <div class="${animate ? 'modal-desc-stagger ' : ''}space-y-4 p-4 sm:p-6">
      <div>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-bold uppercase tracking-wider text-muted-foreground">${escapeHtml(formatProductMeta(p))}</span>
          ${p.inStock
            ? `<span class="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-bold text-primary">★ ${rating.avg}${rating.count ? ` <span class="font-medium text-muted-foreground">(${rating.count})</span>` : ' <span class="font-medium text-muted-foreground">новинка</span>'}</span>`
            : `<span class="inline-flex items-center rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">Нет в наличии</span>`}
        </div>
        <h3 class="mt-1 text-2xl font-black text-primary">${escapeHtml(p.title)}${p.colorway ? ` ${escapeHtml(p.colorway)}` : ''}</h3>
      </div>
      ${p.description ? `<p class="text-sm leading-relaxed text-secondary-foreground">${escapeHtml(p.description)}</p>` : ''}
      ${(p.material || p.season) ? `<div class="space-y-1.5 rounded-xl bg-background p-3 text-xs text-secondary-foreground">${p.material ? `<div><span class="font-bold text-foreground">Материалы:</span> ${escapeHtml(p.material)}</div>` : ''}${p.season ? `<div><span class="font-bold text-foreground">Сезон:</span> ${escapeHtml(p.season)}</div>` : ''}</div>` : ''}
      <div>
        <div class="mb-2 flex items-center justify-between gap-2">
          <div class="text-xs font-bold uppercase tracking-wider text-secondary-foreground">${isSneakers ? 'Выберите размер (EU)' : 'Выберите размер'}</div>
          ${isSneakers ? `<button id="toggle-size-guide" type="button" aria-expanded="false" class="text-[11px] font-semibold text-muted-foreground underline underline-offset-2 transition-colors hover:text-primary">Таблица размеров</button>` : ''}
        </div>
        <div class="flex flex-wrap gap-2">${p.sizes.map((s) => `<button type="button" data-size="${escapeHtml(s)}" class="btn-dynamic ${String(s) === String(state.selectedSize) ? 'bg-primary text-primary-foreground border-primary shadow-sm' : 'bg-card text-foreground border-border hover:border-border-strong'} rounded-lg border px-3 py-1.5 text-sm font-bold">${escapeHtml(s)}</button>`).join('')}</div>
        ${isSneakers ? `<div id="size-guide-panel" class="hidden mt-3 overflow-hidden rounded-xl border border-border bg-background p-2.5 text-[11px]">
          <div class="grid grid-cols-5 gap-1.5 text-center">${SIZE_GUIDE.map(([eu, cm]) => `<div class="rounded-lg border border-border/60 bg-card/70 px-1.5 py-1"><div class="font-bold text-primary">${eu} EU</div><div class="text-muted-foreground">${cm} см</div></div>`).join('')}</div>
        </div>` : ''}
      </div>
      <div class="flex flex-col gap-3 border-t border-border pt-4 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between">
        <div>${pct > 0 && p.oldPrice ? `<div class="text-xs text-subtle line-through">${formatPrice(p.oldPrice)}</div>` : ''}<div class="text-xl font-black text-primary sm:text-2xl">${formatPrice(p.price)}</div></div>
        <button id="modal-add-btn" type="button" ${p.inStock ? '' : 'disabled'} class="btn-dynamic btn-shine w-full rounded-xl ${p.inStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-70'} px-5 py-3 text-sm font-bold min-[420px]:w-auto">${p.inStock ? 'Добавить в корзину' : 'Распродано'}</button>
      </div>
      ${reviews.length ? `<div class="border-t border-border pt-4"><h4 class="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Отзывы о модели (${reviews.length})</h4><div class="space-y-2 max-h-36 overflow-y-auto pr-1">${reviews.map((r) => `<div class="rounded-xl bg-background p-3 text-xs"><div class="flex justify-between font-bold text-foreground"><span>${escapeHtml(r.author)}</span><span>${'★'.repeat(r.rating)}</span></div><p class="mt-1 text-secondary-foreground">${escapeHtml(r.text)}</p></div>`).join('')}</div></div>` : ''}
    </div>
  </div>`;
  body.querySelectorAll('[data-size]').forEach((btn) => btn.addEventListener('click', () => { state.selectedSize = btn.dataset.size; renderProductModal(false); }));
  body.querySelectorAll('[data-modal-thumb]').forEach((btn) => btn.addEventListener('click', () => { state.selectedImageIdx = Number(btn.dataset.modalThumb); renderProductModal(false); }));
  $('toggle-size-guide')?.addEventListener('click', (e) => {
    const panel = $('size-guide-panel');
    const expanded = !panel.classList.toggle('hidden');
    e.currentTarget.setAttribute('aria-expanded', String(expanded));
  });
  $('modal-add-btn').addEventListener('click', () => {
    if (!p.inStock) return;
    addToCart(p.id, state.selectedSize);
    closeProductModal();
  });
}

// Выдвижная корзина: список товаров, изменение количества, удаление и переход к оплате
const openCartDrawer = () => { renderCartDrawer(); setModalOpen('cart-drawer', true); };
const closeCartDrawer = () => setModalOpen('cart-drawer', false);

function renderCartDrawer(animMeta = null) {
  const body = $('cart-items-body'), footer = $('cart-footer');
  if (!state.cart.length) {
    body.innerHTML = `<div class="flex h-full flex-col items-center justify-center text-center"><p class="text-base font-bold text-foreground">Корзина пуста</p><p class="mt-1 text-sm text-muted-foreground">Выберите понравившуюся пару в коллекции.</p><button id="cart-go-catalog" type="button" class="mt-4 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover">Перейти к коллекции</button></div>`;
    footer.innerHTML = '';
    $('cart-go-catalog').addEventListener('click', () => { closeCartDrawer(); $('spin-shutter')?.scrollIntoView({ behavior: 'smooth' }); });
    return;
  }

  let total = 0;
  body.innerHTML = `<div class="space-y-4">${state.cart.map((item, idx) => {
    const p = findProduct(item.productId);
    if (!p) return '';
    total += p.price * item.qty;
    const isUpdated = animMeta && animMeta.idx === idx;
    const qtyAnim = isUpdated ? (animMeta.delta > 0 ? ' qty-bump-up' : ' qty-bump-down') : '';
    return `<div data-cart-row="${idx}" class="cart-row-item${isUpdated ? ' cart-row-flash' : ''} flex gap-3 rounded-xl border border-slate-400/15 bg-white/[0.03] p-2.5 sm:p-3">
      <img src="${p.image}" data-sneaker-id="${p.id}" alt="${p.name}" class="h-16 w-20 shrink-0 rounded-lg bg-gradient-to-b from-slate-700/35 to-slate-900/80 object-contain p-1.5 drop-shadow-md sm:h-20 sm:w-24" />
      <div class="flex flex-1 flex-col justify-between min-w-0">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0"><p class="truncate text-sm font-bold text-primary">${escapeHtml(p.title)}</p><p class="text-xs text-muted-foreground">Размер: ${escapeHtml(formatSizeLabel(item.size, p.category))}</p></div>
          <button type="button" data-remove-idx="${idx}" aria-label="Удалить" class="text-subtle hover:text-foreground">✕</button>
        </div>
        <div class="flex items-center justify-between pt-2">
          <div class="flex items-center gap-1.5 rounded-lg border border-border px-1.5 py-0.5 text-sm font-bold">
            <button type="button" data-qty-idx="${idx}" data-delta="-1" aria-label="Уменьшить количество" class="cart-qty-btn px-1.5 py-0.5 hover:text-primary">−</button><span class="cart-qty-val${qtyAnim}">${item.qty}</span><button type="button" data-qty-idx="${idx}" data-delta="1" aria-label="Увеличить количество" class="cart-qty-btn px-1.5 py-0.5 hover:text-primary">+</button>
          </div>
          <span class="text-sm font-black text-primary${isUpdated ? ' price-pulse' : ''}">${formatPrice(p.price * item.qty)}</span>
        </div>
      </div>
    </div>`;
  }).join('')}</div>`;

  footer.innerHTML = `<div class="flex items-center justify-between text-base font-black text-primary mb-3"><span>Итого</span><span class="${animMeta ? 'price-pulse' : ''}">${formatPrice(total)}</span></div><button id="checkout-btn" type="button" class="btn-dynamic btn-shine w-full rounded-xl bg-primary px-5 py-3.5 text-sm font-bold text-primary-foreground hover:bg-primary-hover">Перейти к оплате</button><p class="mt-2.5 text-center text-[11px] text-muted-foreground">Карта (Uzcard / Humo / Visa / MC), Payme, Click или при получении</p>`;
  const removeCartRow = (idx) => {
    const row = body.querySelector(`[data-cart-row="${idx}"]`);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!row || reduced) { state.cart.splice(idx, 1); saveStored(STORAGE_KEYS.cart, state.cart); renderCartBadge(); renderCartDrawer(); return; }
    if (row.classList.contains('cart-row-exit')) return;
    row.classList.add('cart-row-exit');
    setTimeout(() => { state.cart.splice(idx, 1); saveStored(STORAGE_KEYS.cart, state.cart); renderCartBadge(); renderCartDrawer({ idx: -1, delta: -1 }); }, 230);
  };
  body.querySelectorAll('[data-qty-idx]').forEach((btn) => btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.qtyIdx), delta = Number(btn.dataset.delta);
    if (!state.cart[idx]) return;
    if (state.cart[idx].qty + delta <= 0) { removeCartRow(idx); return; }
    state.cart[idx].qty += delta;
    saveStored(STORAGE_KEYS.cart, state.cart);
    renderCartBadge(); renderCartDrawer({ idx, delta });
  }));
  body.querySelectorAll('[data-remove-idx]').forEach((btn) => btn.addEventListener('click', () => removeCartRow(Number(btn.dataset.removeIdx))));
  $('checkout-btn').addEventListener('click', () => { closeCartDrawer(); openCheckoutModal(); });
}

// Подсчёт суммы заказа и управление окном оформления
const cartSubtotal = () => state.cart.reduce((sum, item) => { const p = findProduct(item.productId); return sum + (p ? p.price * item.qty : 0); }, 0);
function openCheckoutModal() {
  if (!state.cart.length) return showToast('Сначала добавьте кроссовки в корзину');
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
  const shortPayTitle = { card: 'Карта', payme: 'Payme', click: 'Click', cash: 'Наличные' };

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
        return `<button type="button" data-pay-method="${m.id}" aria-pressed="${active}" class="btn-dynamic ${active ? 'border-primary bg-muted/70 text-primary ring-1 ring-primary' : 'border-border bg-card text-secondary-foreground hover:border-border-strong'} rounded-xl border px-3 py-2.5 text-center text-xs font-bold">${shortPayTitle[m.id] || m.title}</button>`;
      }).join('')}</div>
      ${renderPaymentDetailsHtml()}
    </div>

    <button type="submit" class="btn-dynamic btn-shine w-full rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground hover:bg-primary-hover">${isCash ? `Подтвердить • ${formatPrice(total)}` : `Оплатить ${formatPrice(total)}`}</button>
  </form>`;

  ['name', 'phone', 'address'].forEach((f) => $('co-' + f)?.addEventListener('input', (e) => { state.checkoutForm[f] = e.target.value; }));
  body.querySelectorAll('[data-pay-method]').forEach((btn) => btn.addEventListener('click', () => { state.paymentMethod = btn.dataset.payMethod; renderCheckoutModal(); }));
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
  $('checkout-form').addEventListener('submit', (e) => {
    e.preventDefault();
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
    const method = PAYMENT_METHODS.find((m) => m.id === state.paymentMethod), orderId = '#DD-' + Math.floor(10000 + Math.random() * 90000);
    state.checkoutSuccess = {
      orderId, name: $('co-name').value.trim(), phone: $('co-phone').value.trim(), address: $('co-address').value.trim(),
      walletPhone, methodTitle: method ? method.title : 'Оплата', paymentStatus: state.paymentMethod === 'cash' ? 'Оплата при получении' : 'Оплачено успешно', total,
    };
    state.cart = []; state.promoCode = ''; state.promoDiscount = 0; state.checkoutForm = { name: '', phone: '', address: '' };
    saveStored(STORAGE_KEYS.cart, state.cart);
    renderCartBadge(); renderCheckoutModal(); showToast(`Заказ ${orderId} успешно оформлен!`);
  });
}

// Вертикальная бегущая лента отзывов о магазине (1, 2 или 3 колонки под ширину экрана)
const REVIEWS_MQ_SM = window.matchMedia('(min-width: 640px)');
const REVIEWS_MQ_LG = window.matchMedia('(min-width: 1024px)');
let reviewsMqBound = false;

function renderStoreReviews() {
  const grid = $('store-reviews-grid'), reviews = state.storeReviews;
  if (!grid) return;
  if (!reviewsMqBound) {
    reviewsMqBound = true;
    REVIEWS_MQ_SM.addEventListener('change', renderStoreReviews);
    REVIEWS_MQ_LG.addEventListener('change', renderStoreReviews);
  }
  if (!reviews.length) { grid.innerHTML = ''; return; }
  const card = (r) => `<div class="relative mx-auto w-full max-w-sm cursor-pointer overflow-hidden rounded-xl border border-border bg-card p-4"><div class="flex flex-col gap-2"><div class="flex flex-row items-center gap-2"><div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-foreground">${escapeHtml((r.author || '?').trim().charAt(0).toUpperCase())}</div><div class="flex min-w-0 flex-col"><p class="truncate text-sm font-medium text-foreground">${escapeHtml(r.author)}</p><p class="truncate text-xs font-medium text-muted-foreground">${escapeHtml(r.city)} • ${escapeHtml(r.date)}</p></div></div><span class="text-xs font-bold text-primary">${'★'.repeat(r.rating)}</span><p class="text-sm leading-relaxed text-foreground">«${escapeHtml(r.text)}»</p></div></div>`;
  const column = (items, reverse) => {
    if (!items.length) return '';
    const html = items.map(card).join('');
    return `<div class="marquee-v ${reverse ? 'reverse ' : ''}flex flex-1" style="--duration:${Math.max(24, items.length * 6)}s"><div class="marquee-v-track">${html}</div><div class="marquee-v-track" aria-hidden="true">${html}</div></div>`;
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
function renderCatalogGrid() {
  const grid = $('catalog-grid'), countEl = $('catalog-grid-count');
  if (!grid) return;
  const items = getFilteredProducts(true);
  if (countEl) countEl.textContent = `Найдено: ${items.length} ${itemWord(items.length)}`;
  if (!items.length) {
    grid.innerHTML = `<div class="col-span-full flex flex-col items-center justify-center rounded-2xl border border-slate-400/15 bg-[#161a22]/60 px-6 py-14 text-center">
      <p class="font-display text-base font-extrabold uppercase text-slate-100">По вашему запросу ничего не найдено</p>
      <p class="mt-1 text-xs text-slate-400 sm:text-sm">Попробуйте изменить категорию, бренд, размер или сбросить поиск.</p>
      <button id="grid-reset-btn" type="button" class="btn-dynamic mt-4 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover">Показать все товары</button>
    </div>`;
    $('grid-reset-btn')?.addEventListener('click', resetAllFilters);
    return;
  }
  grid.innerHTML = items.map((p) => {
    const pct = discountPct(p), rating = productRating(p.id);
    return `<article class="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-400/15 bg-[#161a22]/70 backdrop-blur-md transition-colors hover:border-slate-300/35">
      <button type="button" data-grid-open="${p.id}" class="sneaker-stage relative flex h-44 w-full items-center justify-center p-5 text-left">
        ${!p.inStock ? `<span class="absolute left-3 top-3 rounded-full border border-rose-500/30 bg-rose-950/80 px-2 py-0.5 text-[10px] font-bold text-rose-200">Нет в наличии</span>` : (pct > 0 ? `<span class="absolute left-3 top-3 rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span>` : '')}
        <span class="absolute right-3 top-3 rounded-full border border-slate-400/20 bg-[#0e1015]/80 px-2 py-0.5 text-[10px] font-bold text-slate-200">★ ${rating.avg}</span>
        <img src="${escapeHtml(p.image)}" data-sneaker-id="${p.id}" alt="${escapeHtml(p.title)}" loading="lazy" class="sneaker-cutout-img max-h-full max-w-full object-contain" />
      </button>
      <div class="flex flex-1 flex-col justify-between gap-3 p-4">
        <div class="min-w-0">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">${escapeHtml(formatProductMeta(p))}</p>
          <h3 class="mt-0.5 break-words font-display text-sm font-extrabold uppercase leading-snug tracking-tight text-slate-50">${escapeHtml(p.title)}${p.colorway ? ` ${escapeHtml(p.colorway)}` : ''}</h3>
        </div>
        <div>
          <div class="flex flex-col items-start">
            ${pct > 0 && p.oldPrice ? `<span class="text-[11px] font-medium leading-tight text-slate-400 line-through">${formatPrice(p.oldPrice)}</span>` : ''}
            <span class="font-display text-base font-black leading-tight text-slate-50">${formatPrice(p.price)}</span>
          </div>
          <div class="mt-3 flex items-center gap-2">
            <button type="button" data-grid-open="${p.id}" class="btn-dynamic flex-1 rounded-xl border border-slate-400/25 bg-white/[0.04] px-3 py-2 text-xs font-bold text-slate-100 hover:border-slate-200/50 hover:bg-white/[0.1]">Подробнее</button>
            <button type="button" data-grid-add="${p.id}" ${p.inStock ? '' : 'disabled'} class="btn-dynamic btn-shine flex-1 rounded-xl ${p.inStock ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'cursor-not-allowed bg-muted text-muted-foreground opacity-60'} px-3 py-2 text-xs font-bold">${p.inStock ? 'В корзину' : 'Нет'}</button>
          </div>
        </div>
      </div>
    </article>`;
  }).join('');
  grid.querySelectorAll('[data-grid-open]').forEach((btn) => btn.addEventListener('click', () => openProductModal(btn.dataset.gridOpen, btn.closest('article')?.querySelector('img'))));
  grid.querySelectorAll('[data-grid-add]').forEach((btn) => btn.addEventListener('click', () => {
    const p = findProduct(btn.dataset.gridAdd);
    if (p && p.inStock) addToCart(p.id, state.sizeFilter && p.sizes.includes(state.sizeFilter) ? state.sizeFilter : defaultSize(p.sizes));
  }));
}

// Переключение между режимами витрины «Орбита» и «Сетка»
function setViewMode(mode) {
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  const isGrid = mode === 'grid';
  const gridWrap = $('catalog-grid-wrap'), stageEl = $('spin-shutter-stage'), readoutEl = $('shutter-readout');
  gridWrap?.classList.toggle('hidden', !isGrid);
  stageEl?.classList.toggle('hidden', isGrid);
  readoutEl?.classList.toggle('hidden', isGrid || !getFilteredProducts(false).length);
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
    orbitBtn.className = `relative z-10 h-8 rounded-full px-3.5 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 ${!isGrid ? 'text-primary-foreground' : 'text-slate-300 hover:text-white'}`;
    gridBtn.className = `relative z-10 h-8 rounded-full px-3.5 text-[11px] font-bold uppercase tracking-wider transition-colors duration-300 ${isGrid ? 'text-primary-foreground' : 'text-slate-300 hover:text-white'}`;
  }
  if (isGrid) renderCatalogGrid();
  else spinShutterApi?.wake();
}

// Поиск по каталогу, сброс фильтров и привязка событий шапки, меню и модальных окон
function syncSearchClearButtons() {
  const hasQuery = Boolean(state.query.length);
  $('desktop-search-clear')?.classList.toggle('hidden', !hasQuery);
  $('mobile-search-clear')?.classList.toggle('hidden', !hasQuery);
}

// Динамическое обновление доступных брендов и размеров под выбранную категорию
function syncCategoryTabs() {
  document.querySelectorAll('[data-category-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.categoryTab === state.categoryTab));
  });
}

function renderBrandFilters() {
  const bar = $('brand-filter-bar');
  if (!bar) return;
  if (state.categoryTab === 'accessories') {
    bar.innerHTML = '';
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const inCategory = PRODUCTS.filter((p) => matchesCategoryTab(p, state.categoryTab));
  const cls = 'shutter-brand-block btn-dynamic inline-flex h-8 items-center rounded-full border border-slate-400/20 bg-[#161a22]/60 px-3.5 text-[11px] font-bold uppercase tracking-wider text-slate-300 backdrop-blur-md hover:border-slate-200/50 hover:text-white';

  if (state.categoryTab === 'clothes') {
    const types = [
      { id: 'all', label: 'Все типы' },
      { id: 'hoodies', label: 'Худи' },
      { id: 'tshirts', label: 'Футболки' },
      { id: 'pants', label: 'Штаны' },
      { id: 'jackets', label: 'Куртки' },
    ];
    bar.innerHTML = types.map((t) => `<button type="button" data-clothes-type="${t.id}" aria-pressed="${state.clothesType === t.id}" class="${cls}">${t.label}</button>`).join('');

    bar.querySelectorAll('[data-clothes-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.clothesType === btn.dataset.clothesType) return;
        state.clothesType = btn.dataset.clothesType;
        renderBrandFilters();
        syncSizeFilterOptions();
        spinShutterApi?.refresh();
        if (state.viewMode === 'grid') renderCatalogGrid();
      });
    });
    return;
  }

  const brands = Array.from(new Set(inCategory.map((p) => p.brand).filter(Boolean)));
  if (state.brand !== 'Все' && !brands.includes(state.brand)) state.brand = 'Все';
  bar.innerHTML = [`Все`, ...brands].map((b) => `<button type="button" data-shutter-brand="${escapeHtml(b)}" aria-pressed="${state.brand === b}" class="${cls}">${b === 'Все' ? 'Все бренды' : escapeHtml(b)}</button>`).join('');
  bar.querySelectorAll('[data-shutter-brand]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.brand === btn.dataset.shutterBrand) return;
      state.brand = btn.dataset.shutterBrand;
      syncSizeFilterOptions();
      spinShutterApi?.refresh();
      if (state.viewMode === 'grid') renderCatalogGrid();
    });
  });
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
  sel.innerHTML = `<option value="">Все размеры</option>` + sizes.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(/^\d+$/.test(s) ? `${s} EU` : s)}</option>`).join('');
  sel.value = state.sizeFilter;
}

function resetAllFilters() {
  state.categoryTab = 'all'; state.brand = 'Все'; state.clothesType = 'all'; state.query = ''; state.sizeFilter = ''; state.sortBy = 'default';
  $('desktop-search').value = ''; $('mobile-search').value = '';
  if ($('catalog-sort')) $('catalog-sort').value = 'default';
  syncCategoryTabs();
  renderBrandFilters();
  syncSizeFilterOptions();
  syncSearchClearButtons();
  spinShutterApi?.refresh();
  renderCatalogGrid();
}

let searchDebounce = null;
function handleSearchInput(val) {
  state.query = val; $('desktop-search').value = val; $('mobile-search').value = val;
  syncSearchClearButtons();
  clearTimeout(searchDebounce);
  const apply = () => {
    spinShutterApi?.refresh();
    if (state.viewMode === 'grid') renderCatalogGrid();
  };
  if (!val) apply();
  else searchDebounce = setTimeout(apply, 90);
}
['desktop', 'mobile'].forEach((prefix) => {
  const input = $(`${prefix}-search`);
  input.addEventListener('input', (e) => handleSearchInput(e.target.value));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('spin-shutter')?.scrollIntoView({ behavior: 'smooth' }); });
  $(`${prefix}-search-clear`)?.addEventListener('click', () => { handleSearchInput(''); input.focus(); });
});
$('view-orbit-btn')?.addEventListener('click', () => setViewMode('orbit'));
$('view-grid-btn')?.addEventListener('click', () => setViewMode('grid'));
$('catalog-size-filter')?.addEventListener('change', (e) => { state.sizeFilter = e.target.value; renderCatalogGrid(); });
$('catalog-sort')?.addEventListener('change', (e) => { state.sortBy = e.target.value; renderCatalogGrid(); });
$('menu-toggle-btn').addEventListener('click', () => $('menu-toggle-btn').setAttribute('aria-expanded', String(!$('mobile-menu').classList.toggle('hidden'))));
document.querySelectorAll('.mobile-nav-link').forEach((a) => a.addEventListener('click', () => { $('mobile-menu').classList.add('hidden'); $('menu-toggle-btn').setAttribute('aria-expanded', 'false'); }));

$('open-cart-btn').addEventListener('click', openCartDrawer);
[['close-cart-btn', 'cart-drawer', closeCartDrawer], ['close-modal-btn', 'product-modal', closeProductModal], ['close-checkout-btn', 'checkout-modal', closeCheckoutModal]].forEach(([btnId, boxId, fn]) => {
  $(btnId).addEventListener('click', fn);
  $(boxId).addEventListener('click', (e) => { if (e.target === e.currentTarget) fn(); });
});
let closeAuthModal = () => setModalOpen('auth-modal', false);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeProductModal(); closeCartDrawer(); closeCheckoutModal(); closeAuthModal(); } });

// Добавление нового отзыва о магазине в локальное хранилище и обновление ленты
$('store-review-form').addEventListener('submit', (e) => {
  e.preventDefault();
  state.storeReviews.unshift({ id: Date.now(), author: $('str-author').value.trim(), city: 'Проверенный покупатель', rating: Number($('str-rating').value), date: 'Сегодня', text: $('str-text').value.trim() });
  saveStored(STORAGE_KEYS.storeReviews, state.storeReviews);
  e.target.reset(); renderStoreReviews(); showToast('Отзыв о магазине Dayz Drop добавлен!');
});

// 3D-орбитальная витрина товаров: свайп мышью/пальцем, колесо, стрелки клавиатуры и плавная инерция
function initSpinShutter() {
  const stage = $('spin-shutter-stage'), ring = $('spin-shutter-ring'), readout = $('shutter-readout');
  if (!stage || !ring || !PRODUCTS.length) return;

  let items = [], n = 0, step = 0, cards = [];
  let angle = 0, targetAngle = 0, dragging = false, dragStartX = 0, dragStartAngle = 0, dragMoved = false, focusedIdx = 0, needsLayout = true;
  let rafId = 0, lastTime = 0;
  const syncBrandBtn = () => document.querySelectorAll('[data-shutter-brand]').forEach((btn) => btn.setAttribute('aria-pressed', String(state.brand === btn.dataset.shutterBrand)));
  const scheduleTick = () => {
    if (!rafId && n > 0 && state.viewMode === 'orbit') {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  function updateReadout(idx) {
    if (!n) return;
    focusedIdx = ((idx % n) + n) % n;
    const p = items[focusedIdx], pct = discountPct(p);
    $('shutter-meta').textContent = formatProductMeta(p);
    $('shutter-title').textContent = `${p.title}${p.colorway ? ` ${p.colorway}` : ''}`;
    $('shutter-price').innerHTML = `${pct > 0 && p.oldPrice ? `<div class="flex items-center gap-2"><span class="text-xs font-medium leading-tight text-slate-400 line-through">${formatPrice(p.oldPrice)}</span><span class="rounded-full bg-primary px-2 py-0.5 text-[10px] font-extrabold text-primary-foreground">-${pct}%</span></div>` : ''}<span class="text-lg font-black leading-tight text-slate-50">${formatPrice(p.price)}</span>`;
    const addBtn = $('shutter-add-btn');
    if (addBtn) {
      addBtn.disabled = !p.inStock;
      addBtn.textContent = p.inStock ? 'В корзину' : 'Нет в наличии';
    }
    cards.forEach((c, i) => c.classList.toggle('is-focused', i === focusedIdx));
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

  function rebuildRing(animate = true) {
    items = getFilteredProducts(false);
    n = items.length;
    step = n ? (Math.PI * 2) / n : 0;
    angle = 0; targetAngle = 0; focusedIdx = 0; needsLayout = true;

    if (!n) {
      cards = [];
      if (readout) readout.classList.add('hidden');
      ring.innerHTML = `<div class="flex h-full flex-col items-center justify-center px-6 text-center">
        <p class="font-display text-base font-extrabold uppercase text-slate-100">По вашему запросу ничего не найдено</p>
        <p class="mt-1 text-xs text-slate-400 sm:text-sm">Попробуйте выбрать другую категорию, бренд или сбросить поиск.</p>
        <button id="shutter-reset-btn" type="button" class="btn-dynamic mt-4 rounded-full bg-primary px-5 py-2.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover">Показать все товары</button>
      </div>`;
      $('shutter-reset-btn')?.addEventListener('click', resetAllFilters);
      return;
    }

    if (readout) readout.classList.toggle('hidden', state.viewMode === 'grid');
    ring.innerHTML = items.map((p, i) => `
      <button type="button" data-shutter-idx="${i}" aria-label="${escapeHtml(p.title)} ${escapeHtml(p.colorway || '')}" class="shutter-card">
        <img src="${escapeHtml(p.image)}" data-sneaker-id="${p.id}" alt="${escapeHtml(p.title)}" draggable="false" class="sneaker-cutout-img max-h-full max-w-full object-contain pointer-events-none" />
      </button>`).join('');
    cards = Array.from(ring.querySelectorAll('.shutter-card'));
    cards.forEach((card, i) => {
      card.addEventListener('click', () => {
        if (dragMoved) return;
        if (i === focusedIdx) openProductModal(items[i].id, card.querySelector('img'));
        else focusIndex(i);
      });
    });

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
    if (p) addToCart(p.id, defaultSize(p.sizes));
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
    needsLayout = false;

    const w = stage.clientWidth || 900, h = stage.clientHeight || 400;
    const rx = n === 1 ? 0 : Math.min(w * (n <= 4 ? 0.34 : 0.4), n <= 4 ? 330 : 410);
    const ry = n === 1 ? 0 : Math.min(h * (n <= 4 ? 0.14 : 0.17), 62);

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
    refresh: () => { syncBrandBtn(); rebuildRing(true); },
    wake: () => { needsLayout = true; scheduleTick(); },
  };

  syncBrandBtn();
  rebuildRing(false);
}

// Умная шапка: скрывается при скролле вниз и появляется при скролле вверх
function initSmartHeader() {
  const header = $('site-header');
  if (!header) return;
  let lastY = Math.max(0, window.scrollY), ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking || isScrollLocked) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = Math.max(0, window.scrollY);
      const menuOpen = !$('mobile-menu')?.classList.contains('hidden');
      const searchFocused = document.activeElement?.tagName === 'INPUT' && header.contains(document.activeElement);
      if (y <= 16 || menuOpen || searchFocused) {
        header.classList.remove('is-hidden');
        lastY = y;
      } else if (Math.abs(y - lastY) >= 6) {
        if (y > lastY && y > header.offsetHeight) header.classList.add('is-hidden');
        else if (y < lastY) header.classList.remove('is-hidden');
        lastY = y;
      }
      ticking = false;
    });
  }, { passive: true });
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
  const otpDigits = Array.from(document.querySelectorAll('.auth-otp-digit'));
  const phoneInput = $('auth-phone'), emailInput = $('auth-email'), passInput = $('auth-password');
  const submitBtn = $('auth-submit-btn'), switchBtn = $('auth-switch-btn'), switchText = $('auth-switch-text');
  const btnLabel = $('auth-btn-label'), googleBtn = $('auth-google-btn'), logoutBtn = $('auth-logout-btn');
  const headerLogo = document.querySelector('#site-header img'), authLogo = $('auth-brand-logo');
  if (headerLogo && authLogo) authLogo.src = headerLogo.src;
  if (!modal || !openBtn || !form) return;

  let isRegister = true, pendingAuth = null, otpCode = '';
  const maskPhone = (raw) => {
    const clean = raw.trim();
    if (clean.length <= 6) return clean;
    const head = clean.slice(0, Math.min(7, clean.length - 4)).trimEnd();
    const tail = clean.slice(-4).trimStart();
    return `${head} ••• ${tail}`;
  };
  const syncHeader = () => {
    const name = typeof state.user?.email === 'string' ? state.user.email.split('@')[0] : '';
    if (btnLabel) btnLabel.textContent = state.user ? (name || 'Профиль') : 'Войти';
  };
  const clearOtp = () => {
    otpDigits.forEach((el) => { el.value = ''; });
    otpError?.classList.add('hidden');
  };
  const renderMode = () => {
    otpView?.classList.add('hidden');
    if (state.user) {
      brandHead?.classList.remove('hidden');
      form.classList.add('hidden');
      switchWrap?.classList.add('hidden');
      profileView?.classList.remove('hidden');
      if ($('auth-profile-email')) $('auth-profile-email').textContent = state.user.email || '—';
      if ($('auth-profile-phone')) $('auth-profile-phone').textContent = state.user.phone || 'Не указан';
      return;
    }
    brandHead?.classList.remove('hidden');
    form.classList.remove('hidden');
    switchWrap?.classList.remove('hidden');
    profileView?.classList.add('hidden');
    if (passInput) passInput.autocomplete = isRegister ? 'new-password' : 'current-password';
    if (submitBtn) submitBtn.textContent = isRegister ? 'Зарегистрироваться' : 'Войти';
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
    state.user = pendingAuth;
    saveStored(STORAGE_KEYS.user, state.user);
    if (pendingAuth.phone && !state.checkoutForm.phone) state.checkoutForm.phone = pendingAuth.phone;
    pendingAuth = null;
    syncHeader();
    form.reset();
    closeModal();
    showToast(isRegister ? 'Регистрация прошла успешно!' : 'Вы вошли в аккаунт');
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
  const openModal = () => { pendingAuth = null; renderMode(); setModalOpen('auth-modal', true); };
  const closeModal = () => { pendingAuth = null; setModalOpen('auth-modal', false); };
  closeAuthModal = closeModal;

  openBtn.addEventListener('click', openModal);
  closeBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  switchBtn?.addEventListener('click', () => { isRegister = !isRegister; renderMode(); });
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
    const email = emailInput.value.trim();
    const phone = phoneInput.value.trim();
    if (!email || !phone) return;
    showOtpStep(email, phone);
  });

  googleBtn?.addEventListener('click', () => {
    state.user = { email: 'google-user@dayzdrop.uz', phone: phoneInput?.value.trim() || '' };
    saveStored(STORAGE_KEYS.user, state.user);
    syncHeader();
    closeModal();
    showToast('Вход через Google выполнен');
  });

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

// Подгрузка актуального каталога из Supabase REST API (если указаны url и anonKey в supabase-config.js)
async function loadProductsFromSupabase() {
  const cfg = window.DAYZ_SUPABASE;
  const baseUrl = cfg?.url?.trim().replace(/\/$/, '');
  const anonKey = cfg?.anonKey?.trim();
  if (!baseUrl || !anonKey) return;
  try {
    const headers = { apikey: anonKey };
    if (anonKey.startsWith('eyJ')) headers.Authorization = `Bearer ${anonKey}`;
    const res = await fetch(`${baseUrl}/rest/v1/products?select=*&order=created_at.desc`, { headers });
    if (!res.ok) return;
    const rows = await res.json();
    if (!Array.isArray(rows) || !rows.length) return;
    PRODUCTS = rows.map(normalizeProduct);
    rebuildProductMap();
    state.cart = state.cart.filter((c) => PRODUCT_MAP.has(c.productId));
    renderCartBadge();
    renderBrandFilters();
    syncSizeFilterOptions();
    spinShutterApi?.refresh();
    if (state.viewMode === 'grid') renderCatalogGrid();
    initTransparentCutouts();
  } catch { /* Офлайн или ошибка сети — остаётся резервный каталог */ }
}

// Инициализация всех модулей при загрузке страницы
bindDynamicRipple(); initSmartHeader(); initSpinShutter(); renderStoreReviews(); renderCartBadge(); initTransparentCutouts(); initOfflineOverlay(); initAuthModal(); loadProductsFromSupabase();
