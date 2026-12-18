const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'functions/_lib/pricing.js'), 'utf8');

async function main() {
  const mod = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const defaults = mod.copyDefaults();
  assert.equal(defaults.minOrderRub, 300);
  assert.equal(defaults.charsPerPage, 1800);
  assert.equal(mod.validatePricing(defaults), true);

  const changed = structuredClone(defaults);
  changed.serviceBaseRub.translate = 900;
  changed.langMultiplier.en = 1.25;
  assert.equal(mod.validatePricing(changed), true);
  assert.equal(mod.mergePricing({ serviceBaseRub: { translate: 900 } }).serviceBaseRub.translate, 900);
  assert.equal(mod.mergePricing({ serviceBaseRub: { translate: -1 } }).serviceBaseRub.translate, 450);

  const invalid = structuredClone(defaults);
  invalid.termMultiplier.normal = '1.0';
  assert.equal(mod.validatePricing(invalid), false);
  invalid.termMultiplier.normal = 1;
  invalid.charsPerPage = 0;
  assert.equal(mod.validatePricing(invalid), false);

  const admin = fs.readFileSync(path.join(root, 'functions/api/admin/pricing.js'), 'utf8');
  const publicRoute = fs.readFileSync(path.join(root, 'functions/api/pricing.js'), 'utf8');
  assert.match(admin, /verifyCloudflareAccess\(request, env\)/);
  assert.match(admin, /request\.method === 'PUT'/);
  assert.match(admin, /INSERT INTO site_settings/);
  assert.match(admin, /pricing_table_unavailable/);
  assert.match(admin, /Не удалось сохранить тарифы\.', code: 'pricing_table_unavailable'/);
  assert.match(publicRoute, /request\.method !== 'GET'/);
  assert.doesNotMatch(publicRoute, /INSERT INTO|UPDATE site_settings/);
  const adminClient = fs.readFileSync(path.join(root, 'admin.js'), 'utf8');
  assert.match(adminClient, /error\.code = data\.code/);
  assert.match(adminClient, /error\.code === 'pricing_table_unavailable'/);
  assert.match(adminClient, /async function savePricing\(\)[\s\S]*?error\.code === 'pricing_table_unavailable'/);

  process.stdout.write('Pricing configuration tests: OK\\n');
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\\n`);
  process.exitCode = 1;
});
