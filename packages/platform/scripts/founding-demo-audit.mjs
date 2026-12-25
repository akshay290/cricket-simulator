import { createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';

export function createFoundingDemoAudit(directory) {
  const path = join(directory, 'game-audit.jsonl');
  let leagueRequests = 0;
  let warned = false;

  async function record(source, snapshot) {
    const { league, revision } = snapshot;
    if (!league?.founding) return;
    try {
      const { round, career, founding, lastMatchweek } = league;
      const completed = career.fixtures.filter(fixture => fixture.result);
      const activeMatches = Object.values(round?.matches ?? {});
      const row = {
        source,
        processId: process.pid,
        recordedAt: new Date().toISOString(),
        leagueRequests,
        members: Object.keys(league.members).length,
        phase: league.phase,
        revision,
        gameHash: createHash('sha256').update(JSON.stringify(league)).digest('hex'),
        season: career.season,
        round: career.round,
        orderLockAt: round?.orderLockAt ?? null,
        ordersLockedAt: round?.ordersLockedAt ?? null,
        kickoffAt: round?.kickoffAt ?? null,
        lastSettledAt: lastMatchweek?.closedAt ?? null,
        preparedMatches: activeMatches.filter(entry => entry.prepared).length,
        scheduledFixtures: career.fixtures.length,
        completedFixtures: completed.length,
        leagueResults: completed.filter(fixture => fixture.kind === 'league').length,
        cupResults: completed.filter(fixture => fixture.kind === 'cup').length,
        championId: founding.championId ?? null,
        cupWinnerId: founding.cupWinnerId ?? null,
        endedAt: founding.endedAt ?? null,
        archivedSeasons: (career.archives ?? []).map(archive => archive.season),
      };
      await appendFile(path, JSON.stringify(row) + '\n', { mode: 0o600 });
    } catch {
      if (!warned) console.warn('Could not write the local Founding demo audit file.');
      warned = true;
    }
  }

  return {
    noteLeagueRequest() {
      leagueRequests++;
    },
    async writeInitialState(storage) {
      for (const snapshot of storage.leagues.values()) await record('startup', snapshot);
    },
    wrapStorage(storage) {
      return {
        ...storage,
        async write(kind, snapshot) {
          const result = await storage.write(kind, snapshot);
          if (kind === 'league') await record('commit', snapshot);
          return result;
        },
      };
    },
  };
}
