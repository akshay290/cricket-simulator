import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createFoundingDemoAudit } from '../scripts/founding-demo-audit.mjs';

test('Founding demo audit records only successful saves and omits participant details', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'creasecraft-demo-audit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const audit = createFoundingDemoAudit(directory);
  const existing = {
    revision: 8,
    credentials: { participant: 'private-session-data' },
    league: {
      founding: {},
      phase: 'running',
      members: { participant: { displayName: 'Private Name' } },
      round: { orderLockAt: 1000, kickoffAt: 2000, matches: {} },
      career: { round: 1, fixtures: [{ kind: 'league' }, { kind: 'cup' }] },
    },
  };
  let acceptWrite = true;
  const storage = audit.wrapStorage({
    leagues: new Map([['founding', existing], ['private', { league: { phase: 'running' } }]]),
    async write(kind, snapshot) {
      assert.ok(snapshot);
      if (!acceptWrite) throw new Error('Save failed');
      return kind;
    },
  });
  await audit.writeInitialState(storage);
  audit.noteLeagueRequest();
  audit.noteLeagueRequest();
  await storage.write('room', existing);
  const locked = structuredClone(existing);
  locked.revision++;
  locked.league.round.ordersLockedAt = 1000;
  locked.league.round.matches.first = { prepared: true };
  assert.equal(await storage.write('league', locked), 'league');
  const completed = structuredClone(locked);
  completed.revision++;
  completed.league.career.fixtures[0].result = {};
  completed.league.career.fixtures[1].result = {};
  completed.league.lastMatchweek = { closedAt: 2000 };
  await storage.write('league', completed);
  acceptWrite = false;
  await assert.rejects(storage.write('league', completed), /Save failed/);

  const content = await readFile(join(directory, 'game-audit.jsonl'), 'utf8');
  assert.doesNotMatch(content, /private-session-data|Private Name/);
  const rows = content.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(rows.map(row => [row.source, row.revision, row.leagueRequests]), [
    ['startup', 8, 0], ['commit', 9, 2], ['commit', 10, 2],
  ]);
  assert.equal(rows[0].gameHash, createHash('sha256').update(JSON.stringify(existing.league)).digest('hex'));
  assert.notEqual(rows[0].gameHash, rows[2].gameHash);
  assert.equal(rows[1].ordersLockedAt, 1000);
  assert.equal(rows[1].preparedMatches, 1);
  assert.equal(rows[1].completedFixtures, 0);
  assert.equal(rows[2].leagueResults, 1);
  assert.equal(rows[2].cupResults, 1);
  assert.equal(rows[2].lastSettledAt, 2000);
});
