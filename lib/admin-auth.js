const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_SUPABASE_URL = 'https://ybrwrqauestyfjigjngy.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_oQjPT4yvuRevEQtoKr8I-A_QVAPj2XV';
const AUTH_CACHE_TTL_MS = 60 * 1000;

let cachedCfg = null;
const verifiedAdminCache = new Map();

function getSupabasePublicConfig() {
  if (cachedCfg) return cachedCfg;
  const envUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const envKey = String(process.env.SUPABASE_ANON_KEY || '').trim();
  if (envUrl && envKey) {
    cachedCfg = { url: envUrl, anonKey: envKey };
    return cachedCfg;
  }
  try {
    const raw = fs.readFileSync(path.join(__dirname, '..', 'supabase-config.js'), 'utf8');
    const urlMatch = raw.match(/url:\s*['"]([^'"]+)['"]/);
    const keyMatch = raw.match(/anonKey:\s*['"]([^'"]+)['"]/);
    if (urlMatch && keyMatch) {
      cachedCfg = {
        url: urlMatch[1].trim().replace(/\/$/, ''),
        anonKey: keyMatch[1].trim(),
      };
      return cachedCfg;
    }
  } catch { /* ignore in bundled serverless env */ }
  cachedCfg = { url: DEFAULT_SUPABASE_URL, anonKey: DEFAULT_SUPABASE_ANON_KEY };
  return cachedCfg;
}

function isAuthorizedAdminUser(user) {
  if (!user || !user.id) return false;
  // 1. Проверяем защищённую серверную роль в app_metadata (нельзя подделать через signup / user_metadata)
  const appRole = String(user.app_metadata?.role || '').trim().toLowerCase();
  if (appRole === 'admin') return true;

  // 2. Опциональный белый список email-адресов администраторов из переменной окружения ADMIN_EMAILS
  const rawAllowlist = String(process.env.ADMIN_EMAILS || '').trim();
  if (rawAllowlist && user.email && user.email_confirmed_at) {
    const allowed = rawAllowlist.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    if (allowed.includes(String(user.email).trim().toLowerCase())) return true;
  }
  return false;
}

async function verifyAdminAuthHeader(authHeader) {
  const header = String(authHeader || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || token.length < 20) return null;

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cached = verifiedAdminCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) return cached.user;

  const cfg = getSupabasePublicConfig();
  if (!cfg) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const res = await fetch(`${cfg.url}/auth/v1/user`, {
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${token}`,
      },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      verifiedAdminCache.delete(tokenHash);
      return null;
    }
    const user = await res.json();
    if (isAuthorizedAdminUser(user)) {
      if (verifiedAdminCache.size >= 20) {
        const firstKey = verifiedAdminCache.keys().next().value;
        if (firstKey) verifiedAdminCache.delete(firstKey);
      }
      verifiedAdminCache.set(tokenHash, { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
      return user;
    }
    verifiedAdminCache.delete(tokenHash);
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  getSupabasePublicConfig,
  verifyAdminAuthHeader,
};
