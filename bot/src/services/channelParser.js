// Парсер постов Telegram-канала для автопубликации товаров в каталог Dayz Drop

const SOLD_REGEX = /(?:^|[\s.,!?:;()[\]#])(продано|sold)(?=$|[\s.,!?:;()[\]#])/iu;

// Нормализация категории: возвращаем и slug для Supabase (Mini App), и категорию для бота (Turso)
const CATEGORY_RULES = [
  {
    patterns: ['кроссовк', 'обув', 'кед', 'ботинк', 'угг', 'sneaker', 'shoe'],
    supabaseCategory: 'sneakers',
    botCategory: 'Кроссовки',
  },
  {
    patterns: ['худи', 'толстовк', 'свитшот', 'кофт', 'зипк', 'hoodie', 'sweatshirt'],
    supabaseCategory: 'hoodies',
    botCategory: 'Одежда',
  },
  {
    patterns: ['футболк', 'майк', 'поло', 'лонгслив', 'tshirt', 't-shirt', 'tee'],
    supabaseCategory: 'tshirts',
    botCategory: 'Одежда',
  },
  {
    patterns: ['штан', 'брюк', 'джинс', 'джоггер', 'шорт', 'pant', 'jean'],
    supabaseCategory: 'pants',
    botCategory: 'Одежда',
  },
  {
    patterns: ['куртк', 'пуховик', 'ветровк', 'пальто', 'жилет', 'одежд', 'jacket', 'coat', 'clothing'],
    supabaseCategory: 'jackets',
    botCategory: 'Одежда',
  },
  {
    patterns: ['сумк', 'рюкзак', 'кошелек', 'кошелёк', 'bag', 'backpack'],
    supabaseCategory: 'bags',
    botCategory: 'Аксессуары',
  },
  {
    patterns: ['ремен', 'ремн', 'belt'],
    supabaseCategory: 'belts',
    botCategory: 'Аксессуары',
  },
  {
    patterns: ['очк', 'glass', 'eyewear'],
    supabaseCategory: 'glasses',
    botCategory: 'Аксессуары',
  },
  {
    patterns: ['аксессуар', 'кепк', 'шапк', 'шарф', 'accessor', 'cap', 'hat'],
    supabaseCategory: 'bags',
    botCategory: 'Аксессуары',
  },
];

// Убираем любые ведущие эмодзи (включая 🎨, 🔥, 💎, вариационные селекторы), маркеры списка и спецсимволы
function stripLeadingDecor(str) {
  return String(str || '')
    .replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s•·▪▫►▶▸★☆\-–—*_#]+/gu, '')
    .trim();
}

export function extractNumericPrice(raw) {
  if (!raw) return null;
  let cleaned = String(raw)
    .toLowerCase()
    .replace(/[\u00A0\u202F\s]+/g, '')
    .replace(/(сум|sum|uzs|руб\.?|rub|usd|₽|\$|€)/giu, '');

  // Если встречаются только разделители тысяч (620.000 или 620,000) — убираем их
  cleaned = cleaned.replace(/[.,](?=\d{3}(?:\D|$))/g, '');

  const match = cleaned.match(/\d+/);
  if (!match) return null;
  const num = Number(match[0]);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
}

export function parseSizesLine(raw, defaultStock = 5) {
  if (!raw) return [];
  const text = String(raw).trim();
  if (!text) return [];

  // Если явно "One Size" / "единый"
  if (/^(one\s*size|onesize|единый|универсальный|os)$/i.test(text)) {
    return [{ size: 'One Size', stock: defaultStock }];
  }

  // Разбиваем по запятой, слэшу, вертикальной черте, точке с запятой
  const tokens = text
    .split(/[,/|;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  // Если токенов 1 и в нём пробелы вида "40 41 42 43" или "S M L XL" (не "One Size")
  const expandedTokens = [];
  for (const token of tokens) {
    if (/^one\s*size$/i.test(token)) {
      expandedTokens.push('One Size');
      continue;
    }
    if (/\s+/.test(token) && !/:/.test(token) && !/^\d{2}\s*[-–—]\s*\d{2}$/.test(token)) {
      const sub = token.split(/\s+/).filter(Boolean);
      const looksLikeSizeList = sub.every((s) => /^(\d{2}(?:\.5)?|XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL)$/i.test(s));
      if (looksLikeSizeList) {
        expandedTokens.push(...sub);
        continue;
      }
    }
    expandedTokens.push(token);
  }

  const seen = new Set();
  const sizes = [];

  for (const token of expandedTokens) {
    // Поддержка диапазонов обуви: "40-44" или "40–44"
    const rangeMatch = token.match(/^(\d{2})\s*[-–—]\s*(\d{2})$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start >= 20 && end <= 52 && end >= start && end - start <= 15) {
        for (let n = start; n <= end; n++) {
          const s = String(n);
          if (!seen.has(s)) {
            seen.add(s);
            sizes.push({ size: s, stock: defaultStock });
          }
        }
        continue;
      }
    }

    // Поддержка формата "41:3" или "M:2"
    const [sizeRaw, stockRaw] = token.split(':').map((x) => (x ?? '').trim());
    const cleanSize = sizeRaw.replace(/^(размер|size)\s*/i, '').trim();
    if (!cleanSize) continue;

    const normalizedSize = /^(xxs|xs|s|m|l|xl|xxl|2xl|3xl|4xl)$/i.test(cleanSize)
      ? cleanSize.toUpperCase()
      : /^one\s*size$/i.test(cleanSize)
        ? 'One Size'
        : cleanSize;

    const stockNum = stockRaw !== undefined && stockRaw !== '' ? Number(stockRaw) : defaultStock;
    const stock = Number.isFinite(stockNum) && stockNum >= 0 ? Math.round(stockNum) : defaultStock;

    if (!seen.has(normalizedSize)) {
      seen.add(normalizedSize);
      sizes.push({ size: normalizedSize, stock });
    }
  }

  return sizes;
}

export function parseColorsLine(raw) {
  if (!raw) return [];
  // Разбиваем по запятой/слэшу/точке с запятой, но НЕ внутри скобок (...)
  const tokens = String(raw)
    .split(/[,/|;]+(?![^()]*\))/)
    .map((t) => t.trim())
    .filter(Boolean);

  const seen = new Set();
  const colors = [];

  for (const token of tokens) {
    let name = token;
    let photoIndex = null;
    let status = 'in_stock';

    // Поддержка скобок: "Черный (1)", "Серый (продано)", "Белый (3, предзаказ)"
    const parenMatch = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (parenMatch) {
      name = parenMatch[1].trim();
      const meta = parenMatch[2].toLowerCase();
      if (/продано|нет|sold|out/i.test(meta)) status = 'out_of_stock';
      else if (/предзаказ|preorder|под заказ/i.test(meta)) status = 'preorder';
      const numMatch = meta.match(/\d+/);
      if (numMatch) {
        const idx = Number(numMatch[0]) - 1;
        if (idx >= 0) photoIndex = idx;
      }
    } else {
      // Поддержка формата "Черный:1" или "Серый:продано"
      const colonMatch = name.match(/^([^:]+):(.+)$/);
      if (colonMatch) {
        name = colonMatch[1].trim();
        const meta = colonMatch[2].trim().toLowerCase();
        if (/продано|нет|sold|out/i.test(meta)) status = 'out_of_stock';
        else if (/предзаказ|preorder|под заказ/i.test(meta)) status = 'preorder';
        else if (/^\d+$/.test(meta)) {
          const idx = Number(meta) - 1;
          if (idx >= 0) photoIndex = idx;
        }
      }
    }

    name = name.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    // Делаем первую букву заглавной для аккуратного вида в Mini App
    const formatted = name.charAt(0).toUpperCase() + name.slice(1);
    colors.push({ name: formatted, status, photoIndex });
  }

  return colors;
}

export function resolveCategory(rawCategory, title = '', sizes = []) {
  const hay = String(rawCategory || '').toLowerCase().trim();
  if (hay) {
    for (const rule of CATEGORY_RULES) {
      if (rule.patterns.some((p) => hay.includes(p))) {
        return {
          supabaseCategory: rule.supabaseCategory,
          botCategory: rule.botCategory,
          explicit: true,
        };
      }
    }
  }

  // Если категория не указана явно — аккуратно угадываем по названию и размерам
  const titleLower = String(title || '').toLowerCase();
  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((p) => titleLower.includes(p))) {
      return {
        supabaseCategory: rule.supabaseCategory,
        botCategory: rule.botCategory,
        explicit: false,
      };
    }
  }

  const sizeValues = sizes.map((s) => String(s.size || ''));
  if (sizeValues.length > 0 && sizeValues.every((s) => /^\d{2}(?:\.5)?$/.test(s))) {
    const first = Number(sizeValues[0]);
    if (first >= 34 && first <= 48) {
      return { supabaseCategory: 'sneakers', botCategory: 'Кроссовки', explicit: false };
    }
  }

  if (sizeValues.length === 1 && /^one\s*size$/i.test(sizeValues[0])) {
    return { supabaseCategory: 'bags', botCategory: 'Аксессуары', explicit: false };
  }

  return { supabaseCategory: 'hoodies', botCategory: 'Одежда', explicit: false };
}

