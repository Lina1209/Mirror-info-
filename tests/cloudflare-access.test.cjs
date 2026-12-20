const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generateKeyPairSync, sign, webcrypto } = require('node:crypto');

globalThis.crypto = webcrypto;

const root = path.resolve(__dirname, '..');
const helperSource = fs.readFileSync(path.join(root, 'functions/_lib/access.js'), 'utf8');
let verifyCloudflareAccess;

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
jwk.kid = 'test-key-1';
const team = 'mirror-test';
const audience = 'mirror-test-audience';
const issuer = `https://${team}.cloudflareaccess.com`;

function b64url(value) {
  return Buffer.from(value).toString('base64url');
}

function makeToken(payloadOverrides = {}, signatureOverride = null) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: jwk.kid }));
  const payload = b64url(JSON.stringify({
    iss: issuer,
    aud: audience,
    sub: 'owner-test-subject',
    exp: Math.floor(Date.now() / 1000) + 300,
    ...payloadOverrides
  }));
  const signed = `${header}.${payload}`;
  const signature = signatureOverride || sign('RSA-SHA256', Buffer.from(signed), privateKey);
  return `${signed}.${b64url(signature)}`;
}

function request(token) {
  return new Request('https://mirror-info.pages.dev/api/admin/orders', {
    headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {}
  });
}

async function main() {
  ({ verifyCloudflareAccess } = await import(
    `data:text/javascript;base64,${Buffer.from(helperSource).toString('base64')}`
  ));

  assert.equal(
    await verifyCloudflareAccess(request(null), { CF_ACCESS_TEAM: team, CF_ACCESS_AUD: audience }),
    'access_token_missing',
    'Missing token must be rejected'
  );

  assert.equal(
    await verifyCloudflareAccess(request(makeToken({ exp: Math.floor(Date.now() / 1000) - 10 })), {
      CF_ACCESS_TEAM: team, CF_ACCESS_AUD: audience
    }),
    'access_token_expired',
    'Expired token must be rejected'
  );

  const validToken = makeToken({ aud: [audience, 'another-audience'], email: 'haritonova-lyudm@yandex.ru' });
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [jwk] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
  assert.equal(
    await verifyCloudflareAccess(request(validToken), { CF_ACCESS_TEAM: team, CF_ACCESS_AUD: audience }),
    null,
    'Correctly signed token with matching issuer and audience must pass'
  );

  assert.equal(
    await verifyCloudflareAccess(request(makeToken({ email: 'other@example.com' })), {
      CF_ACCESS_TEAM: team, CF_ACCESS_AUD: audience
    }),
    'access_email_not_allowed',
    'A correctly signed token for any other email must be rejected'
  );

  assert.equal(
    await verifyCloudflareAccess(request(makeToken({ email: 'HARITONOVA-LYUDM@YANDEX.RU' })), {
      CF_ACCESS_TEAM: team, CF_ACCESS_AUD: audience
    }),
    null,
    'The owner email comparison must be case-insensitive'
  );

  const forged = makeToken({}, Buffer.alloc(256, 7));
  assert.equal(
    await verifyCloudflareAccess(request(forged), { CF_ACCESS_TEAM: team, CF_ACCESS_AUD: audience }),
    'access_signature_invalid',
    'Forged signature must be rejected'
  );

  const adminRoute = fs.readFileSync(path.join(root, 'functions/api/admin/orders.js'), 'utf8');
  const telegramRoute = fs.readFileSync(path.join(root, 'functions/api/admin/telegram-chat-id.js'), 'utf8');
  assert.match(adminRoute, /verifyCloudflareAccess\(request, env\)/);
  assert.match(telegramRoute, /verifyCloudflareAccess\(request, env\)/);
  assert.doesNotMatch(telegramRoute, /Cf-Access-Jwt-Assertion'\)\s*\)/,
    'Telegram admin endpoint must not trust header presence alone');

  process.stdout.write('Cloudflare Access authentication tests: OK\\n');
}

main().catch(error => {
  process.stderr.write(`${error.stack || error}\\n`);
  process.exitCode = 1;
});
