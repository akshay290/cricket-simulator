export type DeliveryFormat = 'T20' | 'ODI' | 'FC' | 'TEST';
export type DeliveryPhase = 0 | 1 | 2;
export type DeliveryBowlingStyle = 'pace' | 'finger' | 'wrist';
export type DeliveryIntent = 'defensive' | 'cautious' | 'balanced' | 'positive' | 'aggressive';

export interface DeliveryMatch {
  format: DeliveryFormat;
  phase: DeliveryPhase;
  style: DeliveryBowlingStyle;
  intent: DeliveryIntent;
  field: 'balanced' | 'attacking' | 'boundary';
  freeHit: 'no' | 'yes';
  day: number;
  target: number;
  prior: number;
}

interface PlayerCondition {
  consistency: number;
  form: number;
  fatigue: number;
  draw: number;
}

export interface DeliveryBatter extends PlayerCondition {
  defence: number;
  timing: number;
  judgement: number;
  placement: number;
  power: number;
  vsPace: number;
  vsFingerSpin: number;
  vsWristSpin: number;
  runningSpeed: number;
  runningJudgement: number;
}

export interface DeliveryBowler extends PlayerCondition {
  accuracy: number;
  frontFootDiscipline: number;
  speed: number;
  seam: number;
  swing: number;
  bounce: number;
  turn: number;
  drift: number;
  dip: number;
  flight: number;
  deception: number;
  stamina: number;
}

export interface DeliveryFielders extends PlayerCondition {
  catching: number;
  range: number;
  groundFielding: number;
  throwing: number;
  anticipation: number;
}

export interface DeliveryKeeper extends PlayerCondition {
  takesPace: number;
  takesSpin: number;
  reactions: number;
  stumping: number;
  standingUp: number;
}

export interface DeliveryPitch {
  seam: number;
  grip: number;
  carry: number;
  irregularBounce: number;
  rough: number;
  outfieldSpeed: number;
  boundaryMetres: number;
  dew: number;
  swingAvailability: number;
  wearRate: number;
}

export interface DeliveryScenario {
  match: DeliveryMatch;
  batter: DeliveryBatter;
  bowler: DeliveryBowler;
  fielders: DeliveryFielders;
  keeper: DeliveryKeeper;
  pitch: DeliveryPitch;
}

const balancedPitch: Readonly<DeliveryPitch> = Object.freeze({
  seam: 50, grip: 50, carry: 50, irregularBounce: 50, rough: 0, outfieldSpeed: 50,
  boundaryMetres: 70, dew: 0, swingAvailability: 50, wearRate: 1
});

export const pitchPresets = Object.freeze({
  balanced: balancedPitch,
  green: Object.freeze({ ...balancedPitch, seam: 87, grip: 32, carry: 64, swingAvailability: 69, outfieldSpeed: 45, wearRate: .9 }),
  dry: Object.freeze({ ...balancedPitch, seam: 25, grip: 86, carry: 42, irregularBounce: 67, rough: 24, swingAvailability: 38, wearRate: 1.35 }),
  flat: Object.freeze({ ...balancedPitch, seam: 28, grip: 32, carry: 70, irregularBounce: 26, outfieldSpeed: 69, wearRate: .65 })
});

export function defaultScenario(): DeliveryScenario {
  const condition = { consistency: 60, form: 50, fatigue: 0, draw: 0 };
  return {
    match: { format: 'T20', phase: 1, style: 'pace', intent: 'balanced', field: 'balanced', freeHit: 'no', day: 1, target: 0, prior: 0 },
    batter: {
      ...condition, defence: 50, timing: 50, judgement: 50, placement: 50, power: 50,
      vsPace: 50, vsFingerSpin: 50, vsWristSpin: 50, runningSpeed: 50, runningJudgement: 50
    },
    bowler: {
      ...condition, accuracy: 50, frontFootDiscipline: 50, speed: 50, seam: 50, swing: 50, bounce: 50,
      turn: 50, drift: 50, dip: 50, flight: 50, deception: 50, stamina: 50
    },
    fielders: { ...condition, catching: 50, range: 50, groundFielding: 50, throwing: 50, anticipation: 50 },
    keeper: { ...condition, takesPace: 50, takesSpin: 50, reactions: 50, stumping: 50, standingUp: 50 },
    pitch: { ...pitchPresets.balanced }
  };
}

