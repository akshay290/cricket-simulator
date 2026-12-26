import { t20CatBoostTrial, t20CatBoostTrialData } from './t20-catboost-trial-data.js';
import type { NextBallState } from './t20-next-ball-model.js';

export { t20CatBoostTrial };

const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const classCount = 7;

function decodeModelBytes(encoded: string): DataView {
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(encoded.length * 3 / 4 - padding);
  for (let index = 0, offset = 0; index < encoded.length; index += 4, offset += 3) {
    const first = base64.indexOf(encoded[index]);
    const second = base64.indexOf(encoded[index + 1]);
    const third = base64.indexOf(encoded[index + 2]);
    const fourth = base64.indexOf(encoded[index + 3]);
    bytes[offset] = (first << 2) | (second >>> 4);
    if (offset + 1 < bytes.length) bytes[offset + 1] = (second << 4) | (third >>> 2);
    if (offset + 2 < bytes.length) bytes[offset + 2] = (third << 6) | fourth;
  }
  return new DataView(bytes.buffer);
}

function loadModel() {
  const { depth, splitCount, treeCount } = t20CatBoostTrial;
  const data = decodeModelBytes(t20CatBoostTrialData);
  const splitFeatures = new Uint8Array(splitCount);
  const splitThresholds = new Float32Array(splitCount);
  const treeSplits = new Uint16Array(treeCount * depth);
  const leafBlock = 2 ** depth * classCount;
  const treeLeaves = new Float64Array(treeCount * leafBlock);
  let offset = 0;
  for (let split = 0; split < splitCount; split++) {
    splitFeatures[split] = data.getUint8(offset);
    splitThresholds[split] = data.getFloat32(offset + 1, true);
    offset += 5;
  }
  for (let tree = 0; tree < treeCount; tree++) {
    for (let split = 0; split < depth; split++, offset += 2) {
      treeSplits[tree * depth + split] = data.getUint16(offset, true);
    }
    for (let leaf = 0; leaf < leafBlock; leaf++, offset += 8) {
      treeLeaves[tree * leafBlock + leaf] = data.getFloat64(offset, true);
    }
  }
  return { splitFeatures, splitThresholds, treeSplits, treeLeaves, leafBlock };
}

let model: ReturnType<typeof loadModel> | undefined;

/** Conditional odds for ordinary legal deliveries in the frozen IPL scoring context. */
export function catBoostTrialProbabilities(state: NextBallState): number[] {
  const { depth, splitCount, treeCount, isIpl, season, temperature } = t20CatBoostTrial;
  const { splitFeatures, splitThresholds, treeSplits, treeLeaves, leafBlock } = model ??= loadModel();
  const { balls, runs, wickets, inningsIndex, target, strikerBalls, nonStrikerBalls, partnershipBalls, partnershipRuns,
    recentWickets6, recentWickets12, ballsSinceWicket } = state;
  const runsNeeded = target === null ? 0 : target - runs;
  const maxRunningRuns = target === null ? 3 : Math.min(3, runsNeeded);
  const features = Float32Array.of(balls, wickets, inningsIndex, strikerBalls, nonStrikerBalls, partnershipBalls,
    recentWickets6, recentWickets12, runsNeeded, runsNeeded / Math.max(1, 120 - balls),
    (runs + 18) / (balls + 12), (partnershipRuns + 9) / (partnershipBalls + 6), Number(balls % 6 === 5),
    ballsSinceWicket ?? 120, Number(isIpl), season);
  const directions = new Uint8Array(splitCount);
  for (let split = 0; split < splitCount; split++) {
    directions[split] = Number(features[splitFeatures[split]] > splitThresholds[split]);
  }
  const scores = new Float64Array(classCount);
  for (let tree = 0; tree < treeCount; tree++) {
    let leaf = 0;
    for (let bit = 0; bit < depth; bit++) leaf |= directions[treeSplits[tree * depth + bit]] << bit;
    const offset = tree * leafBlock + leaf * classCount;
    for (let kind = 0; kind < classCount; kind++) scores[kind] += treeLeaves[offset + kind];
  }
  for (let kind = 1; kind <= 3; kind++) {
    if (kind > maxRunningRuns) scores[kind] = -Infinity;
  }
  const maximum = Math.max(...scores);
  const weights = Array.from(scores, score => Math.exp((score - maximum) / temperature));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => weight / total);
}

export function catBoostTrialOutcome(state: NextBallState, draw: () => number): number {
  if (draw() >= t20CatBoostTrial.learnedShare) return -1;
  const probabilities = catBoostTrialProbabilities(state);
  let remaining = draw();
  for (const [index, probability] of probabilities.entries()) {
    remaining -= probability;
    if (remaining < 0) return index;
  }
  return classCount - 1;
}