function splitBrandAndTitle(rawTitle, explicitBrand = '') {
  const clean = stripLeadingDecor(rawTitle);
  if (explicitBrand) {
    return { brand: explicitBrand.trim(), title: clean, fullName: clean };
  }

  // Пробуем разделить "Nike — Dunk Low" или "UGG - Lowmel"
  const sepMatch = clean.match(/^(.+?)\s+[—–-]\s+(.+)$/);
  if (sepMatch && sepMatch[1].trim().length >= 2 && sepMatch[2].trim().length >= 2) {
    const brand = sepMatch[1].trim();
    const title = sepMatch[2].trim();
    return { brand, title, fullName: `${brand} — ${title}` };
  }

  return { brand: '', title: clean, fullName: clean };
}

export function isSoldPost(rawText) {
  return SOLD_REGEX.test(String(rawText || ''));
}

/**
 * Разбирает текст/подпись поста из Telegram-канала.
 * Возвращает:
 *  - isProduct: boolean (false, если нет цены — обычные новости игнорируем)
 *  - hasPriceLabel: boolean (true, если встретилось слово "Цена:", но число не распозналось)
 *  - isSold: boolean (true, если есть ПРОДАНО / #продано)
 *  - name, brand, title, price, oldPrice, sizes, sizeStrings, category, supabaseCategory, description
 */
