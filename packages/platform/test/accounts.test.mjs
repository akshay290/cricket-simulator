import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import { createPlatform } from '../server/application.mjs';
import { createOidcProvider } from '../server/oidc.mjs';
import { createPostgresStorage } from '../server/postgres.mjs';

const origin = 'https://creasecraft.test';
const issuer = 'https://identity.test';
const clientId = 'game-test';
const callback = '/api/auth/callback';
const host = new URL(origin).host;

async function mockProvider() {
  const clientSecret = randomBytes(32).toString('hex');
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256' };
  const pending = new Map();
  const failures = [];
  let exchanges = 0;
  const oidcProvider = await createOidcProvider({ publicOrigin: origin, issuer, clientId, clientSecret }, {
    customFetch: async (url, init) => {
      const target = new URL(url);
      assert.equal(target.origin, issuer);
      if (target.pathname === '/.well-known/openid-configuration') {
        return Response.json({
          issuer, authorization_endpoint: issuer + '/start', token_endpoint: issuer + '/token',
          jwks_uri: issuer + '/keys', response_types_supported: ['code'],
          subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['client_secret_basic'],
        });
      }
      if (target.pathname === '/keys') return Response.json({ keys: [jwk] });
      assert.equal(target.pathname, '/token');
      const request = new Request(target, init);
      const fields = new URLSearchParams(await request.text());
      const flow = pending.get(fields.get('code'));
      assert.ok(flow);
      pending.delete(fields.get('code'));
      exchanges++;
      const authorization = request.headers.get('authorization');
      assert.ok(authorization?.startsWith('Basic '));
      const [id, secret] = Buffer.from(authorization.slice(6), 'base64').toString('utf8').split(':');
      assert.ok(decodeURIComponent(id) === clientId && decodeURIComponent(secret) === clientSecret,
        'The token exchange authenticates the registered OAuth client.');
      assert.equal(fields.get('redirect_uri'), origin + callback);
      assert.equal(createHash('sha256').update(fields.get('code_verifier')).digest('base64url'), flow.challenge);
      const now = Math.floor(Date.now() / 1000);
      const header = { alg: 'RS256', kid: jwk.kid };
      const payload = {
        iss: issuer, sub: flow.subject, aud: clientId, email: flow.subject + '@example.test',
        email_verified: flow.verified, name: 'Cricket Manager', nonce: flow.nonce, iat: now, exp: now + 300,
      };
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
      const unsigned = encode(header) + '.' + encode(payload);
      const signature = sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
      return Response.json({ token_type: 'Bearer', access_token: 'test-access-token', id_token: unsigned + '.' + signature });
    },
  });
  function authorize(response, { subject = 'manager-1', verified = true, validNonce = true } = {}) {
    const redirect = new URL(response.headers.location);
    assert.equal(redirect.origin, issuer);
    assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(redirect.searchParams.get('response_type'), 'code');
    const code = 'code-' + redirect.searchParams.get('state');
    pending.set(code, {
      challenge: redirect.searchParams.get('code_challenge'), subject, verified,
      nonce: validNonce ? redirect.searchParams.get('nonce') : 'other-nonce',
    });
    return callback + '?' + new URLSearchParams({ code, state: redirect.searchParams.get('state') });
  }
  const testProvider = {
    ...oidcProvider,
    async complete(...args) {
      try {
        return await oidcProvider.complete(...args);
      } catch (error) {
        failures.push([error, error.cause].filter(Boolean).map(item => ({
          kind: item.code ?? item.name,
          location: item.stack?.split('\n').find(line => line.includes('accounts.test.mjs')) ?? item.stack?.split('\n')[1],
        })));
        throw error;
      }
    },
  };
  return { oidcProvider: testProvider, authorize, failures, get exchanges() { return exchanges; } };
}

function cookie(response, prefix) {
  const headers = [response.headers['set-cookie']].flat().filter(Boolean);
  return headers.find(value => value.startsWith(prefix))?.split(';')[0];
}

