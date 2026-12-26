import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { createPlatform } from '../server/application.mjs';
import { exportOnlineFiles } from '../server/online-files.mjs';
import { connectPostgres, createPostgresStorage } from '../server/postgres.mjs';

const require = createRequire(import.meta.url);
const { createGameServer, readOnlineFiles } = require('../../../server.js');

async function testDatabase() {
  const address = process.env.CREASECRAFT_TEST_DATABASE_URL;
  if (!address) return PGlite.create();
  const owner = await connectPostgres(address);
  try {
    await assert.rejects(connectPostgres(address), /Another Creasecraft instance/);
  } finally {
    await owner.close();
  }
  const connection = new pg.Client({ connectionString: address });
  await connection.connect();
  return { query: connection.query.bind(connection), close: () => connection.end() };
}

async function request(address, route, { cookie, body } = {}) {
  const headers = cookie ? { Cookie: cookie } : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(address + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

async function startLegacy(directory) {
  const server = createGameServer({ dataDir: directory });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    address: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

test('the React/Fastify platform imports saved clubs, retains sessions, and restarts from PostgreSQL', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'creasecraft-platform-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const oldServer = await startLegacy(directory);
  t.after(oldServer.close);

  const catalog = await request(oldServer.address, '/api/leagues');
  const [hostClub, guestClub] = catalog.data.teams;
  const creation = await request(oldServer.address, '/api/leagues', {
    body: { name: 'Migration Test League', displayName: 'Host Manager', clubId: hostClub.id, roundHours: 72 },
  });
  assert.equal(creation.status, 201, JSON.stringify(creation.data));
  const leagueAddress = `/api/leagues/${creation.data.code}`;
  const guest = await request(oldServer.address, leagueAddress + '/join', {
    body: { displayName: 'Guest Manager', clubId: guestClub.id },
  });
  assert.equal(guest.status, 201, JSON.stringify(guest.data));
  const oldRooms = await request(oldServer.address, '/api/status');
  const room = await request(oldServer.address, '/api/rooms', {
    body: { name: 'Room Host', teamId: oldRooms.data.formats.T20[0].id, format: 'T20' },
  });
  assert.equal(room.status, 201, JSON.stringify(room.data));
  const before = await readFile(join(directory, 'leagues', `${creation.data.code}.json`), 'utf8');
  assert.equal((await readdir(join(directory, 'leagues'))).length, 1);

  const database = await testDatabase();
  t.after(() => database.close());
  const original = readOnlineFiles(directory, { strict: true });
  const importer = await createPostgresStorage(database);
  assert.deepEqual(await importer.importFiles(original), { imported: 2, alreadyPresent: 0 });
  assert.deepEqual(await importer.importFiles(original), { imported: 0, alreadyPresent: 2 });
  const conflict = structuredClone(original);
  conflict.leagues.get(creation.data.code).revision++;
  await assert.rejects(importer.importFiles(conflict), /already has a different PostgreSQL snapshot/);

  const platform = await createPlatform({ storage: await createPostgresStorage(database) });
  t.after(() => platform.close());
  const address = await platform.listen({ host: '127.0.0.1', port: 0 });
  const html = await fetch(address).then(response => response.text());
  assert.match(html, /id="root"/);
  const existing = await request(address, leagueAddress, { cookie: creation.cookie });
  assert.equal(existing.status, 200);
  assert.equal(existing.data.revision, guest.data.revision);
  assert.equal((await request(address, leagueAddress, { cookie: guest.cookie })).status, 200);
  assert.equal((await request(address, `/api/rooms/${room.data.code}`, { cookie: room.cookie })).status, 200);
  const start = { cookie: creation.cookie, body: { revision: existing.data.revision, action: 'start-league' } };
  const races = await Promise.all([request(address, leagueAddress + '/actions', start), request(address, leagueAddress + '/actions', start)]);
  assert.deepEqual(races.map(result => result.status).sort(), [200, 409]);
  assert.equal(await readFile(join(directory, 'leagues', `${creation.data.code}.json`), 'utf8'), before);

  const restored = await createPostgresStorage(database);
  const restarted = await createPlatform({ storage: restored });
  t.after(() => restarted.close());
  const newAddress = await restarted.listen({ host: '127.0.0.1', port: 0 });
  const resumed = await request(newAddress, leagueAddress, { cookie: guest.cookie });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.data.phase, 'running');
  assert.equal(resumed.data.revision, existing.data.revision + 1);

  const rollbackPath = join(directory, 'rollback');
  await exportOnlineFiles(rollbackPath, restored);
  await assert.rejects(exportOnlineFiles(rollbackPath, restored), { code: 'EEXIST' });
  const rolledBack = await startLegacy(rollbackPath);
  t.after(rolledBack.close);
  const legacyResume = await request(rolledBack.address, leagueAddress, { cookie: guest.cookie });
  assert.deepEqual(legacyResume.data, resumed.data);
});
