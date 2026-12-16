import { json } from '../../_lib/orders.js';
import { verifyCloudflareAccess } from '../../_lib/access.js';

export async function onRequestGet({ request, env }) {
  const authError = await verifyCloudflareAccess(request, env);

  if (authError) {
    return json({ ok: false, error: 'Требуется авторизация.', code: authError }, 401);
  }

  if (!env.TELEGRAM_BOT_TOKEN) {
    return json({ ok: false, error: 'Токен не настроен.' }, 503);
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getUpdates`
    );

    const data = await response.json();

    if (!response.ok || !data.ok) {
      return json({
        ok: false,
        error: 'Telegram не вернул обновления. Проверьте настройки бота.'
      }, 502);
    }

    const chats = (data.result || [])
      .filter(item => item.message?.chat?.type === 'private')
      .map(item => ({
        chat_id: item.message.chat.id,
        username: item.message.from?.username || ''
      }));

    if (!chats.length) {
      return json({
        ok: false,
        error: 'Сообщение не найдено. Отправьте боту слово Тест.'
      });
    }

    return json({ ok: true, chats });
  } catch (_) {
    return json({
      ok: false,
      error: 'Не удалось связаться с Telegram.'
    }, 502);
  }
}