export function deliveryBowlingStyle(label = ''): DeliveryBowlingStyle {
  if (/wrist|leg[ -]?(?:spin|break)|unorthodox|chinaman|googly/i.test(label)) return 'wrist';
  if (/spin|slow|orthodox|break/i.test(label)) return 'finger';
  return 'pace';
}

const baseContact = {
  T20: [[.39, .27, .075, .005, .16, .045, .055], [.30, .35, .08, .01, .13, .06, .07], [.245, .31, .10, .005, .15, .09, .10]],
  ODI: [[.49, .30, .055, .005, .105, .017, .028], [.43, .40, .060, .007, .064, .014, .025], [.34, .32, .09, .01, .14, .05, .05]],
  red: [[.61, .248, .048, .008, .058, .008, .020], [.59, .261, .052, .008, .066, .007, .016], [.57, .265, .060, .010, .066, .009, .020]]
};
const intents = { defensive: -.75, cautious: -.35, balanced: 0, positive: .35, aggressive: .75 };
const runValues = [0, 1, 2, 3, 4, 6];
const battingRunKeys = [undefined, 'r1', 'r2', 'r3', 'r4', undefined, 'r6'] as const;
const dismissalsByType = ['bowled', 'lbw', 'catch', 'keeperCatch', 'stumped', 'runOut'] as const;

function emptyOutcomes() {
  return {
    dot: 0, r1: 0, r2: 0, r3: 0, r4: 0, r6: 0, bye: 0, legBye: 0,
    bowled: 0, lbw: 0, catch: 0, keeperCatch: 0, stumped: 0, runOut: 0
  };
}

export type DeliveryOutcomes = ReturnType<typeof emptyOutcomes>;
export type DeliveryResult = ReturnType<typeof calculateDelivery>;

function clamp(value: number, lower: number, upper: number): number {
  return Math.min(upper, Math.max(lower, value));
}

function centered(value: number): number {
  return clamp((value - 50) / 50, -1, 1);
}

function formSkill(role: PlayerCondition, value: number): number {
  return centered(value + 4 * (role.form - 50) / 50 + (1 - role.consistency / 100) * role.draw);
}

function odds(base: number, adjustment: number): number {
  return 1 / (1 + (1 - base) / base * Math.exp(-adjustment));
}

function normalize(base: number[], shifts: number[]): number[] {
  const weights = base.map((weight, index) => weight * Math.exp(shifts[index]));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map(weight => weight / total);
}

// Integrate conversion over the live engine's uniform catch and stumping difficulty draw.
function meanConversion(base: number, adjustment: number, penalty: number, dew: number): number {
  const logit = Math.log(base / (1 - base)) + adjustment;
  const high = logit - penalty * (.25 + .25 * dew);
  const low = high - penalty * .4;
  return (Math.log1p(Math.exp(high)) - Math.log1p(Math.exp(low))) / (high - low);
}

export function deliveryContext(match: DeliveryMatch) {
  const { format, phase, day } = match;
  const red = format === 'FC' || format === 'TEST';
  const ballIndex = (red ? [24, 180, 420] : format === 'T20' ? [18, 60, 102] : [30, 120, 270])[phase];
  let ballAge = ballIndex;
  if (format === 'ODI') {
    ballAge = ballIndex >= 204 ? 102 + ballIndex - 204 : Math.floor(ballIndex / 12) * 6 + ballIndex % 6;
  }
  return { red, ballIndex, ballAge, totalBalls: red ? (day - 1) * 540 + ballIndex : ballIndex };
}

function expectedBatRuns(rows: DeliveryOutcomes): number {
  return rows.r1 + 2 * rows.r2 + 3 * rows.r3 + 4 * rows.r4 + 6 * rows.r6;
}

