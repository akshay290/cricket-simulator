import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../src/delivery-model.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
});
const { calculateDelivery, defaultScenario, deliveryBowlingStyle, pitchPresets } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≈ ${expected}`);
const sum = record => Object.values(record).reduce((total, probability) => total + probability, 0);

test('delivery lab preserves the verified neutral T20 reference and accuracy sensitivity', () => {
  const scenario = defaultScenario();
  const baseline = calculateDelivery(scenario);
  near(baseline.expectedBat, 1.37033135459);
  near(baseline.dismissals, .05316757393);
  near(baseline.wide, .02178453707);

  const accurate = calculateDelivery({ ...scenario, bowler: { ...scenario.bowler, accuracy: 60 } });
  near(accurate.expectedBat, 1.30846604197);
  near(accurate.dismissals, .05806480843);
  near(accurate.wide, .01862354401);
});

test('delivery lab conditions produce complete distributions and respect free hits and chase extras', () => {
  for (const format of ['T20', 'ODI', 'FC', 'TEST']) {
    for (const phase of [0, 1, 2]) {
      const scenario = defaultScenario();
      Object.assign(scenario.match, { format, phase, style: 'wrist', freeHit: 'yes', target: 1, intent: 'aggressive' });
      scenario.pitch = { ...pitchPresets.dry, dew: 40 };
      const result = calculateDelivery(scenario);
      near(sum(result.legalRows), 1);
      near(sum(result.noBallRows), 1);
      near(result.legal + result.wide + result.noBall, 1);
      assert.equal(result.noBallRows.dot, 1);
      assert.equal(result.wideStumping, 0);
      if (format === 'T20' || format === 'ODI') {
        assert.equal(result.conversion, 0);
        assert.equal(result.dismissals, result.legalRows.runOut);
      } else assert.ok(result.conversion > 0);
    }
  }
});

test('delivery lab scenarios and pitch presets stay independent of their sources', () => {
  const scenario = defaultScenario();
  Object.values(scenario).forEach(Object.freeze);
  Object.freeze(scenario);
  const baseline = calculateDelivery(scenario);
  const experiment = defaultScenario();
  experiment.pitch.seam = 90;
  experiment.batter.defence = 90;
  assert.notEqual(calculateDelivery(experiment).expectedBat, baseline.expectedBat);
  assert.deepEqual(calculateDelivery(scenario), baseline);
  assert.equal(pitchPresets.balanced.seam, 50);
  assert.equal(defaultScenario().batter.defence, 50);
  assert.equal(deliveryBowlingStyle('left-arm unorthodox'), 'wrist');
  assert.equal(deliveryBowlingStyle('off-spin'), 'finger');
  assert.equal(deliveryBowlingStyle('right-arm medium'), 'pace');
});
