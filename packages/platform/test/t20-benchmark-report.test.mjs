import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the default T20 comparison reports the whole IPL archive and separates temporal comparisons', () => {
  const script = fileURLToPath(new URL('../scripts/compare-t20-situations.mjs', import.meta.url));
  const report = JSON.parse(execFileSync(process.execPath, [script, '--worlds', '1', '--repetitions', '1',
    '--legacy', 't20-learned-v2.1', '--candidate', 't20-learned-v2.2', '--group', 'first.death.set-striker',
    '--group', 'first.powerplay.first-wicket-window.after.no-repeat'], { encoding: 'utf8' }));
  assert.deepEqual(report.observed.referenceSeasons.map(Number), [2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.equal(report.overall.reference.observed.matches, 475);
  assert.equal(report.overall.calibration.matches, 404);
  assert.equal(report.overall.holdout.matches, 71);
  assert.equal(report.overall.byEra.before2023.observed.matches, 194);
  assert.equal(report.overall.byEra.since2023.observed.matches, 281);
  assert.equal(Object.keys(report.overall.bySeason).length, 7);
  const powerplay = report.overall.reference.observed.firstPowerplayWickets;
  assert.equal(Object.values(powerplay).reduce((sum, group) => sum + group.matches, 0), 475);
  assert.equal(report.scenarios.length, 2);
  for (const row of report.scenarios) {
    const reference = row.reference.observed;
    assert.equal(Object.values(row.bySeason).reduce((sum, sample) => sum + (sample.observed?.balls ?? 0), 0), reference.balls);
    assert.equal(row.byEra.before2023.observed.balls + row.byEra.since2023.observed.balls, reference.balls);
    const expectedGap = Number((row.candidate.runsPerOver - reference.runsPerOver).toFixed(3));
    assert.equal(row.reference.candidateMinusObserved.runsPerOver, expectedGap);
  }
});
