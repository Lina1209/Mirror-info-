const DEFAULT_PRICING = Object.freeze({
  minOrderRub: 300,
  charsPerPage: 1800,
  serviceBaseRub: { translate: 450, convert: 220, edit: 280 },
  langMultiplier: { ru: 1, en: 1, kk: 1.05, uk: 1, de: 1.15, fr: 1.15, es: 1.15, it: 1.15, tr: 1.2, 'zh-CN': 1.45, ja: 1.5, ko: 1.45, ar: 1.5, he: 1.45 },
  formatMultiplier: { text: 1, document: 1.2, scan: 1.35 },
  termMultiplier: { normal: 1, urgent: 1.4, express: 1.8 }
});

function copyDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_PRICING));
}

function validNumber(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function validatePricing(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (!validNumber(value.minOrderRub, 0, 100000000)) return false;
  if (!validNumber(value.charsPerPage, 100, 100000)) return false;
  const groups = [
    ['serviceBaseRub', ['translate', 'convert', 'edit'], 0, 10000000],
    ['langMultiplier', Object.keys(DEFAULT_PRICING.langMultiplier), 0.1, 10],
    ['formatMultiplier', Object.keys(DEFAULT_PRICING.formatMultiplier), 0.1, 10],
    ['termMultiplier', Object.keys(DEFAULT_PRICING.termMultiplier), 0.1, 10]
  ];
  for (const [group, keys, min, max] of groups) {
    if (!value[group] || typeof value[group] !== 'object' || Array.isArray(value[group])) return false;
    for (const key of keys) if (!validNumber(value[group][key], min, max)) return false;
  }
  return true;
}

function mergePricing(value) {
  const defaults = copyDefaults();
  if (!value || typeof value !== 'object') return defaults;
  const merged = { ...defaults, ...value };
  for (const group of ['serviceBaseRub', 'langMultiplier', 'formatMultiplier', 'termMultiplier']) {
    merged[group] = { ...defaults[group], ...(value[group] || {}) };
  }
  return validatePricing(merged) ? merged : defaults;
}

export { DEFAULT_PRICING, copyDefaults, mergePricing, validatePricing };
