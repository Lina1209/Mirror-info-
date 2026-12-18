import { json } from '../../_lib/orders.js';
import { verifyCloudflareAccess } from '../../_lib/access.js';
import { copyDefaults, mergePricing, validatePricing } from '../../_lib/pricing.js';

export async function onRequest({ request, env }) {
  const authError = await verifyCloudflareAccess(request, env);
  if (authError) return json({ error: 'Требуется авторизация.', code: authError }, 401);
  if (request.headers.get('Origin') && request.headers.get('Origin') !== new URL(request.url).origin) {
    return json({ error: 'Запрос отклонён.' }, 403);
  }
  if (!env.DB) return json({ error: 'База данных не настроена.' }, 503);

  if (request.method === 'GET') {
    try {
      const row = await env.DB.prepare(
        "SELECT value FROM site_settings WHERE key = 'pricing' LIMIT 1"
      ).first();
      if (!row?.value) return json({ pricing: copyDefaults(), source: 'default' });
      return json({ pricing: mergePricing(JSON.parse(row.value)), source: 'saved' });
    } catch (error) {
      console.error('Admin pricing read failed', error);
      return json({ error: 'Не удалось загрузить тарифы.', code: 'pricing_table_unavailable' }, 503);
    }
  }

  if (request.method === 'PUT') {
    let input;
    try { input = await request.json(); }
    catch (_) { return json({ error: 'Некорректный JSON.' }, 400); }
    if (!validatePricing(input?.pricing)) {
      return json({ error: 'Проверьте значения тарифов: они должны быть числами в допустимых пределах.' }, 400);
    }
    try {
      await env.DB.prepare(
        "INSERT INTO site_settings (key, value, updated_at) VALUES ('pricing', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
      ).bind(JSON.stringify(input.pricing)).run();
      return json({ ok: true, pricing: input.pricing });
    } catch (error) {
      console.error('Admin pricing save failed', error);
      return json({ error: 'Не удалось сохранить тарифы. Проверьте применение миграции базы данных.' }, 503);
    }
  }

  return json({ error: 'Метод не поддерживается.' }, 405);
}
