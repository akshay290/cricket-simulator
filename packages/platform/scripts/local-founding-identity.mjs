import { createHash, generateKeyPair, randomBytes, sign } from 'node:crypto';
import { promisify } from 'node:util';
import { createOidcProvider } from '../server/oidc.mjs';

export const localFoundingAuthorizationPath = '/__founding-demo/authorize';
const tokenPath = '/__founding-demo/token';
const keysPath = '/__founding-demo/keys';
const clientId = 'creasecraftFoundingDemo';
const managers = Array.from({ length: 12 }, (_, index) => index + 1);
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const loopbackPeers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const randomValue = /^[A-Za-z0-9_-]{43}$/;

function demoOrigin(input) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || !loopbackHosts.has(url.hostname) || !url.port || url.port === '8787' ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The demo identity provider requires a separate loopback HTTPS origin.');
  }
  return url;
}

function send(response, status, body = '', extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=UTF-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    ...extraHeaders,
  });
  response.end(body);
}

function chooser(authorization) {
  const action = (authorization.pathname + '?' + authorization.searchParams.toString()).replaceAll('&', '&amp;');
  const choices = managers.map(manager =>
    `<button type="submit" name="manager" value="${manager}">Demo manager ${manager}</button>`
  ).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Demo sign-in · Creasecraft</title><style>
    :root{color-scheme:dark;font-family:system-ui,sans-serif;color:#edf5ed;background:#11221b}
    body{margin:0;padding:clamp(1rem,5vw,3rem);line-height:1.55}
    main{max-width:34rem;margin:auto;padding:clamp(1rem,4vw,2rem);background:#1c3429;border:1px solid #456353;border-radius:1rem}
    h1{font-size:clamp(1.55rem,5vw,2.15rem);line-height:1.2;margin:.25rem 0}
    p{color:#c8dbcb} form{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:.65rem}
    button{min-height:2.75rem;text-align:left;padding:.65rem .9rem;font:inherit;font-weight:650;color:#eef7ef;
    background:#254c3b;border:1px solid #638473;border-radius:.6rem;cursor:pointer}
    button:hover{background:#345e49} button:focus-visible{outline:2px solid #eed28a;outline-offset:2px}
    </style></head><body><main><h1>Choose a demo manager</h1>
    <p>Each manager can register one club. Use the same number to return to it. Managers 9 to 12 can test joining a later season.</p>
    <form action="${action}" method="post">${choices}</form>
    <p>This sign-in is for the local test league.</p></main></body></html>`;
}

export async function createLocalFoundingIdentity(input) {
  const publicUrl = demoOrigin(input);
  const { origin } = publicUrl;
  const redirectUri = new URL('/api/auth/callback', publicUrl).href;
  const clientSecret = randomBytes(32).toString('hex');
  const clientAuthorization = 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64');
  const { privateKey, publicKey } = await promisify(generateKeyPair)('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), alg: 'RS256', kid: 'demo' };
  const pending = new Map();

  const authProvider = await createOidcProvider({ publicOrigin: origin, issuer: origin, clientId, clientSecret }, {
    async customFetch(input, init) {
      const target = new URL(input);
      if (target.origin !== origin) return new Response(null, { status: 404 });
      if (target.pathname === '/.well-known/openid-configuration') {
        return Response.json({
          issuer: origin, authorization_endpoint: origin + localFoundingAuthorizationPath,
          token_endpoint: origin + tokenPath, jwks_uri: origin + keysPath,
          response_types_supported: ['code'], subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic'],
        });
      }
      if (target.pathname === keysPath) return Response.json({ keys: [jwk] });
      if (target.pathname !== tokenPath) return new Response(null, { status: 404 });

      const request = new Request(target, init);
      if (request.method !== 'POST' || request.headers.get('authorization') !== clientAuthorization) {
        return Response.json({ error: 'invalid_client' }, { status: 401 });
      }
      const fields = new URLSearchParams(await request.text());
      const code = fields.get('code');
      const flow = pending.get(code);
      pending.delete(code);
      if (!flow || flow.expiresAt <= Date.now() || fields.get('grant_type') !== 'authorization_code' ||
          fields.get('redirect_uri') !== redirectUri ||
          createHash('sha256').update(fields.get('code_verifier') ?? '').digest('base64url') !== flow.challenge) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 });
      }
      const now = Math.floor(Date.now() / 1000);
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      const unsigned = encode({ alg: 'RS256', kid: jwk.kid }) + '.' + encode({
        iss: origin, sub: 'demo-manager-' + flow.manager, aud: clientId, nonce: flow.nonce,
        name: 'Demo manager ' + flow.manager, email: 'manager-' + flow.manager + '@creasecraft-demo.test',
        email_verified: true, iat: now, exp: now + 300,
      });
      const signature = sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
      return Response.json({
        token_type: 'Bearer', access_token: randomBytes(32).toString('base64url'),
        id_token: unsigned + '.' + signature,
      });
    },
  });

  async function handle(request, response) {
    if (request.headers.host !== publicUrl.host || !loopbackPeers.has(request.socket.remoteAddress)) {
      return send(response, 403, 'Use the local demo address.');
    }
    const authorization = new URL(request.url, origin);
    if (authorization.origin !== origin || authorization.pathname !== localFoundingAuthorizationPath) {
      return send(response, 404, 'Demo sign-in page unavailable.');
    }
    const query = authorization.searchParams;
    const [state, nonce, challenge] = ['state', 'nonce', 'code_challenge'].map(key => query.get(key));
    if (query.get('client_id') !== clientId || query.get('redirect_uri') !== redirectUri ||
        query.get('response_type') !== 'code' || query.get('code_challenge_method') !== 'S256' ||
        ![state, nonce, challenge].every(value => randomValue.test(value ?? ''))) {
      return send(response, 400, 'Start a fresh sign-in from Creasecraft.');
    }
    if (request.method === 'GET') {
      return send(response, 200, chooser(authorization), { 'Referrer-Policy': 'same-origin' });
    }
    if (request.method !== 'POST') return send(response, 405, '', { Allow: 'GET, POST' });
    if (request.headers.origin !== origin || request.headers['sec-fetch-site'] === 'cross-site') {
      return send(response, 403, 'Choose a test manager from Creasecraft.');
    }

    const parts = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 256) return send(response, 413, 'The demo manager selection is too large.');
      parts.push(chunk);
    }
    const selected = new URLSearchParams(Buffer.concat(parts).toString()).getAll('manager');
    const manager = Number(selected[0]);
    if (selected.length !== 1 || !managers.includes(manager)) return send(response, 400, 'Choose a demo manager from 1 to 8.');

    const now = Date.now();
    for (const [code, flow] of pending) if (flow.expiresAt <= now) pending.delete(code);
    if (pending.size >= 96) return send(response, 429, 'Wait a moment before starting another sign-in.');
    const code = randomBytes(32).toString('base64url');
    pending.set(code, { challenge, nonce, manager, expiresAt: now + 120_000 });
    const callback = new URL(redirectUri);
    callback.search = new URLSearchParams({ code, state }).toString();
    return send(response, 303, '', { Location: callback.href });
  }

  return { authProvider, handle };
}
