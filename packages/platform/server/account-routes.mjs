import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const sessionCookie = '__Host-creasecraft-account';
const flowCookie = '__Secure-creasecraft-login';
const callbackPath = '/api/auth/callback';
const sessionAge = 12 * 60 * 60;
const flowAge = 10 * 60;
const tokenPattern = /^[a-f0-9]{64}$/;

function token() {
  return randomBytes(32).toString('hex');
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function readCookie(request, key) {
  const found = (request.headers.cookie ?? '').split(';').map(item => item.trim())
    .filter(item => item.startsWith(key + '='));
  if (found.length !== 1) return null;
  const value = found[0].slice(key.length + 1);
  return tokenPattern.test(value) ? value : null;
}

function cookie(key, value, path, age) {
  return `${key}=${value}; Path=${path}; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}

function safeReturn(value, origin) {
  if (typeof value !== 'string' || value.length > 256 || !value.startsWith('/') ||
      value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value)) return '/';
  const url = new URL(value, origin);
  return url.origin === origin && url.pathname === '/' ? url.pathname + url.search + url.hash : '/';
}

function readIdentity(candidate) {
  const { issuer, subject, email, emailVerified } = candidate;
  if (typeof issuer !== 'string' || !issuer || issuer.length > 512 ||
      typeof subject !== 'string' || !subject || subject.length > 255 ||
      typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email) ||
      /[\u0000-\u001f\u007f]/.test(email) || emailVerified !== true) return null;
  const displayName = (typeof candidate.displayName === 'string' ? candidate.displayName : '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || 'Manager';
  return { issuer, subject, email, displayName };
}

function noStore(reply) {
  reply.header('Cache-Control', 'no-store');
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  return reply;
}

function reject(reply, status, message) {
  return noStore(reply).code(status).send({ error: message });
}

export function registerAccountRoutes(app, { provider, store, clock }) {
  const configured = Boolean(provider);
  const requests = new Map();
  const origin = provider?.origin;
  const host = origin ? new URL(origin).host : null;
  const accountState = session => ({
    configured,
    account: session?.account ?? null,
    csrfToken: session?.csrfToken ?? null,
  });

  function allowedHost(request) {
    return request.headers.host?.toLowerCase() === host;
  }

  async function authenticate(request) {
    if (!configured || !allowedHost(request)) return null;
    const secret = readCookie(request, sessionCookie);
    if (!secret) return null;
    const tokenHash = hash(secret);
    const account = await store.findAccount(tokenHash, clock());
    if (!account) return null;
    const csrfToken = createHmac('sha256', Buffer.from(secret, 'hex'))
      .update('creasecraft:account-csrf:v1').digest('hex');
    return { account, tokenHash, csrfToken };
  }

  function permitsMutation(request, session) {
    const provided = request.headers['x-csrf-token'];
    return Boolean(session && allowedHost(request) &&
      request.headers.origin === origin && request.headers['sec-fetch-site'] !== 'cross-site' &&
      typeof provided === 'string' && tokenPattern.test(provided) &&
      timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(session.csrfToken, 'hex')));
  }

  function rateLimited(request) {
    const now = clock();
    for (const [address, attempts] of requests) {
      if (attempts.until <= now) requests.delete(address);
    }
    const address = request.socket.remoteAddress;
    const attempts = requests.get(address) ?? { count: 0, until: now + 60_000 };
    if (attempts.count >= 60 || (!requests.has(address) && requests.size >= 1024)) return true;
    attempts.count++;
    requests.set(address, attempts);
    return false;
  }

  app.get('/api/account', async (request, reply) => {
    return noStore(reply).send(accountState(await authenticate(request.raw)));
  });

  app.get('/api/auth/login', { exposeHeadRoute: false }, async (request, reply) => {
    if (!configured) return reject(reply, 503, 'Account sign-in is unavailable on this server.');
    if (!allowedHost(request.raw) || request.headers['sec-fetch-site'] === 'cross-site') {
      return reject(reply, 403, 'Open Creasecraft from its configured address.');
    }
    if (rateLimited(request.raw)) return reject(reply, 429, 'Too many sign-in attempts. Try again in a minute.');
    const flow = await provider.begin();
    const secret = token();
    const now = clock();
    await store.saveFlow(hash(secret), {
      ...flow, expiresAt: now + flowAge * 1000,
      returnTo: safeReturn(request.query.returnTo, origin),
    }, now);
    return noStore(reply).header('Set-Cookie', cookie(flowCookie, secret, callbackPath, flowAge))
      .redirect(flow.authorization, 303);
  });

  app.get(callbackPath, { exposeHeadRoute: false }, async (request, reply) => {
    if (!configured) return reject(reply, 503, 'Account sign-in is unavailable on this server.');
    if (!allowedHost(request.raw)) return reject(reply, 403, 'Open Creasecraft from its configured address.');
    if (rateLimited(request.raw)) return reject(reply, 429, 'Too many sign-in attempts. Try again in a minute.');
    const secret = readCookie(request.raw, flowCookie);
    const url = new URL(request.raw.url, origin);
    const states = url.searchParams.getAll('state');
    if (!secret || states.length !== 1 || states[0].length > 128) {
      return reject(reply, 400, 'The sign-in request expired or was already used. Start again from Creasecraft.');
    }
    const flow = await store.takeFlow(hash(secret), states[0], clock());
    if (!flow) return reject(reply, 400, 'The sign-in request expired or was already used. Start again from Creasecraft.');
    const expiredFlow = cookie(flowCookie, '', callbackPath, 0);
    reply.header('Set-Cookie', expiredFlow);
    let identity;
    try {
      identity = readIdentity(await provider.complete(url.search, flow));
    } catch {
      // OAuth responses may carry credentials and personal data.
      request.log.warn({ event: 'oidc_callback_rejected', requestId: request.id }, 'Account sign-in was rejected');
      return reject(reply, 401, 'Sign-in failed. Start again from Creasecraft.');
    }
    if (!identity) return reject(reply, 403, 'Use an account with a verified email address.');
    const sessionSecret = token();
    const previous = readCookie(request.raw, sessionCookie);
    const now = clock();
    await store.createSession(identity, hash(sessionSecret), previous ? hash(previous) : null,
      now + sessionAge * 1000, now);
    // Fastify appends Set-Cookie headers, retaining the flow cookie expiry.
    return noStore(reply).header('Set-Cookie', cookie(sessionCookie, sessionSecret, '/', sessionAge))
      .redirect(safeReturn(flow.returnTo, origin), 303);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const session = await authenticate(request.raw);
    if (!session) return reject(reply, 401, 'Sign in to manage your account session.');
    if (!permitsMutation(request.raw, session)) return reject(reply, 403, 'Refresh the page before signing out.');
    await store.revoke(session.tokenHash);
    return noStore(reply).header('Set-Cookie', cookie(sessionCookie, '', '/', 0)).send({ ok: true });
  });

  return { configured, authenticate, permitsMutation };
}
