import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

/**
 * Optional: pushes the generated interaction models to Amazon (Skill Management API), so that new
 * playlist names work by voice without touching the Alexa Developer Console.
 * Needs SKILL_ID + ASK_CLIENT_ID / ASK_CLIENT_SECRET / ASK_REFRESH_TOKEN (see docs/SKILL-SETUP.md).
 */
export const smapiConfigured = () => !!(config.skillId && config.askClientId && config.askClientSecret && config.askRefreshToken);

const API = 'https://api.amazonalexa.com';
const hashFile = () => path.join(config.dataDir, 'model-hash.json');
let token = { value: '', exp: 0 };

async function accessToken() {
  if (token.value && token.exp > Date.now() + 60000) return token.value;
  const res = await fetch('https://api.amazon.com/auth/o2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: config.askRefreshToken,
      client_id: config.askClientId,
      client_secret: config.askClientSecret,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Amazon login failed (${res.status}) ${body.error_description || body.error || ''}`.trim());
  token = { value: body.access_token, exp: Date.now() + (body.expires_in || 3600) * 1000 };
  return token.value;
}

const readHashes = () => {
  try {
    return JSON.parse(fs.readFileSync(hashFile(), 'utf8'));
  } catch {
    return {};
  }
};

/**
 * Uploads every locale model whose content changed since the last upload (Amazon rebuilds it in the background).
 * -> { sent: [locale], unchanged: [locale] }; throws on the first failure.
 */
export async function syncModels(models) {
  const hashes = readHashes();
  const sent = [];
  const unchanged = [];
  const bearer = await accessToken();
  for (const [locale, model] of Object.entries(models)) {
    const body = JSON.stringify(model);
    const h = crypto.createHash('sha256').update(body).digest('hex');
    if (hashes[locale] === h) {
      unchanged.push(locale);
      continue;
    }
    const res = await fetch(`${API}/v1/skills/${config.skillId}/stages/development/interactionModel/locales/${locale}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body,
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`${locale}: Amazon answered ${res.status} ${text}`);
    }
    hashes[locale] = h;
    sent.push(locale);
  }
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(hashFile(), JSON.stringify(hashes));
  } catch {}
  return { sent, unchanged };
}
