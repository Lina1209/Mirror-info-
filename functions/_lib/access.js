function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(
    atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')),
    (char) => char.charCodeAt(0)
  );
}

function getCookie(request, name) {
  const cookies = request.headers.get('Cookie') || '';
  const item = cookies.split(';').map(value => value.trim())
    .find(value => value.startsWith(name + '='));
  return item ? item.slice(name.length + 1) : null;
}

/**
 * Verify the Cloudflare Access JWT cryptographically, not merely by checking
 * that the request contains a header with the expected name.
 *
 * Returns null for a valid token, otherwise a stable error code.
 */
const OWNER_EMAIL = 'haritonova-lyudm@yandex.ru';

async function verifyCloudflareAccess(request, env) {
  const team = env.CF_ACCESS_TEAM;
  const audience = env.CF_ACCESS_AUD;

  if (!team) return 'access_team_not_configured';
  if (!audience) return 'access_audience_not_configured';

  const token = request.headers.get('Cf-Access-Jwt-Assertion')
    || getCookie(request, 'CF_Authorization');

  if (!token) return 'access_token_missing';

  const parts = token.split('.');
  if (parts.length !== 3) return 'access_token_invalid';

  let header;
  let payload;

  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  } catch (_) {
    return 'access_token_invalid';
  }

  const issuer = `https://${team}.cloudflareaccess.com`;
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const now = Math.floor(Date.now() / 1000);

  if (payload.iss !== issuer) return 'access_issuer_mismatch';
  if (!audiences.includes(audience)) return 'access_audience_mismatch';
  if (!payload.sub) return 'access_subject_missing';
  if (!payload.exp || payload.exp <= now) return 'access_token_expired';
  if (payload.nbf && payload.nbf > now) return 'access_token_not_yet_valid';
  if (header.alg !== 'RS256' || !header.kid) return 'access_algorithm_invalid';

  try {
    const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
    if (!response.ok) return 'access_keys_unavailable';

    const certs = await response.json();
    const jwk = certs.keys?.find(key => key.kid === header.kid && key.kty === 'RSA');
    if (!jwk) return 'access_signing_key_not_found';

    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      decodeBase64Url(parts[2]),
      signed
    );

    if (!valid) return 'access_signature_invalid';

    // Only the explicitly designated owner may use privileged API routes.
    const email = String(payload.email || '').trim().toLowerCase();
    if (email !== OWNER_EMAIL) return 'access_email_not_allowed';

    return null;
  } catch (error) {
    console.error('Cloudflare Access verification failed', error);
    return 'access_verification_error';
  }
}

export { verifyCloudflareAccess };