export function parseChannelPost(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();

  if (!text) {
    return { isProduct: false, hasPriceLabel: false, isSold: false, reason: 'empty_text' };
  }

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { isProduct: false, hasPriceLabel: false, isSold: false, reason: 'empty_text' };
  }

  // 1-я непустая строка — название товара
  const rawTitle = lines[0];
  let price = null;
  let oldPrice = null;
  let hasPriceLabel = false;
  let rawSizes = '';
  let rawCategory = '';
  let rawBrand = '';
  let rawColors = '';
  let isSold = isSoldPost(rawTitle);
  const descriptionLines = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const cleanLine = stripLeadingDecor(line);

    // Старая цена (опционально)
    const oldPriceMatch = cleanLine.match(/^(?:старая\s+цена|old\s+price)\s*[:\-–—]?\s*(.+)$/iu);
    if (oldPriceMatch) {
      oldPrice = extractNumericPrice(oldPriceMatch[1]);
      continue;
    }

    // Цена
    const priceMatch = cleanLine.match(/^(?:цена|price|стоимость)\s*[:\-–—]?\s*(.+)$/iu);
    if (priceMatch) {
      hasPriceLabel = true;
      price = extractNumericPrice(priceMatch[1]);
      continue;
    }

    // Размеры
    const sizesMatch = cleanLine.match(/^(?:размер(?:ы|ный\s+ряд)?|sizes?)\s*[:\-–—]?\s*(.+)$/iu);
    if (sizesMatch) {
      rawSizes = sizesMatch[1].trim();
      continue;
    }

    // Категория
    const catMatch = cleanLine.match(/^(?:категория|category)\s*[:\-–—]?\s*(.+)$/iu);
    if (catMatch) {
      rawCategory = catMatch[1].trim();
      continue;
    }

    // Бренд (опционально)
    const brandMatch = cleanLine.match(/^(?:бренд|brand)\s*[:\-–—]?\s*(.+)$/iu);
    if (brandMatch) {
      rawBrand = brandMatch[1].trim();
      continue;
    }

    // Цвет / Цвета (опционально) — здесь "(продано)" относится только к конкретному цвету, а не ко всему товару
    const colorMatch = cleanLine.match(/^(?:цвет(?:а|ов)?|расцветк(?:а|и)|colors?|colorway)\s*[:\-–—]?\s*(.+)$/iu);
    if (colorMatch) {
      rawColors = colorMatch[1].trim();
      continue;
    }

    // Проверяем маркер ПРОДАНО / #продано в обычных строках поста
    if (isSoldPost(line)) {
      isSold = true;
    }

    // Пропускаем чисто служебную строку с "#продано" / "ПРОДАНО" из описания
    if (/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D#!\s]*(?:продано|sold)[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D#!\s]*$/iu.test(line)) {
      continue;
    }

    descriptionLines.push(line);
  }

  // Обычные новости/посты без цены игнорируем
  if (!price || price <= 0) {
    return {
      isProduct: false,
      hasPriceLabel,
      isSold,
      reason: hasPriceLabel ? 'invalid_price' : 'no_price',
      rawTitle: stripLeadingDecor(rawTitle),
    };
  }

  let sizes = parseSizesLine(rawSizes);
  if (sizes.length === 0) {
    sizes = [{ size: 'One Size', stock: 5 }];
  }

  const { brand, title, fullName } = splitBrandAndTitle(rawTitle, rawBrand);
  const { supabaseCategory, botCategory } = resolveCategory(rawCategory, fullName, sizes);
  const colors = parseColorsLine(rawColors);
  const colorway = colors.map((c) => c.name).join(', ');
  // Если указаны цвета и абсолютно все они помечены как проданные — скрываем весь товар
  if (!isSold && colors.length > 0 && colors.every((c) => c.status === 'out_of_stock')) {
    isSold = true;
  }
  const description = descriptionLines.join('\n').trim();

  return {
    isProduct: true,
    hasPriceLabel,
    isSold,
    name: fullName,
    brand,
    title: title || fullName,
    price,
    oldPrice: oldPrice && oldPrice > price ? oldPrice : null,
    sizes,
    sizeStrings: sizes.map((s) => s.size),
    colors,
    colorway,
    category: botCategory,
    supabaseCategory,
    description,
  };
}