// Read-only analytical counterpart of the v2 engine's weightedDelivery. Keep its weights
// synchronized with packages/match-engine/src/engine.ts when changing the live model.
export function calculateDelivery(scenario: DeliveryScenario) {
  const { match, batter, bowler, fielders, keeper, pitch } = scenario;
  const { red, ballIndex, ballAge, totalBalls } = deliveryContext(match);
  const base = baseContact[match.format === 'T20' ? 'T20' : match.format === 'ODI' ? 'ODI' : 'red'][match.phase];
  const spin = match.style !== 'pace';
  const bat = (key: keyof DeliveryBatter) => formSkill(batter, batter[key]);
  const bowl = (key: keyof DeliveryBowler) => formSkill(bowler, bowler[key]);
  const field = (key: keyof DeliveryFielders) => formSkill(fielders, fielders[key]);
  const keep = (key: keyof DeliveryKeeper) => formSkill(keeper, keeper[key]);
  const accuracy = bowl('accuracy');
  const weapon = spin
    ? .40 * bowl('turn') + .25 * bowl('drift') + .20 * bowl('dip') + .15 * bowl('flight')
    : .35 * bowl('speed') + .30 * bowl('seam') + .20 * bowl('swing') + .15 * bowl('bounce');
  const fatiguePerDelivery = (spin ? .018 : .030) / 6 * (1 - .35 * bowl('stamina'));
  const fatigue = clamp(bowler.fatigue / 100 + match.prior * fatiguePerDelivery, 0, 1);
  const wear = clamp(totalBalls / 2160 * pitch.wearRate, 0, 1);
  const newness = clamp(1 - ballAge / 150, 0, 1);
  const dew = pitch.dew / 100;
  const rough = clamp(pitch.rough / 100 + .45 * wear, 0, 1);
  const seam = clamp(.70 * centered(pitch.seam) + .25 * newness - .30 * wear, -1, 1);
  const turn = clamp(.75 * centered(pitch.grip) + .40 * wear, -1, 1);
  const bounce = centered(pitch.irregularBounce);
  const movement = clamp(spin
    ? .55 * turn + .25 * rough + .20 * bounce - .35 * dew
    : .50 * seam + .20 * bounce + .30 * centered(pitch.swingAvailability) + .12 * centered(pitch.carry) * bowl('bounce'), -1, 1);
  const technique = { pace: 'vsPace', finger: 'vsFingerSpin', wrist: 'vsWristSpin' } as const;
  const protection = .45 * bat(technique[match.style]) + .35 * bat('defence') + .20 * bat('judgement');
  const execution = .45 * accuracy + .35 * weapon + .20 * bowl('deception');
  const edge = clamp(execution - protection + .30 * movement * (.65 + .35 * weapon) + .15 * batter.fatigue / 100 - .20 * fatigue, -1.25, 1.25);
  const shot = .45 * bat('placement') + .35 * bat('power') + .20 * bat('timing');
  const running = .55 * bat('runningSpeed') + .45 * bat('runningJudgement');
  const coverage = { attacking: -.6, balanced: 0, boundary: .65 }[match.field];
  const outfield = centered(pitch.outfieldSpeed);
  const ground = .35 * outfield + .35 * clamp((70 - pitch.boundaryMetres) / 20, -1, 1) - .30 * coverage;
  const left = Math.max(0, Math.round(match.target)) || Infinity;
  const phaseRate = runValues.reduce((sum, runs, index) => sum + runs * base[index], 0);
  const remainingBalls = Math.max(1, (match.format === 'T20' ? 120 : 300) - ballIndex);
  const urgency = !red && match.intent === 'balanced' && Number.isFinite(left)
    ? clamp((left / remainingBalls - phaseRate) / Math.max(1, phaseRate), -1, 1)
    : 0;
  const attack = clamp(intents[match.intent] + .35 * urgency, -1, 1);
  const takes = keep(spin ? 'takesSpin' : 'takesPace');
  const reactions = keep('reactions');
  const stumping = .85 * keep('stumping') + .45 * keep('standingUp');
  const freeHit = !red && match.freeHit === 'yes';
  const closing = match.phase === 2;
  const legalityBase = red
    ? [.990, .006, .004]
    : match.format === 'ODI' ? [.979, .017, .004] : closing ? [.969, .026, .005] : [.976, .020, .004];
  const [legal, wide, noBall] = normalize(legalityBase, [
    0, -.80 * accuracy + .40 * fatigue + .35 * (closing ? .7 : .25) + .25 * dew,
    -.35 * bowl('frontFootDiscipline') + .45 * fatigue + .25 * (closing ? .6 : .2)
  ]);
  const contact = normalize(base, [
    .55 * edge - .35 * attack - .25 * shot,
    -.05 * edge - .15 * attack + .25 * running + .15 * coverage,
    -.10 * edge + .15 * attack + .30 * running - .10 * coverage,
    -.10 * edge + .10 * attack + .50 * running - .10 * coverage,
    -.55 * edge + .55 * attack + .45 * shot + .55 * ground,
    -.75 * edge + .85 * attack + .65 * shot + .40 * ground,
    1.15 * edge + .60 * attack
  ]);
  const chanceMix = spin ? [.30, .46, .18, .06] : [.36, .48, .16, 0];
  const chanceConversion = [
    1,
    meanConversion(.62, field('catching') - .45 * coverage, .85, dew),
    meanConversion(.72, .85 * takes + .35 * reactions, .90, dew),
    attack > -.4 ? meanConversion(.68, stumping + .25 * reactions, .70, dew) : 0
  ];
  const stopFour = odds(.20,
    .65 * field('range') + .40 * field('groundFielding') + .40 * field('anticipation') + .45 * coverage - .55 * outfield);
  const runOut = (runs: number) => odds(.005,
    .65 * field('throwing') + .35 * field('groundFielding') - .55 * bat('runningJudgement')
      - .35 * bat('runningSpeed') + .30 * (runs - 1) / 2);
  const bye = odds(.004, -.85 * takes - .35 * reactions + .65 * Math.abs(movement));
  const legBye = attack > -.65 ? odds(.005, .35 * Math.abs(movement)) : 0;

  function resolveContact(isNoBall: boolean): DeliveryOutcomes {
    const rows = emptyOutcomes();
    if (isNoBall && left === 1) {
      rows.dot = 1;
      return rows;
    }

    function finish(probability: number, rawRuns: number, isDotContact = false): void {
      const runs = rawRuns < 4 ? Math.min(rawRuns, left - Number(isNoBall)) : rawRuns;
      const runOutProbability = runs > 0 && runs < 4 ? probability * runOut(runs) : 0;
      rows.runOut += runOutProbability;
      const remaining = probability - runOutProbability;
      const runKey = battingRunKeys[runs];
      if (runKey) rows[runKey] += remaining;
      else if (isDotContact) {
        rows.bye += remaining * bye;
        rows.legBye += remaining * (1 - bye) * legBye;
        rows.dot += remaining * (1 - bye) * (1 - legBye);
      } else rows.dot += remaining;
    }

    runValues.forEach((runs, index) => {
      const probability = contact[index];
      if (runs === 4) {
        finish(probability * (1 - stopFour), 4);
        finish(probability * stopFour * .8, 2);
        finish(probability * stopFour * .2, 3);
      } else finish(probability, runs, runs === 0);
    });

    let remainder = contact[6];
    if (!isNoBall && !freeHit) {
      const converted = chanceMix.map((weight, index) => contact[6] * weight * chanceConversion[index]);
      rows.bowled = .56 * converted[0];
      rows.lbw = .44 * converted[0];
      rows.catch = converted[1];
      rows.keeperCatch = converted[2];
      rows.stumped = converted[3];
      remainder -= converted.reduce((sum, value) => sum + value, 0);
    }
    [.60, .30, .10].forEach((weight, runs) => finish(remainder * weight, runs));
    return rows;
  }

  const legalRows = resolveContact(false);
  const noBallRows = resolveContact(true);
  const wideStumping = left !== 1 && spin && !freeHit && attack > .15 ? odds(.018, stumping) : 0;
  const secondWide = left === 1 ? 0 : (1 - wideStumping) * odds(.12, -.85 * takes - .35 * reactions + .65 * dew);
  const expectedBat = expectedBatRuns(legalRows);
  const expectedLegal = expectedBat + legalRows.bye + legalRows.legBye;
  const dismissals = dismissalsByType.reduce((sum, key) => sum + legalRows[key], 0);
  const wicketsOnAttempts = legal * dismissals + wide * wideStumping + noBall * noBallRows.runOut;
  const teamRunsOnAttempts = legal * expectedLegal + wide * (1 + secondWide)
    + noBall * (1 + expectedBatRuns(noBallRows) + noBallRows.bye + noBallRows.legBye);
  return {
    legalRows, noBallRows, legal, wide, noBall, wideStumping, expectedBat, dismissals,
    wicketChance: contact[6], conversion: freeHit ? 0 : (dismissals - legalRows.runOut) / contact[6],
    boundary: legalRows.r4 + legalRows.r6, teamRuns: teamRunsOnAttempts / legal * 100,
    wicketsOnAttempts, edge, movement, wear, fatigue, fatiguePerDelivery, attack, protection, execution, shot, running, ballAge
  };
}
