document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  const form = document.getElementById('orderForm');
  const statusWrap = document.getElementById('orderStatus');
  const statusText = statusWrap?.querySelector('span');
  const successWrap = document.getElementById('orderSuccess');
  const successText = document.getElementById('orderSuccessText');
  const submitButton = document.getElementById('orderSubmit');
  if (!form) return;

  // Honeypot field: real users never see or fill this field.
  const trap = document.createElement('input');
  trap.type = 'text';
  trap.name = 'website';
  trap.autocomplete = 'off';
  trap.tabIndex = -1;
  trap.setAttribute('aria-hidden', 'true');
  trap.style.cssText = 'position:absolute;left:-10000px;width:1px;height:1px;opacity:0';
  form.appendChild(trap);

  function showError(message) {
    if (!statusWrap || !statusText) return;
    statusText.textContent = message;
    statusWrap.classList.remove('hidden');
  }

  function saveLocalOrder(data, result) {
    try {
      const previous = JSON.parse(localStorage.getItem('mirror_translator_orders') || '[]');
      const orders = Array.isArray(previous) ? previous : [];
      const record = {
        id: String(result.id || Date.now()).slice(0, 64),
        status: 'Новая',
        service: String(data.orderService || 'Перевод текста').slice(0, 160),
        lang: String(data.orderLang || '').slice(0, 80),
        format: String(data.orderFormat || '').slice(0, 100),
        chars: Math.max(0, Math.min(2000000, Number.parseInt(data.orderChars, 10) || 0)),
        estimate: String(data.estimate || '').slice(0, 120),
        createdAt: new Date().toISOString()
      };
      const next = [record, ...orders.filter(item => String(item?.id) !== record.id)].slice(0, 50);
      localStorage.setItem('mirror_translator_orders', JSON.stringify(next));
      return true;
    } catch (_) {
      // The server has already accepted the order; local history is optional.
      return false;
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = Object.fromEntries(new FormData(form).entries());
    const estimate = document.getElementById('orderEstimate')?.textContent || '';
    data.estimate = estimate;

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.setAttribute('aria-busy', 'true');
    }
    if (statusWrap) statusWrap.classList.add('hidden');

    try {
      if (!window.AppAPI?.submitOrder) throw new Error('Сервис заявок временно недоступен.');
      const result = await window.AppAPI.submitOrder(data);
      const historySaved = saveLocalOrder(data, result);
      form.reset();
      if (successWrap) successWrap.classList.remove('hidden');
      if (successText) {
        const deliveryMessage = result.notificationsSent === false
          ? 'Заявка сохранена на сервере, но уведомление администратору задерживается.'
          : 'Заявка получена. Мы ответим по указанному адресу.';
        successText.textContent = historySaved
          ? `${deliveryMessage} Краткая история заявки сохранена на этом устройстве.`
          : `${deliveryMessage} Локальная история не сохранилась — номер заявки: ${result.id || 'уточните по email'}.`;
      }
      successWrap?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (error) {
      showError(error.message || 'Не удалось отправить заявку. Попробуйте ещё раз.');
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.removeAttribute('aria-busy');
      }
    }
  });
});
