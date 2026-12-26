export interface T20SituationBatter {
  ballsFaced: number;
  defence: number;
  judgement: number;
  technique: number;
  timing: number;
  placement: number;
  power: number;
  runningSpeed: number;
  runningJudgement: number;
}

export interface T20BattingSituation {
  managerIntent: number;
  ballsRemaining: number;
  ballsIntoOver: number;
  runs: number;
  wickets: number;
  target: number | null;
  par: number;
  recentWickets: number;
  earlyRecoveryScale?: number;
  partnershipBalls: number;
  partnershipRuns: number;
  bowlingEdge: number;
  striker: T20SituationBatter;
  partner: T20SituationBatter;
}

export interface T20BattingApproach {
  /** Absolute attack preference. The other fields are additive outcome log-weights. */
  attack: number;
  rotation: number;
  boundary: number;
  aerial: number;
  wicketRisk: number;
  /** Preference for odd completed runs. An over-ending odd run keeps the striker on strike. */
  strikeShift: number;
  dot?: number;
  single?: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function ramp(value: number, start: number, end: number): number {
  return clamp((value - start) / (end - start), 0, 1);
}

function battingSecurity(batter: T20SituationBatter): number {
  return .27 * batter.technique + .23 * batter.defence + .20 * batter.judgement
    + .15 * batter.timing + .15 * batter.placement;
}

export function situationalT20Batting(state: T20BattingSituation, revision: 1 | 2 = 1): T20BattingApproach {
  const { striker, partner, wickets, target, runs } = state;
  const balls = clamp(state.ballsRemaining, 1, 120);
  const played = 120 - balls;
  const late = 1 - ramp(balls, 6, 30);
  const par = clamp(state.par, 115, 240);
  const parRate = par / 120;
  const expectedRate = parRate * (1 + .23 * late);
  const needed = Math.max(1, (target ?? par) - runs);
  const needRate = needed / balls;
  const urgency = clamp((needRate / expectedRate - 1) / .74, -1, 1);
  const shortChase = target === null ? 0 : late * ramp(needRate, 1.05, 3.15);
  const hardFinish = target === null ? 0 : (1 - ramp(balls, 8, 18)) * ramp(needRate, 1.75, 2.65);
  const simpleFinish = target === null ? 0 : Math.max(
    1 - ramp(needed, 1, 4),
    late * (1 - ramp(needed, 4, 13)) * (1 - ramp(needRate, .42, 1.10)),
  );

  const strikerSet = ramp(striker.ballsFaced, 2, 20);
  const partnerSet = ramp(partner.ballsFaced, 2, 20);
  const pair = Math.min(strikerSet, partnerSet) * ramp(state.partnershipBalls, 7, 28);
  const pairRate = state.partnershipRuns / Math.max(1, state.partnershipBalls);
  const pairLag = pair * clamp(1 - pairRate / expectedRate, 0, .7);
  const wicketsInHand = 10 - wickets;
  const resources = clamp(wicketsInHand / (2 + balls / 15), 0, 1);
  const expectedWickets = 6 * (played / 120) ** 1.18;
  const collapse = ramp(wickets - expectedWickets, .55, 3.3);
  const disruption = ramp(state.recentWickets, .2, 2.2);
  const roomToRebuild = (1 - .82 * late) * (1 - .71 * Math.max(0, urgency));
  const rebuild = roomToRebuild * (.55 * collapse + .45 * disruption);
  const fresh = (1 - strikerSet) * roomToRebuild;
  const platform = pair * resources * (1 - .58 * disruption);
  const difficultBowler = clamp(state.bowlingEdge, -1, 1);

  const placement = .35 * striker.placement + .30 * striker.runningJudgement + .35 * striker.runningSpeed;
  const hitting = .48 * striker.power + .34 * striker.timing + .18 * striker.placement;
  const shotPreference = clamp((hitting - placement) / 50, -1, 1);
  const base = state.managerIntent * (1 - .63 * shortChase) * (1 - .75 * simpleFinish);
  const tempo = target === null ? .12 * urgency + .10 * late * resources : .31 * urgency + .10 * shortChase;
  const attack = clamp(base + tempo + .14 * platform + .09 * pairLag
    - .31 * rebuild - .105 * fresh - .075 * difficultBowler * (1 - shortChase) - .48 * simpleFinish, -1, 1);

  const rotation = clamp(.17 * rebuild + .11 * fresh + .29 * simpleFinish + .16 * pairLag
    - .13 * shortChase - .12 * shotPreference + (.19 + .075 * (1 - strikerSet)) * hardFinish, -.20, .42);
  const boundary = clamp(.095 * platform + .052 * shortChase + .065 * shotPreference
    - .09 * rebuild - .38 * simpleFinish, -.42, .24);
  const aerial = clamp(.072 * shortChase + .13 * shotPreference - .13 * rebuild
    - .12 * fresh - .25 * simpleFinish, -.40, .33);
  const wicketRisk = clamp(.022 * shortChase - .10 * rebuild - .05 * fresh
    - .08 * simpleFinish - .22 * hardFinish, -.32, .12);

  const experiencedStriker = clamp((battingSecurity(striker) - battingSecurity(partner)) / 42
    + .42 * (strikerSet - partnerSet), -1, 1);
  const settlingPartner = Math.abs(strikerSet - partnerSet) * roomToRebuild;
  const protectStrike = (.26 * ramp(wickets, 4, 8) + .17 * shortChase + .05 * late + .10 * settlingPartner)
    * ramp(balls, 1, 4) * (1 - simpleFinish);
  const strikeShift = experiencedStriker * protectStrike * (state.ballsIntoOver === 5 ? 1 : -1);

  const approach = { attack, rotation, boundary, aerial, wicketRisk, strikeShift };
  if (revision === 1) return approach;

  const early = 1 - ramp(played, 30, 42);
  const recentLoss = ramp(state.recentWickets, .06, .62);
  const multipleLosses = ramp(wickets, 1, 3);
  const roomInChase = target === null ? 1 : .76 * (1 - .75 * Math.max(0, urgency));
  const earlyRecovery = .50 * early * roomInChase * (.70 * recentLoss + .55 * multipleLosses);
  const recoveryRelief = earlyRecovery * (1 - (state.earlyRecoveryScale ?? 1));

  const middle = ramp(played, 32, 39) * (1 - ramp(played, 84, 94));
  const established = Math.min(ramp(striker.ballsFaced, 7, 17), ramp(partner.ballsFaced, 7, 17));
  const openingPair = wickets === 0 ? middle * established * (target === null ? 1 : .67 * (1 - .55 * Math.max(0, urgency))) : 0;

  const hardChase = target === null ? 0 : (1 - ramp(balls, 10, 18)) * ramp(needRate, 1.75, 2.35);
  const freshUnderPressure = hardChase * (1 - strikerSet);
  const exposedTail = target === null
    ? ramp(wickets, 4.7, 7.5) * (1 - ramp(wickets, 8, 9)) * (1 - strikerSet)
      * (1 - .82 * ramp(battingSecurity(striker), 40, 77)) * ramp(balls, 1, 12)
    : 0;

  return {
    ...approach,
    attack: clamp(attack - .24 * earlyRecovery - .04 * hardChase - .12 * freshUnderPressure, -1, 1),
    dot: .58 * (earlyRecovery - recoveryRelief) - .19 * openingPair,
    single: .48 * openingPair - .05 * hardChase + .09 * freshUnderPressure + .9 * recoveryRelief,
    boundary: boundary - .44 * earlyRecovery + .068 * openingPair - .035 * hardChase - .16 * freshUnderPressure,
    aerial: aerial - .24 * earlyRecovery - .03 * hardChase - .13 * freshUnderPressure,
    wicketRisk: wicketRisk + .05 * earlyRecovery - .13 * hardChase - .22 * freshUnderPressure + .36 * exposedTail,
  };
}
