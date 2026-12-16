import { json } from '../_lib/orders.js';
import { copyDefaults, mergePricing } from '../_lib/pricing.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') {
    return json({ error: 'Метод не поддерживается.' }, 405);
  }
  if (!env.DB) return json({ pricing: copyDefaults(), source: 'default' });
  try {
    const row = await env.DB.prepare(
      "SELECT value FROM site_settings WHERE key = 'pricing' LIMIT 1"
    ).first();
    if (!row?.value) return json({ pricing: copyDefaults(), source: 'default' });
    const parsed = JSON.parse(row.value);
    return json({ pricing: mergePricing(parsed), source: 'saved' });
  } catch (error) {
    console.error('Public pricing read failed', error);
    return json({ pricing: copyDefaults(), source: 'default' });
  }
}