function send(app, url, { method = 'GET', cookies = [], csrfToken, body, requestOrigin } = {}) {
  const headers = { host };
  if (cookies.length) headers.cookie = cookies.join('; ');
  if (csrfToken) headers['x-csrf-token'] = csrfToken;
  if (method === 'POST') headers.origin = requestOrigin ?? origin;
  return app.inject({ method, url, headers, payload: body });
}

async function signIn(app, mock, options) {
  const start = await send(app, '/api/auth/login?returnTo=' + encodeURIComponent(options?.returnTo ?? '/#league'));
  assert.equal(start.statusCode, 303, start.body);
  const flow = cookie(start, '__Secure-creasecraft-login');
  assert.ok(flow);
  assert.match(start.headers['set-cookie'], /HttpOnly; Secure; SameSite=Lax/);
  const url = mock.authorize(start, options);
  const response = await send(app, url, { cookies: [flow] });
  return { response, url, flow, session: cookie(response, '__Host-creasecraft-account') };
}

test('OIDC verifies PKCE, nonce and browser state, rotates sessions and rejects cross-origin logout', async t => {
  const database = await PGlite.create();
  const mock = await mockProvider();
  let now = Date.now();
  const open = async () => createPlatform({
    storage: await createPostgresStorage(database), secureCookies: true, authProvider: mock.oidcProvider,
    clock: () => now,
  });
  const app = await open();
  t.after(async () => { await app.close(); await database.close(); });

  const visitor = await send(app, '/api/account');
  assert.deepEqual(visitor.json(), { configured: true, account: null, csrfToken: null });
  assert.equal(visitor.headers['cache-control'], 'no-store');
  const missingEmail = await signIn(app, mock, { verified: false });
  assert.equal(missingEmail.response.statusCode, 403, JSON.stringify(mock.failures));
  assert.equal(missingEmail.session, undefined);
  const invalidNonce = await signIn(app, mock, { validNonce: false });
  assert.equal(invalidNonce.response.statusCode, 401);
  assert.equal(invalidNonce.session, undefined);

  const start = await send(app, '/api/auth/login?returnTo=//other.test');
  const flow = cookie(start, '__Secure-creasecraft-login');
  const valid = mock.authorize(start);
  const wrongState = await send(app, valid.replace(/state=[^&]+/, 'state=invalid'), { cookies: [flow] });
  assert.equal(wrongState.statusCode, 400);
  const wrongBrowser = await send(app, valid);
  assert.equal(wrongBrowser.statusCode, 400);
  const replay = await Promise.all([send(app, valid, { cookies: [flow] }), send(app, valid, { cookies: [flow] })]);
  assert.deepEqual(replay.map(response => response.statusCode).sort(), [303, 400]);
  const signedIn = replay.find(response => response.statusCode === 303);
  assert.equal(signedIn.headers.location, '/');
  assert.equal(mock.exchanges, 3);
  const accountCookie = cookie(signedIn, '__Host-creasecraft-account');
  assert.ok(accountCookie, 'The successful callback issues an account cookie.');
  const headers = [signedIn.headers['set-cookie']].flat();
  assert.ok(headers.some(header => /^__Secure-creasecraft-login=;/.test(header) && /Max-Age=0/.test(header)));
  assert.ok(headers.some(header => /^__Host-creasecraft-account=/.test(header) && /Path=\/; HttpOnly; Secure; SameSite=Lax/.test(header)));

  const account = (await send(app, '/api/account', { cookies: [accountCookie] })).json();
  assert.equal(account.account.emailVerified, true);
  assert.equal(account.account.email, 'manager-1@example.test');
  assert.equal(account.account.issuer, undefined);
  assert.match(account.csrfToken, /^[a-f0-9]{64}$/);
  const rotatedStart = await send(app, '/api/auth/login');
  const rotated = await send(app, mock.authorize(rotatedStart), {
    cookies: [accountCookie, cookie(rotatedStart, '__Secure-creasecraft-login')],
  });
  assert.equal(rotated.statusCode, 303, rotated.body);
  const nextCookie = cookie(rotated, '__Host-creasecraft-account');
  assert.ok(nextCookie);
  assert.notEqual(nextCookie, accountCookie);
  assert.equal((await send(app, '/api/account', { cookies: [accountCookie] })).json().account, null);
  const nextProfile = (await send(app, '/api/account', { cookies: [nextCookie] })).json();
  assert.equal(nextProfile.account.id, account.account.id);
  assert.notEqual(nextProfile.csrfToken, account.csrfToken);
  assert.equal((await send(app, '/api/auth/logout', { method: 'POST', cookies: [nextCookie] })).statusCode, 403);
  assert.equal((await send(app, '/api/auth/logout', {
    method: 'POST', cookies: [nextCookie], csrfToken: nextProfile.csrfToken, requestOrigin: 'https://other.test',
  })).statusCode, 403);
  const logout = await send(app, '/api/auth/logout', { method: 'POST', cookies: [nextCookie], csrfToken: nextProfile.csrfToken });
  assert.equal(logout.statusCode, 200);
  assert.equal((await send(app, '/api/account', { cookies: [nextCookie] })).json().account, null);

  const delayed = await send(app, '/api/auth/login');
  now += 11 * 60 * 1000;
  const expired = await send(app, mock.authorize(delayed), { cookies: [cookie(delayed, '__Secure-creasecraft-login')] });
  assert.equal(expired.statusCode, 400);
});

