import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { advanceDemoClock, createDemoGameClock } from '../scripts/demo-clock.mjs';
import { createLocalFoundingIdentity, localFoundingAuthorizationPath } from '../scripts/local-founding-identity.mjs';
import { createPlatform } from '../server/application.mjs';
import { createPostgresStorage } from '../server/postgres.mjs';

const origin = 'https://127.0.0.1:8790';
const host = new URL(origin).host;
const registration = '/api/leagues/founding';

function cookie(response, name) {
  return [response.headers['set-cookie']].flat().filter(Boolean)
    .find(value => value.startsWith(name + '='))?.split(';')[0];
}

async function visitChooser(identity, url, { method = 'GET', headers = {}, payload } = {}) {
  const request = Object.assign(Readable.from(payload ? [Buffer.from(payload)] : []), {
    method, url: url.pathname + url.search, headers: { host, ...headers }, socket: { remoteAddress: '127.0.0.1' },
  });
  const response = {
    writeHead(status, headers) { Object.assign(this, { status, headers }); },
    end(body) { this.body = body; },
  };
  await identity.handle(request, response);
  return response;
}

test('the local sign-in chooser enrolls eight demo managers through the signed account flow', async t => {
  await assert.rejects(createLocalFoundingIdentity('https://creasecraft.example:8790'), /loopback HTTPS/);
  await assert.rejects(createLocalFoundingIdentity('http://localhost:8790'), /loopback HTTPS/);
  await assert.rejects(createLocalFoundingIdentity('https://127.0.0.1:8787'), /separate loopback/);
  const identity = await createLocalFoundingIdentity(origin);
  const database = await PGlite.create();
  const directory = await mkdtemp(join(tmpdir(), 'creasecraft-clock-api-'));
  let wallTime = Date.now() + 365 * 24 * 60 * 60 * 1000;
  const wallClock = () => wallTime;
  const gameClock = createDemoGameClock(directory, wallClock);
  const app = await createPlatform({
    storage: await createPostgresStorage(database), closeStorage: () => database.close(),
    secureCookies: true, authProvider: identity.authProvider, gameClock,
  });
  t.after(async () => {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  });

  const start = () => app.inject({ url: '/api/auth/login?returnTo=%2F%23league', headers: { host } });
  let firstSession;
  let firstCsrfToken;
  let leagueCode;
  for (let manager = 1; manager <= 8; manager++) {
    const started = await start();
    assert.equal(started.statusCode, 303, started.body);
    const authorization = new URL(started.headers.location);
    assert.equal(authorization.origin, origin);
    assert.equal(authorization.pathname, localFoundingAuthorizationPath);
    if (manager === 1) {
      const page = await visitChooser(identity, authorization);
      assert.equal(page.status, 200);
      assert.equal(page.headers['Referrer-Policy'], 'same-origin');
      assert.equal((page.body.match(/name="manager"/g) ?? []).length, 12);
      assert.equal((await visitChooser(identity, authorization, { headers: { host: 'other.test' } })).status, 403);
      assert.equal((await visitChooser(identity, authorization, {
        method: 'POST', payload: 'manager=1', headers: { origin: 'https://other.test' },
      })).status, 403);
    }
    const chosen = await visitChooser(identity, authorization, {
      method: 'POST', payload: 'manager=' + manager, headers: { origin },
    });
    assert.equal(chosen.status, 303, chosen.body);
    const callback = new URL(chosen.headers.Location);
    const signedIn = await app.inject({
      url: callback.pathname + callback.search,
      headers: { host, cookie: cookie(started, '__Secure-creasecraft-login') },
    });
    assert.equal(signedIn.statusCode, 303, signedIn.body);
    assert.equal(signedIn.headers.location, '/#league');
    const session = cookie(signedIn, '__Host-creasecraft-account');
    assert.ok(session);
    if (manager === 1) firstSession = session;
    const account = (await app.inject({ url: '/api/account', headers: { host, cookie: session } })).json();
    assert.equal(account.account.displayName, 'Demo manager ' + manager);
    if (manager === 1) firstCsrfToken = account.csrfToken;
    const enrolled = await app.inject({
      method: 'POST', url: registration, headers: { host, cookie: session, origin, 'x-csrf-token': account.csrfToken },
      payload: { clubName: 'Demo club ' + manager, displayName: account.account.displayName },
    });
    assert.equal(enrolled.statusCode, 201, enrolled.body);
    assert.equal(enrolled.json().squad.length, 16);
    leagueCode = enrolled.json().code;
  }
  const summary = (await app.inject({ url: registration, headers: { host } })).json();
  assert.equal(summary.members, 8);
  assert.equal(summary.phase, 'scheduled');
  assert.ok(summary.startsAt > gameClock());
  const held = summary.startsAt - 10000;
  const signed = { host, cookie: firstSession };
  const mutation = { ...signed, origin, 'x-csrf-token': firstCsrfToken };
  const speed = (rate, headers = mutation) => app.inject({
    method: 'POST', url: registration + '/clock', headers, payload: { speed: rate },
  });
  assert.equal((await speed(2, { host, origin })).statusCode, 401);
  assert.equal((await speed(2, { ...signed, origin })).statusCode, 403);
  assert.equal((await speed(2, { ...mutation, origin: 'https://other.test' })).statusCode, 403);
  assert.equal((await speed(12)).statusCode, 400);
  const leagueUrl = '/api/leagues/' + leagueCode;
  const before = (await app.inject({ url: leagueUrl, headers: signed })).json();
  const fixtureId = before.fixture.id;
  const otherFixture = before.schedule.find(row => row.kickoffAt === summary.startsAt && ![row.homeId, row.awayId].includes(before.clubId));
  const autoRun = (id, headers = mutation) => app.inject({
    method: 'POST', url: registration + '/clock', headers, payload: { action: 'next-match', fixtureId: id },
  });
  assert.equal((await autoRun(fixtureId, { host, origin })).statusCode, 401);
  assert.equal((await autoRun(otherFixture.id)).statusCode, 409);
  const stopAt = summary.startsAt - 120000;
  const beforeRun = gameClock();
  const automatic = await autoRun(fixtureId);
  assert.equal(automatic.statusCode, 200, automatic.body);
  assert.deepEqual(automatic.json(), { now: beforeRun, running: true, speed: 1000, pauseAt: stopAt });
  wallTime += Math.ceil((stopAt - beforeRun) / 1000) + 10000;
  const stopped = (await app.inject({ url: registration, headers: { host } })).json();
  assert.deepEqual(stopped.gameTime, { now: stopAt, running: false, speed: 0, pauseAt: stopAt });
  assert.equal(stopped.startsAt, summary.startsAt);

  await advanceDemoClock(directory, new Date(held).toISOString(), wallClock);
  assert.deepEqual((await speed(100)).json(), { now: held, running: true, speed: 100, pauseAt: null });
  assert.deepEqual((await speed(1000)).json(), { now: held, running: true, speed: 1000, pauseAt: null });
  const fixtureUrl = leagueUrl + '/fixtures/' + fixtureId;
  const fixture = async () => {
    const response = await app.inject({ url: fixtureUrl, headers: signed });
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  wallTime += 9;
  assert.notEqual((await fixture()).fixture.status, 'live');
  wallTime += 1;
  const kickoff = await fixture();
  assert.equal(kickoff.fixture.status, 'live');
  assert.equal((await autoRun(fixtureId)).statusCode, 409);
  assert.equal(kickoff.spectating.events.length, 0);
  wallTime += 5;
  const firstBall = await fixture();
  assert.equal(firstBall.spectating.events.length, 1);
  assert.equal(firstBall.spectating.events[0].crease.batters.length, 2);
  const paused = summary.startsAt + 5000;
  assert.deepEqual((await speed(0)).json(), { now: paused, running: false, speed: 0, pauseAt: null });
  wallTime += 5000;
  assert.equal((await fixture()).spectating.events.length, 1);
  assert.deepEqual((await speed(1)).json(), { now: paused, running: true, speed: 1, pauseAt: null });
  wallTime += 5000;
  assert.equal((await fixture()).spectating.events.length, 2);

  await advanceDemoClock(directory, new Date(summary.startsAt + 3600000).toISOString(), wallClock);
  const beforeNext = (await app.inject({ url: leagueUrl, headers: signed })).json();
  const next = beforeNext.schedule.find(row => !row.result && [row.homeId, row.awayId].includes(beforeNext.clubId));
  const nextPause = next.kickoffAt - 120000;
  const startedNext = (await autoRun(next.id)).json();
  assert.equal(startedNext.pauseAt, nextPause);
  wallTime += Math.ceil((nextPause - startedNext.now) / 1000) + 10000;
  const afterNext = (await app.inject({ url: leagueUrl, headers: signed })).json();
  const savedFixtures = state => state.schedule.map(({ id, homeId, awayId, orderLockAt, kickoffAt, result }) =>
    [id, homeId, awayId, orderLockAt, kickoffAt, result]);
  assert.deepEqual(afterNext.gameTime, { now: nextPause, running: false, speed: 0, pauseAt: nextPause });
  assert.deepEqual(savedFixtures(afterNext), savedFixtures(beforeNext));
  assert.equal(afterNext.schedule.find(row => row.id === next.id).status, 'scheduled');
  assert.equal(afterNext.matchweek.phase, 'ORDERS_LOCKED');
  await advanceDemoClock(directory, new Date(summary.startsAt + 14 * 24 * 60 * 60 * 1000).toISOString(), wallClock);
  const returning = await app.inject({ url: '/api/account', headers: { host, cookie: firstSession } });
  assert.equal(returning.json().account.displayName, 'Demo manager 1');
});
