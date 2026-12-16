(function (window) {
  'use strict';

  const FALLBACK_RATES = {
    RUB: 1, KZT: 5.2, USD: 0.011, EUR: 0.010,
    BYN: 0.035, UAH: 0.45, GBP: 0.0085, CNY: 0.078, TRY: 0.37
  };

  const AppAPI = {
    async translate(text, sourceLang = 'auto', targetLang = 'ru') {
      if (!text || !text.trim()) return text;
      if (sourceLang === targetLang) return text;

      // Use the project's own Argos/LibreTranslate engine for its installed
      // English/Russian directions. Other languages keep the existing fallback.
      const canUseOwnEngine =
        ['ru', 'en'].includes(targetLang) &&
        (sourceLang === 'auto' || ['ru', 'en'].includes(sourceLang));

      if (canUseOwnEngine) {
        try {
          const response = await fetch('/api/translate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ text, source: sourceLang, target: targetLang })
          });
          const result = await response.json().catch(() => ({}));
          if (response.ok && typeof result.translatedText === 'string' && result.translatedText.trim()) {
            return result.translatedText;
          }
        } catch (_) {
          // Keep the current translation path available if the self-hosted
          // Render service is sleeping or temporarily unreachable.
        }
      }

      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error('Сервис перевода временно недоступен.');
      const data = await response.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        return data[0].map((item) => (item && item[0]) || '').join('');
      }
      throw new Error('Не удалось получить перевод.');
    },

    async getExchangeRates() {
      try {
        const response = await fetch('https://open.er-api.com/v6/latest/RUB');
        if (!response.ok) throw new Error('Rates unavailable');
        const data = await response.json();
        if (data?.result === 'success' && data.rates) {
          return {
            rates: data.rates,
            isLive: true,
            updatedAt: new Date().toLocaleDateString('ru-RU')
          };
        }
      } catch (_) {
        // Use the clearly-labelled fallback rates if the rates service is unavailable.
      }
      return { rates: FALLBACK_RATES, isLive: false, updatedAt: 'базовый курс' };
    },

    async submitOrder(orderData) {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(orderData)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) {
        throw new Error(result.error || 'Не удалось отправить заявку. Попробуйте позже.');
      }
      return result;
    }
  };

  window.AppAPI = AppAPI;
})(window);
