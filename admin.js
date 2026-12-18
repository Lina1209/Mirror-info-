document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const container = document.getElementById('adminOrdersContainer');
  const message = document.getElementById('adminMessage');
  const refreshButton = document.getElementById('refreshOrders');
  const pricingForm = document.getElementById('adminPricingForm');
  const pricingMessage = document.getElementById('pricingMessage');
  const savePricingButton = document.getElementById('savePricing');
  const resetPricingButton = document.getElementById('resetPricing');
  const statuses = ['Новая', 'В работе', 'Выполнена', 'Отменена'];
  const cloudAdmin = 'https://mirror-info.pages.dev/admin.html';
  const defaults = {
    minOrderRub: 300, charsPerPage: 1800,
    serviceBaseRub: { translate: 450, convert: 220, edit: 280 },
    langMultiplier: { ru: 1, en: 1, kk: 1.05, uk: 1, de: 1.15, fr: 1.15, es: 1.15, it: 1.15, tr: 1.2, 'zh-CN': 1.45, ja: 1.5, ko: 1.45, ar: 1.5, he: 1.45 },
    formatMultiplier: { text: 1, document: 1.2, scan: 1.35 },
    termMultiplier: { normal: 1, urgent: 1.4, express: 1.8 }
  };
  let currentPricing = null;
  if (!container) return;

  function showMessage(text, isError = false) {
    if (!message) return;
    message.textContent = '';
    message.classList.remove('hidden');
    message.classList.toggle('mk-alert', isError);
    message.classList.toggle('mk-success', !isError);
    message.append(document.createTextNode(text));
  }
  function showPricingMessage(text, isError = false) {
    if (!pricingMessage) return;
    pricingMessage.textContent = text;
    pricingMessage.classList.remove('hidden', 'mk-alert', 'mk-success');
    pricingMessage.classList.add(isError ? 'mk-alert' : 'mk-success');
  }
  function showMissingApi() {
    container.replaceChildren();
    if (!message) return;
    message.textContent = '';
    message.classList.remove('hidden');
    message.classList.add('mk-alert');
    message.classList.remove('mk-success');
    message.append(document.createTextNode('На этом адресе нет сервера заявок. Панель работает на Cloudflare: '));
    const link = document.createElement('a');
    link.href = cloudAdmin; link.className = 'underline'; link.textContent = cloudAdmin;
    message.append(link);
  }
  function addText(parent, tag, label, value) {
    const row = document.createElement(tag);
    const strong = document.createElement('strong');
    strong.textContent = label;
    row.append(strong, document.createTextNode(` ${value || '—'}`));
    parent.appendChild(row);
  }
  function renderOrders(orders) {
    container.replaceChildren();
    if (!orders.length) {
      const empty = document.createElement('div');
      empty.className = 'mk-card p-6 text-center'; empty.textContent = 'Заявок пока нет.';
      container.appendChild(empty); return;
    }
    for (const order of orders) {
      const card = document.createElement('article'); card.className = 'mk-card p-5';
      const header = document.createElement('div');
      header.className = 'flex flex-wrap justify-between items-center gap-3 pb-3 border-b';
      const title = document.createElement('strong');
      title.textContent = `#${order.id} · ${order.name} (${order.email})`;
      const status = document.createElement('select'); status.className = 'mk-select';
      status.setAttribute('aria-label', `Статус заявки ${order.id}`);
      for (const value of statuses) {
        const option = document.createElement('option'); option.value = value; option.textContent = value;
        option.selected = value === order.status; status.appendChild(option);
      }
      status.addEventListener('change', async () => {
        status.disabled = true;
        try {
          await request('/api/admin/orders', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: order.id, status: status.value }) });
          order.status = status.value; showMessage('Статус заявки обновлён.');
        } catch (error) { showMessage(error.message, true); status.value = order.status; }
        finally { status.disabled = false; }
      });
      header.append(title, status); card.appendChild(header);
      addText(card, 'p', 'Услуга:', order.service); addText(card, 'p', 'Язык:', order.language);
      addText(card, 'p', 'Формат:', order.format); addText(card, 'p', 'Объём:', order.chars ? `${order.chars} символов` : '—');
      addText(card, 'p', 'Контакт:', order.phone); addText(card, 'p', 'Оплата:', order.payment);
      addText(card, 'p', 'Расчёт:', order.estimate); addText(card, 'p', 'Дата:', order.created_at);
      if (order.file_link) {
        try {
          const parsed = new URL(order.file_link);
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            const link = document.createElement('a'); link.href = parsed.href; link.target = '_blank';
            link.rel = 'noopener noreferrer'; link.className = 'underline'; link.textContent = 'Открыть файл клиента';
            card.appendChild(link);
          }
        } catch (_) {}
      }
      if (order.comment) addText(card, 'p', 'Комментарий:', order.comment);
      container.appendChild(card);
    }
  }
  async function request(url, options = {}) {
    const response = await fetch(url, { ...options, credentials: 'include', redirect: 'manual',
      headers: { Accept: 'application/json', ...options.headers } });
    if (response.type === 'opaqueredirect' || response.status === 302 || response.status === 401)
      throw new Error('Сессия Cloudflare Access истекла. Обновите страницу и войдите снова.');
    if (response.status === 404) { const missing = new Error('missing-api'); missing.code = 'missing-api'; throw missing; }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(data.error || `Ошибка сервера (${response.status}).`); error.code = data.code; throw error; }
    return data;
  }
  const groupLabels = {
    serviceBaseRub: ['Базовая цена услуги, RUB', { translate: 'Перевод', convert: 'Конвертация', edit: 'Редакция' }],
    langMultiplier: ['Коэффициенты языка', { ru: 'Русский', en: 'Английский', kk: 'Казахский', uk: 'Украинский', de: 'Немецкий', fr: 'Французский', es: 'Испанский', it: 'Итальянский', tr: 'Турецкий', 'zh-CN': 'Китайский', ja: 'Японский', ko: 'Корейский', ar: 'Арабский', he: 'Иврит' }],
    formatMultiplier: ['Коэффициенты формата', { text: 'Текст / TXT', document: 'Документ', scan: 'Скан / фото' }],
    termMultiplier: ['Коэффициенты срока', { normal: 'Обычный', urgent: 'Срочный', express: 'Экспресс' }]
  };
  function addPricingInput(parent, label, path, value, step = '0.01', min = '0.1', max = '10') {
    const wrap = document.createElement('label'); wrap.className = 'mk-field block';
    const caption = document.createElement('span'); caption.className = 'mk-label'; caption.textContent = label;
    const input = document.createElement('input'); input.className = 'mk-input'; input.type = 'number';
    input.step = step; input.min = min; input.max = max; input.value = String(value);
    input.dataset.pricingPath = path; input.required = true;
    wrap.append(caption, input); parent.appendChild(wrap);
  }
  function renderPricing(pricing) {
    currentPricing = structuredClone(pricing);
    pricingForm.replaceChildren();
    const basics = document.createElement('section'); basics.className = 'grid gap-3 sm:grid-cols-2';
    addPricingInput(basics, 'Минимальная стоимость заказа (RUB)', 'minOrderRub', pricing.minOrderRub, '1', '0', '100000000');
    addPricingInput(basics, 'Символов в стандартной странице', 'charsPerPage', pricing.charsPerPage, '1', '100', '100000');
    pricingForm.appendChild(basics);
    for (const [group, [heading, labels]] of Object.entries(groupLabels)) {
      const section = document.createElement('fieldset'); section.className = 'rounded-xl border p-4';
      const legend = document.createElement('legend'); legend.className = 'font-semibold px-2'; legend.textContent = heading;
      const grid = document.createElement('div'); grid.className = 'grid gap-3 sm:grid-cols-2';
      for (const [key, value] of Object.entries(pricing[group])) {
        const isPrice = group === 'serviceBaseRub';
        addPricingInput(grid, labels[key] || key, `${group}.${key}`, value, isPrice ? '1' : '0.01', isPrice ? '0' : '0.1', isPrice ? '10000000' : '10');
      }
      section.append(legend, grid); pricingForm.appendChild(section);
    }
  }
  function readPricingForm() {
    const next = structuredClone(currentPricing);
    for (const input of pricingForm.querySelectorAll('[data-pricing-path]')) {
      const value = Number(input.value);
      if (!input.value.trim() || !Number.isFinite(value) || value < Number(input.min) || value > Number(input.max)) {
        input.focus(); throw new Error('Проверьте все поля тарифов: значение вне допустимого диапазона.');
      }
      const parts = input.dataset.pricingPath.split('.');
      if (parts.length === 1) next[parts[0]] = value;
      else next[parts[0]][parts[1]] = value;
    }
    return next;
  }
  async function loadPricing() {
    try {
      const result = await request('/api/admin/pricing');
      renderPricing(result.pricing || defaults);
      if (result.source === 'default') showPricingMessage('Пока используются исходные значения. Сохраните тарифы после проверки.', false);
    } catch (error) {
      const migrationHint = error.code === 'pricing_table_unavailable' ? ' Примените миграцию 0002 в D1 и повторите попытку.' : '';
      showPricingMessage(error.message + migrationHint, true);
    }
  }
  async function savePricing() {
    savePricingButton.disabled = true;
    try {
      const pricing = readPricingForm();
      const result = await request('/api/admin/pricing', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pricing })
      });
      renderPricing(result.pricing); showPricingMessage('Тарифы сохранены. Публичный калькулятор использует новые значения.');
    } catch (error) {
      const migrationHint = error.code === 'pricing_table_unavailable' ? ' Примените миграцию 0002 в D1 и повторите попытку.' : '';
      showPricingMessage(error.message + migrationHint, true);
    } finally { savePricingButton.disabled = false; }
  }
  async function loadOrders() {
    container.textContent = 'Загружаем заявки…';
    if (message) message.classList.add('hidden');
    if (location.hostname.endsWith('github.io')) { showMissingApi(); return; }
    try { const result = await request('/api/admin/orders'); renderOrders(result.orders || []); }
    catch (error) {
      if (error && error.code === 'missing-api') { showMissingApi(); return; }
      container.replaceChildren(); showMessage(error.message || 'Не удалось загрузить заявки.', true);
    }
  }
  refreshButton?.addEventListener('click', loadOrders);
  savePricingButton?.addEventListener('click', savePricing);
  resetPricingButton?.addEventListener('click', () => renderPricing(defaults));
  loadOrders();
  loadPricing();
});