test('an authenticated account can claim and resume an existing saved club across restarts', async t => {
  const database = await PGlite.create();
  const mock = await mockProvider();
  let app = await createPlatform({ storage: await createPostgresStorage(database), secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const catalog = (await send(app, '/api/leagues')).json();
  const description = { name: 'Account Migration League', displayName: 'Saved Manager', clubId: catalog.teams[0].id, roundHours: 72 };
  assert.deepEqual((await send(app, '/api/account')).json(), { configured: false, account: null, csrfToken: null });
  const legacy = await send(app, '/api/leagues', { method: 'POST', body: description });
  assert.equal(legacy.statusCode, 201, legacy.body);
  const leaguePath = '/api/leagues/' + legacy.json().code;
  const legacyCookie = cookie(legacy, 'creasecraft_league');
  assert.ok(legacyCookie);
  const recoveryKey = legacy.json().accessKey;
  await app.close();

  const restart = async () => createPlatform({
    storage: await createPostgresStorage(database), secureCookies: true, authProvider: mock.oidcProvider,
  });
  app = await restart();
  const login = await signIn(app, mock);
  assert.ok(login.session, login.response.body);
  const cookies = [legacyCookie, login.session];
  const { csrfToken } = (await send(app, '/api/account', { cookies })).json();
  assert.equal((await send(app, leaguePath, { cookies: [legacyCookie] })).statusCode, 200);
  assert.equal((await send(app, '/api/leagues', { method: 'POST', body: description })).statusCode, 401);
  assert.equal((await send(app, leaguePath + '/claim', { method: 'POST', cookies, body: {} })).statusCode, 403);
  const link = await send(app, leaguePath + '/claim', { method: 'POST', cookies, csrfToken, body: {} });
  assert.equal(link.statusCode, 200, link.body);
  assert.equal((await send(app, leaguePath, { cookies: [legacyCookie] })).statusCode, 401);
  const accountClub = await send(app, leaguePath, { cookies: [login.session] });
  assert.equal(accountClub.statusCode, 200, accountClub.body);
  assert.equal(accountClub.json().club.id, description.clubId);
  assert.equal((await send(app, leaguePath + '/resume', {
    method: 'POST', body: { clubId: description.clubId, key: recoveryKey },
  })).statusCode, 401);
  await app.close();
  app = await restart();
  assert.equal((await send(app, leaguePath, { cookies: [login.session] })).statusCode, 200);
  assert.equal((await send(app, leaguePath, { cookies: [legacyCookie] })).statusCode, 401);

  const second = await signIn(app, mock, { subject: 'manager-2' });
  assert.ok(second.session, second.response.body);
  const newCsrf = (await send(app, '/api/account', { cookies: [second.session] })).json().csrfToken;
  assert.equal((await send(app, leaguePath + '/claim', {
    method: 'POST', cookies: [second.session, legacyCookie], csrfToken: newCsrf, body: {},
  })).statusCode, 401);
  const created = await send(app, '/api/leagues', { method: 'POST', cookies: [second.session], csrfToken: newCsrf, body: description });
  assert.equal(created.statusCode, 201, created.body);
  const newLeaguePath = '/api/leagues/' + created.json().code;
  assert.equal((await send(app, newLeaguePath, { cookies: [second.session] })).statusCode, 200);
  assert.equal((await send(app, newLeaguePath, { cookies: [login.session] })).statusCode, 401);
});

test('verified Founding clubs register once and play on schedule across restarts', async t => {
  const database = await PGlite.create();
  const mock = await mockProvider();
  const route = '/api/leagues/founding';
  let now = Date.UTC(2027, 0, 4, 12);
  const open = async authProvider => createPlatform({
    storage: await createPostgresStorage(database), secureCookies: true, authProvider, clock: () => now,
  });
  let app = await open();
  t.after(async () => { await app.close(); await database.close(); });
  const post = (body, session = {}, options = {}) => send(app, route, { method: 'POST', body, ...session, ...options });
  const firstClub = { clubName: 'Bath Oaks', displayName: 'Manager 1' };
  assert.equal((await send(app, route)).json().enabled, false);
  assert.equal((await post(firstClub)).statusCode, 503);
  await app.close();

  app = await open(mock.oidcProvider);
  const publicStart = (await send(app, route)).json();
  assert.equal(publicStart.enabled, true);
  assert.equal(publicStart.capacity, 8);
  assert.equal(publicStart.phase, 'registration');
  assert.equal(publicStart.members, 0);
  assert.equal(publicStart.code, undefined);
  assert.equal((await post(firstClub)).statusCode, 401);
  const sessions = [];
  async function sessionFor(index) {
    const login = await signIn(app, mock, { subject: 'founding-manager-' + index });
    assert.equal(login.response.statusCode, 303, login.response.body);
    const cookies = [login.session];
    const { csrfToken } = (await send(app, '/api/account', { cookies })).json();
    return { cookies, csrfToken };
  }
  for (let index = 1; index <= 10; index++) sessions.push(await sessionFor(index));
  assert.equal((await post(firstClub, sessions[0], { csrfToken: undefined })).statusCode, 403);
  assert.equal((await post(firstClub, sessions[0], { requestOrigin: 'https://other.test' })).statusCode, 403);
  const repeated = await Promise.all([post(firstClub, sessions[0]), post(firstClub, sessions[0])]);
  assert.deepEqual(repeated.map(response => response.statusCode).sort(), [200, 201]);
  const first = repeated[0].json();
  assert.equal(first.club.name, firstClub.clubName);
  assert.equal(first.phase, 'lobby');
  assert.equal(first.squad.length, 16);
  assert.equal(first.accountLinked, true);
  assert.ok(first.schedule.every(fixture => fixture.kickoffAt == null));
  assert.equal(repeated[1].json().managerId, first.managerId);
  assert.ok(repeated.every(response => response.headers['set-cookie'] === undefined));
  assert.equal((await send(app, route)).json().code, undefined);
  assert.equal((await send(app, route, sessions[0])).json().code, first.code);
  assert.equal((await send(app, '/api/leagues/' + first.code + '/lobby')).statusCode, 404);
  assert.equal((await send(app, '/api/leagues/' + first.code + '/join', {
    method: 'POST', ...sessions[1], body: { clubId: 'bracken', displayName: 'Other Manager' },
  })).statusCode, 409);
  assert.equal((await post({ ...firstClub, clubName: 'bath oaks' }, sessions[1])).statusCode, 409);
  const leaguePath = '/api/leagues/' + first.code;
  const action = (session, snapshot, name, value) => send(app, leaguePath + '/actions', {
    method: 'POST', ...session, body: { revision: snapshot.revision, action: name, value },
  });
  assert.equal((await action(sessions[0], first, 'start-league')).statusCode, 403);

  const roster = await Promise.all(sessions.slice(1, 7).map((session, index) =>
    post({ clubName: 'Founding Club ' + (index + 2), displayName: 'Manager ' + (index + 2) }, session),
  ));
  assert.ok(roster.every(response => response.statusCode === 201), roster.map(response => response.body).join('\n'));
  assert.equal((await send(app, route)).json().members, 7);
  assert.equal((await send(app, route)).json().phase, 'registration');
  const eighth = await post({ clubName: 'Founding Club 8', displayName: 'Manager 8' }, sessions[7]);
  assert.equal(eighth.statusCode, 201, eighth.body);
  const entries = [...roster, eighth].map(response => response.json());
  assert.ok(entries.every(entry => entry.code === first.code && entry.squad.length === first.squad.length));
  assert.equal(new Set([first, ...entries].map(entry => entry.clubId)).size, 8);
  const summary = (await send(app, route)).json();
  assert.equal(summary.members, 8);
  assert.equal(summary.phase, 'scheduled');
  assert.ok(Number.isFinite(summary.startsAt));
  assert.equal(summary.code, undefined);
  assert.equal(summary.season, 1);
  assert.equal(summary.canQueue, true);
  assert.equal(summary.lowestDivision, 2);
  const newcomer = { clubName: 'Waiting Club', displayName: 'Manager 9' };
  const applications = await Promise.all([post(newcomer, sessions[8]), post(newcomer, sessions[8])]);
  assert.deepEqual(applications.map(reply => reply.statusCode).sort(), [200, 201]);
  const queued = { clubName: newcomer.clubName, season: 2, division: 2 };
  for (const response of applications) assert.deepEqual(response.json(), { queued });
  assert.deepEqual((await send(app, route, sessions[8])).json().queued, queued);
  assert.equal((await send(app, route, sessions[0])).json().queued, undefined);
  assert.equal((await send(app, route)).json().queued, undefined);
  assert.equal((await send(app, leaguePath, sessions[8])).statusCode, 401);
  assert.equal((await post({ ...newcomer, clubName: 'waiting club' }, sessions[9])).statusCode, 409);
  const unchangedFixtures = (await send(app, leaguePath, sessions[0])).json();
  assert.deepEqual(unchangedFixtures.schedule, entries[entries.length - 1].schedule);
  assert.equal(unchangedFixtures.members.length, 8);
  const { rows: [count] } = await database.query("SELECT count(*)::integer AS total FROM creasecraft_snapshots WHERE kind = 'league'");
  assert.equal(count.total, 1);

  await app.close();
  app = await open(mock.oidcProvider);
  const resumed = await send(app, '/api/leagues/' + first.code, sessions[0]);
  assert.equal(resumed.statusCode, 200, resumed.body);
  const pre = resumed.json();
  assert.equal(pre.clubId, first.clubId);
  assert.equal(pre.founding.startsAt, summary.startsAt);
  assert.equal(pre.fixture.format, 'T20');
  assert.equal(pre.matchweek.phase, 'OPEN');
  const { orderLockAt, kickoffAt } = pre.matchweek;
  assert.equal(new Date(kickoffAt).getUTCDay(), 6);
  assert.equal(new Date(kickoffAt).getUTCHours(), 18);
  assert.equal(kickoffAt - orderLockAt, 2 * 60 * 60 * 1000);
  assert.equal(pre.schedule.some(fixture => fixture.result), false);
  const submitted = await action(sessions[0], pre, 'orders', { format: 'T20', battingIntent: 'Cautious' });
  assert.equal(submitted.statusCode, 200, submitted.body);
  assert.equal((await action(sessions[0], submitted.json(), 'advance-round')).statusCode, 403);

  await app.close();
  now = orderLockAt;
  app = await open(mock.oidcProvider);
  const lockedSession = await sessionFor(1);
  const locked = (await send(app, leaguePath, lockedSession)).json();
  assert.equal(locked.matchweek.phase, 'ORDERS_LOCKED');
  assert.equal(locked.matchweek.kickoffAt, kickoffAt);
  assert.deepEqual(locked.gameTime, { now: orderLockAt, running: true });
  assert.equal(locked.schedule.some(fixture => fixture.result), false);
  const rejected = await action(lockedSession, locked, 'orders', { format: 'T20', battingIntent: 'Aggressive' });
  assert.equal(rejected.statusCode, 409, rejected.body);

  await app.close();
  now = kickoffAt + 15_000;
  app = await open(mock.oidcProvider);
  const livePath = leaguePath + '/fixtures/' + pre.fixture.id;
  const live = await send(app, livePath, lockedSession);
  assert.equal(live.statusCode, 200, live.body);
  assert.equal(live.json().fixture.status, 'live');
  assert.equal(live.json().fixture.result, null);
  assert.equal(live.json().spectating.events.length, 3);
  await app.close();

  now = kickoffAt + 60 * 60_000;
  app = await open(mock.oidcProvider);
  const sweepDeadline = Date.now() + 12_000;
  let roundBeforeAnyManagerReturns;
  do {
    const { rows } = await database.query(
      "SELECT payload->'league'->'career'->>'round' AS round FROM creasecraft_snapshots WHERE kind = 'league' AND code = $1",
      [first.code],
    );
    roundBeforeAnyManagerReturns = rows[0]?.round;
    if (roundBeforeAnyManagerReturns === '2') break;
    await delay(100);
  } while (Date.now() < sweepDeadline);
  assert.equal(roundBeforeAnyManagerReturns, '2', 'The server must settle fixtures without an API request.');

  const postMatchSession = await sessionFor(1);
  const settled = (await send(app, leaguePath, postMatchSession)).json();
  assert.equal(settled.round, 2);
  assert.equal(settled.schedule.filter(fixture => fixture.round === 1 && fixture.result).length, 4);
  assert.equal(settled.ledger.filter(entry => entry.category === 'Wages' && entry.round === 1).length, 1);
  const reread = (await send(app, leaguePath, postMatchSession)).json();
  assert.equal(reread.revision, settled.revision);
  assert.deepEqual(reread.ledger, settled.ledger);
  const fixturePath = leaguePath + '/fixtures/' + pre.fixture.id;
  const scoredMatch = await send(app, fixturePath, postMatchSession);
  assert.equal(scoredMatch.statusCode, 200, scoredMatch.body);
  assert.equal(scoredMatch.json().spectating.complete, true);

  assert.ok(Number.isFinite(summary.rolloverAt));
  await app.close();
  now = summary.rolloverAt;
  app = await open(mock.oidcProvider);
  const promotedSession = await sessionFor(9);
  const admitted = await post(newcomer, promotedSession);
  assert.equal(admitted.statusCode, 200, admitted.body);
  const starting = admitted.json();
  assert.equal(starting.code, first.code);
  assert.equal(starting.season, 2);
  assert.equal(starting.club.name, newcomer.clubName);
  assert.equal(starting.club.division, 2);
  assert.equal(starting.squad.length, 16);
  assert.equal(starting.lineups.T20.length, 11);
  assert.equal(starting.members.length, 9);
  const clubIdentities = clubs => Object.fromEntries(clubs.map(({ id, name, color, ground }) => [id, { name, color, ground }]));
  assert.deepEqual(clubIdentities(starting.clubs.filter(club => club.id !== starting.clubId)), clubIdentities(pre.clubs));
  const afterAdmission = (await send(app, route, promotedSession)).json();
  assert.equal(afterAdmission.code, first.code);
  assert.equal(afterAdmission.queued, undefined);

  const repeatFounder = await sessionFor(1);
  const retained = (await send(app, leaguePath, repeatFounder)).json();
  assert.equal(retained.clubId, first.clubId);
  assert.deepEqual(retained.squad.map(player => player.id), first.squad.map(player => player.id));
  const archived = await send(app, fixturePath, repeatFounder);
  assert.equal(archived.statusCode, 200, archived.body);
  assert.equal(archived.json().fixture.kickoffAt, scoredMatch.json().fixture.kickoffAt);
  assert.deepEqual(archived.json().fixture.result, scoredMatch.json().fixture.result);
  assert.deepEqual(archived.json().spectating, scoredMatch.json().spectating);
});
