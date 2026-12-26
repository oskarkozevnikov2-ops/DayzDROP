const fs = require('fs');
const path = require('path');

const DEFAULT_SUPABASE_URL = 'https://ybrwrqauestyfjigjngy.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_oQjPT4yvuRevEQtoKr8I-A_QVAPj2XV';

let cachedCfg = null;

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

async function verifyAdminAuthHeader(authHeader) {
  const header = String(authHeader || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || token.length < 20) return null;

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
    if (!res.ok) return null;
    const user = await res.json();
    return user && user.id ? user : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  verifyAdminAuthHeader,
};
