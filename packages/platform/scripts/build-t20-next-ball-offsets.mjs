import { createWriteStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';

const { values } = parseArgs({ options: {
  rows: { type: 'string' }, output: { type: 'string' }, engine: { type: 'string' },
  samples: { type: 'string', default: '32' },
} });
if (!values.rows || !values.output) throw new Error('Supply --rows and --output.');
const samples = Number(values.samples);
if (!Number.isInteger(samples) || samples < 8 || samples > 256) throw new Error('Choose --samples between 8 and 256.');
const require = createRequire(import.meta.url);
const engine = require(values.engine ? resolve(values.engine) : '../../match-engine/dist/engine.js');

// A fixed, balanced reference, with top-order and tail roles rather than historical player identities.
const batScores = [74, 74, 73, 71, 68, 66, 60, 54, 40, 32, 25];
const ballScores = [26, 25, 30, 22, 46, 58, 64, 68, 69, 67, 66];
function referenceTeam(id) {
  return {
    id, name: id, battingIntent: 'Balanced',
    players: batScores.map((batting, index) => ({
      id: id + '-' + index, name: 'Reference ' + (index + 1), batting,
      bowling: ballScores[index], fielding: 60, keeping: index === 3 ? 77 : 10,
      form: 50, fatigue: 0, style: index === 9 ? 'Wrist Spin' : 'Pace',
    })),
  };
}
const match = engine.createMatch({
  home: referenceTeam('home'), away: referenceTeam('away'), seed: 211,
  engineVersion: 'v2', t20Calibration: 't20-situational-v2', format: 'T20', pitch: 'Balanced',
});
const bowlingTeam = engine.currentInnings(match).bowlingTeamId;
const numeric = ['balls', 'runs', 'wickets', 'inningsIndex', 'strikerBalls', 'nonStrikerBalls', 'partnershipBalls',
  'partnershipRuns', 'recentWickets6', 'recentWickets12', 'recentWicketWeight', 'strikerPosition', 'nonStrikerPosition'];
const bytes = await readFile(values.rows);
const [header, ...rows] = (values.rows.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8').trim().split(/\r?\n/);
const columns = new Map(header.split(',').map((name, index) => [name, index]));
for (const field of ['rowId', 'target', 'ballsSinceWicket', ...numeric]) {
  if (!columns.has(field)) throw new Error('Missing training column: ' + field);
}
const output = createWriteStream(values.output, { encoding: 'utf8' });
output.write('rowId,p0,p1,p2,p3,p4,p6,pW\n');
let buffer = '';
let count = 0;
for (const row of rows) {
  const cells = row.split(',');
  const id = cells[columns.get('rowId')];
  if (!/^[0-9]+:[0-1]:[0-9]+$/.test(id)) throw new Error('Invalid training row ID: ' + id);
  const blankAsNull = name => cells[columns.get(name)] === '' ? null : Number(cells[columns.get(name)]);
  const state = Object.fromEntries(numeric.map(name => [name, Number(cells[columns.get(name)])]));
  state.target = blankAsNull('target');
  state.ballsSinceWicket = blankAsNull('ballsSinceWicket');
  let seed = 5381;
  for (const character of id) seed = (Math.imul(seed, 33) + character.charCodeAt(0)) >>> 0;
  match.randomState = 1 + seed % 2147483646;
  const pace = engine.previewT20CleanOdds(match, state, bowlingTeam + '-8', samples);
  match.randomState = 1 + ((seed ^ 0xa3b19535) >>> 0) % 2147483646;
  const spin = engine.previewT20CleanOdds(match, state, bowlingTeam + '-9', samples);
  const odds = pace.map((value, index) => (.68 * value + .32 * spin[index]).toFixed(9));
  buffer += id + ',' + odds.join(',') + '\n';
  if (++count % 1024 === 0) {
    if (!output.write(buffer)) await once(output, 'drain');
    buffer = '';
  }
}
output.end(buffer);
await finished(output);
console.error(JSON.stringify({ rows: count, samplesPerContact: samples, reference: 'Balanced situational-v2; synthetic XIs with a fixed pace/spin mix' }));
