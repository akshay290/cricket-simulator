import assert from 'node:assert/strict';

export const outcomes = ['0', '1', '2', '3', '4', '6', 'W'];
export const features = [
  'balls', 'wickets', 'inningsIndex', 'strikerBalls', 'nonStrikerBalls', 'partnershipBalls', 'recentWickets6',
  'recentWickets12', 'runsNeeded', 'requiredRate', 'scoringRate', 'partnershipRate', 'overFinalBall',
  'ballsSinceWicket', 'isIpl', 'season',
];

// Matches the snapshot schema used by train-t20-catboost.py. Only pre-ball state is used.
export function fillFeatures(buffer, state, isIpl, season) {
  const {
    balls, runs, wickets, inningsIndex, target, strikerBalls, nonStrikerBalls, partnershipBalls,
    partnershipRuns, recentWickets6, recentWickets12, ballsSinceWicket,
  } = state;
  const needed = target === null ? 0 : target - runs;
  buffer.set([
    balls, wickets, inningsIndex, strikerBalls, nonStrikerBalls, partnershipBalls, recentWickets6,
    recentWickets12, needed, needed / Math.max(1, 120 - balls), (runs + 18) / (balls + 12),
    (partnershipRuns + 9) / (partnershipBalls + 6), Number(balls % 6 === 5), ballsSinceWicket ?? 120,
    Number(isIpl), season,
  ]);
  return buffer;
}

export function createCatBoostEvaluator(model, temperature = 1) {
  assert(Number.isFinite(temperature) && temperature > 0, 'The calibration temperature must be positive.');
  const floats = model.features_info?.float_features;
  const trees = model.oblivious_trees;
  const [scale, bias] = model.scale_and_bias;
  const classCount = outcomes.length;
  assert(Array.isArray(floats) && !model.features_info?.categorical_features?.length, 'Expected only numeric features.');
  assert(Array.isArray(trees) && trees.length > 0 && bias.length === classCount);
  const featurePositions = new Map(floats.map(({ feature_index: featureIndex, flat_feature_index: position, feature_id: name }) => {
    assert(Number.isInteger(position) && position >= 0 && position < features.length);
    if (name) assert.equal(name, features[position]);
    return [featureIndex, position];
  }));
  const labels = model.model_info?.class_params;
  if (labels) {
    const { class_names: classNames } = typeof labels === 'string' ? JSON.parse(labels) : labels;
    assert.deepEqual(classNames.map(String), outcomes.map((_, index) => String(index)));
  }

  const maxSplitIndex = Math.max(-1, ...trees.flatMap(tree => (tree.splits ?? []).map(split => split.split_index)));
  const index = new Int16Array(maxSplitIndex + 1);
  index.fill(-1);
  const borders = new Float32Array(maxSplitIndex + 1);
  const prepared = trees.map(({ splits, leaf_values: values }) => {
    const splitIndices = (splits ?? []).map(({ split_index: splitIndex, split_type: type, float_feature_index: feature, border }) => {
      assert.equal(type, 'FloatFeature', 'Only numeric CatBoost splits can be simulated offline.');
      const position = featurePositions.get(feature);
      assert(Number.isInteger(position) && Number.isFinite(border));
      if (index[splitIndex] >= 0) {
        assert.equal(index[splitIndex], position);
        assert.equal(borders[splitIndex], Math.fround(border));
      }
      index[splitIndex] = position;
      borders[splitIndex] = border;
      return splitIndex;
    });
    assert.equal(values.length, (2 ** splitIndices.length) * classCount);
    return { splits: Uint16Array.from(splitIndices), leaves: Float64Array.from(values) };
  });
  assert(maxSplitIndex <= 65535);
  const used = Uint16Array.from(index.keys()).filter(s => index[s] >= 0);
  const directions = new Uint8Array(index.length);
  const scores = new Float64Array(classCount);

  return function evaluate(inputs, maxRunningRuns = 3) {
    assert.equal(inputs.length, features.length);
    for (const split of used) directions[split] = Number(Math.fround(inputs[index[split]]) > borders[split]);
    scores.fill(0);
    for (const { splits, leaves } of prepared) {
      let leaf = 0;
      for (let depth = 0; depth < splits.length; depth++) leaf |= directions[splits[depth]] << depth;
      const offset = leaf * classCount;
      for (let category = 0; category < classCount; category++) scores[category] += leaves[offset + category];
    }
    let max = -Infinity;
    for (let category = 0; category < classCount; category++) {
      const impossibleRunningScore = category >= 1 && category <= 3 && category > maxRunningRuns;
      scores[category] = impossibleRunningScore ? -Infinity : (scale * scores[category] + bias[category]) / temperature;
      max = Math.max(max, scores[category]);
    }
    let total = 0;
    for (let category = 0; category < classCount; category++) {
      scores[category] = Math.exp(scores[category] - max);
      total += scores[category];
    }
    return Array.from(scores, score => score / total);
  };
}
