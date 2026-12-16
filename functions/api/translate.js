import { json } from '../_lib/orders.js';

const DEFAULT_ENGINE_URL = 'https://libretranslate-engine-lina.onrender.com';
const ENGINE_LANGUAGES = new Set(['en', 'ru']);
const MAX_TEXT_LENGTH = 5000;
const TIMEOUT_MS = 8000;

export async function onRequestPost({ request, env }) {
  let input;
  try {
    const length = Number(request.headers.get('content-length') || 0);
    if (length > 24_000) return json({ ok: false, error: 'Слишком большой запрос.' }, 413);
    input = await request.json();
  } catch (_) {
    return json({ ok: false, error: 'Некорректный запрос.' }, 400);
  }

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return json({ ok: false, error: 'Некорректный запрос.' }, 400);
  }

  const text = typeof input.text === 'string' ? input.text : '';
  const source = String(input.source || 'auto');
  const target = String(input.target || 'ru');

  if (!text.trim()) return json({ ok: false, error: 'Нет текста для перевода.' }, 400);
  if (text.length > MAX_TEXT_LENGTH) {
    return json({ ok: false, error: 'Фрагмент превышает лимит собственного переводчика.' }, 413);
  }
  if (!['auto', ...ENGINE_LANGUAGES].includes(source) || !ENGINE_LANGUAGES.has(target)) {
    return json({ ok: false, error: 'Это языковое направление не установлено на собственном сервере.' }, 422);
  }
  if (source === target) return json({ ok: true, translatedText: text, provider: 'identity' });

  const configuredUrl = String(env.LIBRETRANSLATE_URL || DEFAULT_ENGINE_URL).trim();
  let endpoint;
  try {
    endpoint = new URL(configuredUrl);
    if (endpoint.protocol !== 'https:') throw new Error('HTTPS required');
    endpoint.pathname = endpoint.pathname.replace(/\/$/, '') + '/translate';
    endpoint.search = '';
    endpoint.hash = '';
  } catch (_) {
    return json({ ok: false, error: 'Адрес собственного переводчика настроен неверно.' }, 503);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const payload = {
      q: text,
      source,
      target,
      format: 'text'
    };
    if (env.LIBRETRANSLATE_API_KEY) payload.api_key = env.LIBRETRANSLATE_API_KEY;

    const response = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!response.ok) {
      return json({ ok: false, error: 'Собственный переводчик временно недоступен.' }, 502);
    }

    const data = await response.json().catch(() => null);
    if (typeof data?.translatedText !== 'string' || !data.translatedText.trim()) {
      return json({ ok: false, error: 'Собственный переводчик вернул пустой результат.' }, 502);
    }

    return json({
      ok: true,
      translatedText: data.translatedText,
      provider: 'LibreTranslate'
    });
  } catch (_) {
    return json({ ok: false, error: 'Собственный переводчик не ответил вовремя.' }, 502);
  } finally {
    clearTimeout(timeout);
  }
}
