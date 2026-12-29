import { config } from '../config.js';

function guessMimeAndExt(filePath = '') {
  const lower = String(filePath).toLowerCase();
  if (lower.endsWith('.png')) return { mime: 'image/png', ext: 'png' };
  if (lower.endsWith('.webp')) return { mime: 'image/webp', ext: 'webp' };
  if (lower.endsWith('.gif')) return { mime: 'image/gif', ext: 'gif' };
  return { mime: 'image/jpeg', ext: 'jpg' };
}

async function downloadTelegramFile(api, fileId) {
  const file = await api.getFile(fileId);
  if (!file?.file_path) {
    throw new Error(`Telegram не вернул file_path для file_id ${fileId}`);
  }

  const fileUrl = `https://api.telegram.org/file/bot${config.botToken}/${file.file_path}`;
  const res = await fetch(fileUrl);
  if (!res.ok) {
    throw new Error(`Не удалось скачать фото из Telegram (HTTP ${res.status})`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const { mime, ext } = guessMimeAndExt(file.file_path);

  return { buffer, mime, ext, filePath: file.file_path };
}

async function uploadToSupabaseStorage({ buffer, mime, ext, objectPath, bucket, apiKey }) {
  const uploadUrl = `${config.supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath}`;
  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': mime,
      'x-upsert': 'true',
    },
    body: buffer,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase Storage (${bucket}) HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  return `${config.supabaseUrl}/storage/v1/object/public/${bucket}/${objectPath}`;
}

async function uploadToCloudinary({ buffer, mime, ext }) {
  const form = new FormData();
  const blob = new Blob([buffer], { type: mime });
  form.append('file', blob, `product.${ext}`);
  form.append('upload_preset', config.cloudinaryUploadPreset);

  const res = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudinaryCloudName)}/image/upload`,
    { method: 'POST', body: form }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Cloudinary HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  if (!data?.secure_url) {
    throw new Error('Cloudinary не вернул secure_url');
  }
  return String(data.secure_url);
}

async function uploadToImgBB({ buffer }) {
  const form = new FormData();
  form.append('image', buffer.toString('base64'));

  const res = await fetch(
    `https://api.imgbb.com/1/upload?key=${encodeURIComponent(config.imgbbApiKey)}`,
    { method: 'POST', body: form }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`ImgBB HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const url = data?.data?.url || data?.data?.display_url;
  if (!url) {
    throw new Error('ImgBB не вернул URL изображения');
  }
  return String(url);
}

/**
 * Скачивает фото из Telegram (максимального разрешения) и загружает в публичное облачное хранилище.
 * Приоритет:
 * 1. Supabase Storage (product-images с service_role_key, либо dayz-uploads с anon_key)
 * 2. Cloudinary (если заданы CLOUDINARY_CLOUD_NAME и CLOUDINARY_UPLOAD_PRESET)
 * 3. ImgBB (если задан IMGBB_API_KEY)
 */
export async function uploadTelegramPhotoToCloud(api, fileId, { channelMessageId = 0, index = 0 } = {}) {
  const { buffer, mime, ext } = await downloadTelegramFile(api, fileId);
  const stamp = Date.now();
  const objectPath = `channel/msg-${channelMessageId}-${index + 1}-${stamp}.${ext}`;
  const errors = [];

  // 1. Supabase Storage — основной вариант (уже подключён в проекте Dayz Drop)
  if (config.supabaseUrl) {
    if (config.supabaseServiceRoleKey) {
      try {
        const url = await uploadToSupabaseStorage({
          buffer,
          mime,
          ext,
          objectPath,
          bucket: config.supabaseStorageBucket || 'product-images',
          apiKey: config.supabaseServiceRoleKey,
        });
        return { url, provider: `supabase:${config.supabaseStorageBucket || 'product-images'}` };
      } catch (err) {
        errors.push(err?.message || String(err));
      }
    }

    // Публичный бакет dayz-uploads разрешает анонимную загрузку (RLS Public insert dayz-uploads)
    if (config.supabaseAnonKey) {
      try {
        const url = await uploadToSupabaseStorage({
          buffer,
          mime,
          ext,
          objectPath,
          bucket: 'dayz-uploads',
          apiKey: config.supabaseAnonKey,
        });
        return { url, provider: 'supabase:dayz-uploads' };
      } catch (err) {
        errors.push(err?.message || String(err));
      }
    }
  }

  // 2. Резерв: Cloudinary
  if (config.cloudinaryCloudName && config.cloudinaryUploadPreset) {
    try {
      const url = await uploadToCloudinary({ buffer, mime, ext });
      return { url, provider: 'cloudinary' };
    } catch (err) {
      errors.push(err?.message || String(err));
    }
  }

  // 3. Резерв: ImgBB
  if (config.imgbbApiKey) {
    try {
      const url = await uploadToImgBB({ buffer });
      return { url, provider: 'imgbb' };
    } catch (err) {
      errors.push(err?.message || String(err));
    }
  }

  throw new Error(
    `Не удалось загрузить фото ни в одно облачное хранилище. Детали: ${errors.join(' | ') || 'хранилище не настроено'}`
  );
}

/**
 * Загружает массив Telegram file_id в облако и возвращает массив публичных HTTPS-ссылок.
 */
export async function uploadTelegramPhotosToCloud(api, fileIds, { channelMessageId = 0 } = {}) {
  const urls = [];
  const failed = [];
  let provider = '';

  for (let i = 0; i < fileIds.length; i++) {
    try {
      const res = await uploadTelegramPhotoToCloud(api, fileIds[i], {
        channelMessageId,
        index: i,
      });
      urls.push(res.url);
      provider = res.provider;
    } catch (err) {
      failed.push({ index: i, error: err?.message || String(err) });
      console.error(`[MediaUploader] Ошибка загрузки фото #${i + 1} (msg ${channelMessageId}):`, err?.message || err);
    }
  }

  return { urls, failed, provider };
}
