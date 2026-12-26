// Generated from packages/match-engine/src/engine.ts.
(function (root) {
  function bundledRequire(name) {
    if (name === './t20-batting-approach.js') return module0.exports;
    if (name === './t20-next-ball-model.js') return module1.exports;
    if (name === './t20-learned-v1-model.js') return module2.exports;
    if (name === './t20-learned-v2-calibration.js') return module3.exports;
    if (name === './t20-era-aware-v1-model.js') return module4.exports;
    if (name === './t20-catboost-trial-data.js') return module5.exports;
    if (name === './t20-catboost-trial.js') return module6.exports;
    throw new Error('Unknown bundled match engine module: ' + name);
  }
  const module0 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.situationalT20Batting = situationalT20Batting;
function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}
function ramp(value, start, end) {
    return clamp((value - start) / (end - start), 0, 1);
}
function battingSecurity(batter) {
    return .27 * batter.technique + .23 * batter.defence + .20 * batter.judgement
        + .15 * batter.timing + .15 * batter.placement;
}
function situationalT20Batting(state, revision = 1) {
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
    const simpleFinish = target === null ? 0 : Math.max(1 - ramp(needed, 1, 4), late * (1 - ramp(needed, 4, 13)) * (1 - ramp(needRate, .42, 1.10)));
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
    if (revision === 1)
        return approach;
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
  })(module0.exports, bundledRequire);
  const module1 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CLEAN_T20_OUTCOMES = void 0;
exports.nextBallFeatures = nextBallFeatures;
exports.nextBallLogAdjustments = nextBallLogAdjustments;
exports.calibratedNextBallLogAdjustments = calibratedNextBallLogAdjustments;
exports.CLEAN_T20_OUTCOMES = ['0', '1', '2', '3', '4', '6', 'W'];
const OUTCOME_RUNS = [0, 1, 2, 3, 4, 6, 0];
function boundAdjustment(score, maxAdjustment) {
    return Math.min(maxAdjustment, Math.max(-maxAdjustment, score));
}
function nextBallFeatures(state) {
    const { balls, runs, wickets, inningsIndex, target, strikerBalls, nonStrikerBalls, recentWickets6, recentWickets12, partnershipBalls, partnershipRuns } = state;
    const runsNeeded = target === null ? 0 : target - runs;
    return {
        balls, wickets, inningsIndex, strikerBalls, nonStrikerBalls, partnershipBalls,
        recentWickets6, recentWickets12, runsNeeded,
        requiredRate: runsNeeded / Math.max(1, 120 - balls),
        scoringRate: (runs + 18) / (balls + 12),
        partnershipRate: (partnershipRuns + 9) / (partnershipBalls + 6),
        overFinalBall: Number(balls % 6 === 5),
    };
}
function nextBallLogAdjustments(model, state, eraWeight = 0) {
    const inputs = nextBallFeatures(state);
    const activations = model.features.map(({ ramps }) => ramps.reduce((product, ramp) => {
        const value = inputs[ramp.field];
        if (!Number.isFinite(value))
            throw new Error('Unknown next-ball model feature: ' + ramp.field);
        const activation = Math.min(1, Math.max(0, (value - ramp.start) / (ramp.end - ramp.start)));
        return product * (ramp.invert ? 1 - activation : activation);
    }, 1));
    return model.coefficients.map((row, outcome) => {
        const score = row.reduce((sum, coefficient, index) => sum + coefficient * activations[index], 0);
        const logAdjustment = model.version === 't20-era-aware-v1' ? score + eraWeight * model.eraLogAdjustments[outcome] : score;
        return boundAdjustment(logAdjustment, model.maxLogAdjustment);
    });
}
function calibratedNextBallLogAdjustments(model, calibration, state) {
    const lastWicketAdjustment = state.inningsIndex === 1 && state.wickets === 9
        ? calibration.chaseLastWicketLogAdjustment ?? 0 : 0;
    const wicketAdjustment = calibration.wicketLogAdjustment
        + (state.wickets >= 7 ? calibration.tailWicketLogAdjustment : 0) + lastWicketAdjustment;
    return nextBallLogAdjustments(model, state).map((score, index) => boundAdjustment(calibration.residualScale * score + calibration.runLogAdjustment * OUTCOME_RUNS[index] / 6
        + (exports.CLEAN_T20_OUTCOMES[index] === 'W' ? wicketAdjustment : 0), calibration.maxLogAdjustment));
}
  })(module1.exports, bundledRequire);
  const module2 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.t20LearnedV1 = void 0;
exports.t20LearnedV1 = {
    version: "t20-learned-v1",
    outcomes: ["0", "1", "2", "3", "4", "6", "W"],
    features: [
        { "name": "intercept", "ramps": [] },
        { "name": "chase", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }] },
        { "name": "balls:0–12", "ramps": [{ "field": "balls", "start": 0, "end": 12 }] },
        { "name": "balls:12–30", "ramps": [{ "field": "balls", "start": 12, "end": 30 }] },
        { "name": "balls:30–36", "ramps": [{ "field": "balls", "start": 30, "end": 36 }] },
        { "name": "balls:36–60", "ramps": [{ "field": "balls", "start": 36, "end": 60 }] },
        { "name": "balls:60–84", "ramps": [{ "field": "balls", "start": 60, "end": 84 }] },
        { "name": "balls:84–90", "ramps": [{ "field": "balls", "start": 84, "end": 90 }] },
        { "name": "balls:90–102", "ramps": [{ "field": "balls", "start": 90, "end": 102 }] },
        { "name": "balls:102–114", "ramps": [{ "field": "balls", "start": 102, "end": 114 }] },
        { "name": "balls:114–119", "ramps": [{ "field": "balls", "start": 114, "end": 119 }] },
        { "name": "wickets:0–1", "ramps": [{ "field": "wickets", "start": 0, "end": 1 }] },
        { "name": "wickets:1–3", "ramps": [{ "field": "wickets", "start": 1, "end": 3 }] },
        { "name": "wickets:3–6", "ramps": [{ "field": "wickets", "start": 3, "end": 6 }] },
        { "name": "wickets:6–9", "ramps": [{ "field": "wickets", "start": 6, "end": 9 }] },
        { "name": "strikerBalls:0–4", "ramps": [{ "field": "strikerBalls", "start": 0, "end": 4 }] },
        { "name": "strikerBalls:4–16", "ramps": [{ "field": "strikerBalls", "start": 4, "end": 16 }] },
        { "name": "strikerBalls:16–40", "ramps": [{ "field": "strikerBalls", "start": 16, "end": 40 }] },
        { "name": "nonStrikerBalls:0–4", "ramps": [{ "field": "nonStrikerBalls", "start": 0, "end": 4 }] },
        { "name": "nonStrikerBalls:4–16", "ramps": [{ "field": "nonStrikerBalls", "start": 4, "end": 16 }] },
        { "name": "nonStrikerBalls:16–40", "ramps": [{ "field": "nonStrikerBalls", "start": 16, "end": 40 }] },
        { "name": "partnershipBalls:0–8", "ramps": [{ "field": "partnershipBalls", "start": 0, "end": 8 }] },
        { "name": "partnershipBalls:8–26", "ramps": [{ "field": "partnershipBalls", "start": 8, "end": 26 }] },
        { "name": "partnershipBalls:26–56", "ramps": [{ "field": "partnershipBalls", "start": 26, "end": 56 }] },
        { "name": "partnershipRate:0.6–1.3", "ramps": [{ "field": "partnershipRate", "start": 0.6, "end": 1.3 }] },
        { "name": "partnershipRate:1.3–1.9", "ramps": [{ "field": "partnershipRate", "start": 1.3, "end": 1.9 }] },
        { "name": "partnershipRate:1.9–2.8", "ramps": [{ "field": "partnershipRate", "start": 1.9, "end": 2.8 }] },
        { "name": "scoringRate:0.6–1.3", "ramps": [{ "field": "scoringRate", "start": 0.6, "end": 1.3 }] },
        { "name": "scoringRate:1.3–1.9", "ramps": [{ "field": "scoringRate", "start": 1.3, "end": 1.9 }] },
        { "name": "scoringRate:1.9–2.8", "ramps": [{ "field": "scoringRate", "start": 1.9, "end": 2.8 }] },
        { "name": "recentWickets6:0–1", "ramps": [{ "field": "recentWickets6", "start": 0, "end": 1 }] },
        { "name": "recentWickets6:1–2", "ramps": [{ "field": "recentWickets6", "start": 1, "end": 2 }] },
        { "name": "recentWickets12:1–2", "ramps": [{ "field": "recentWickets12", "start": 1, "end": 2 }] },
        { "name": "recentWickets12:2–3", "ramps": [{ "field": "recentWickets12", "start": 2, "end": 3 }] },
        { "name": "chase requirement:0.7–1.3", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 0.7, "end": 1.3 }] },
        { "name": "chase requirement:1.3–1.8", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 1.3, "end": 1.8 }] },
        { "name": "chase requirement:1.8–2.5", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 1.8, "end": 2.5 }] },
        { "name": "chase requirement:2.5–4", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 2.5, "end": 4 }] },
        { "name": "early recovery", "ramps": [{ "field": "balls", "start": 30, "end": 40, "invert": true }, { "field": "recentWickets6", "start": 0, "end": 1 }] },
        { "name": "early collapse", "ramps": [{ "field": "balls", "start": 30, "end": 40, "invert": true }, { "field": "wickets", "start": 1, "end": 3 }] },
        { "name": "early recovery with fresh striker", "ramps": [{ "field": "balls", "start": 30, "end": 40, "invert": true }, { "field": "recentWickets6", "start": 0, "end": 1 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "middle with opening pair", "ramps": [{ "field": "balls", "start": 31, "end": 42 }, { "field": "balls", "start": 84, "end": 94, "invert": true }, { "field": "wickets", "start": 0, "end": 1, "invert": true }] },
        { "name": "middle with settled pair", "ramps": [{ "field": "balls", "start": 31, "end": 42 }, { "field": "balls", "start": 84, "end": 94, "invert": true }, { "field": "strikerBalls", "start": 7, "end": 18 }, { "field": "nonStrikerBalls", "start": 7, "end": 18 }] },
        { "name": "death with fresh striker", "ramps": [{ "field": "balls", "start": 84, "end": 96 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "death with set striker", "ramps": [{ "field": "balls", "start": 84, "end": 96 }, { "field": "strikerBalls", "start": 7, "end": 18 }] },
        { "name": "death with fresh striker and set partner", "ramps": [{ "field": "balls", "start": 84, "end": 96 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }, { "field": "nonStrikerBalls", "start": 7, "end": 18 }] },
        { "name": "late first-innings tail", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1, "invert": true }, { "field": "balls", "start": 84, "end": 96 }, { "field": "wickets", "start": 5, "end": 8 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "chase death", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "balls", "start": 84, "end": 96 }] },
        { "name": "late chase with pressure", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "balls", "start": 102, "end": 113 }, { "field": "requiredRate", "start": 1.4, "end": 3 }] },
        { "name": "late chase with fresh striker and pressure", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "balls", "start": 102, "end": 113 }, { "field": "requiredRate", "start": 1.4, "end": 3 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "chase winning runs in reach", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "runsNeeded", "start": 1, "end": 8, "invert": true }] },
        { "name": "over-ending delivery", "ramps": [{ "field": "overFinalBall", "start": 0, "end": 1 }] },
        { "name": "over-ending delivery with exposed tail", "ramps": [{ "field": "overFinalBall", "start": 0, "end": 1 }, { "field": "wickets", "start": 5, "end": 8 }] },
    ],
    coefficients: [
        [1.197820092727, 0.159335125991, -0.097958637722, -0.062811374207, 0.315134496267, -0.058893946738, -0.234934954519, 0.372355537375, -0.151511526503, -0.385296578787, -0.282722330357, -0.058492564024, 0.085759809269, 0.090067194615, 0.399926967245, -0.370527298789, -0.166307703754, -0.165303694355, -0.033512751015, 0.085633700221, -0.033924760455, -0.226211041308, -0.024445792516, 0.090685198311, 0.061342204896, 0.004672686489, -0.094291722562, -0.227253362233, -0.184228790067, -0.174096674648, -0.009861771067, 0.060021120026, 0.037851968009, -0.022256946704, -0.001901677124, -0.217060044156, -0.131056356011, 0.156594724389, -0.199242560448, -0.185029238486, 0.045189333409, 0.146985777362, 0.050944680865, -0.173237613149, 0.256344648328, 0.042985794681, -0.219201737167, 0.030043541831, 0.345764717338, -0.113924634377, -0.181388840451, 0.038859285867, 0.023822306261],
        [0.271190796483, -0.206641690795, 0.009852002486, 0.191639730063, 0.127062427279, -0.049339847868, -0.013165660881, 0.184438083995, 0.099608725708, -0.362111719838, -0.241609991694, -0.093392533338, -0.02281234269, -0.133674509037, -0.127283258838, -0.051758623856, 0.152067226964, -0.02803297706, 0.00547038466, 0.063308019793, -0.100988909054, -0.113135905174, 0.040854960724, 0.104284631698, 0.050771168881, -0.02491057892, -0.180710345812, 0.063775154703, -0.135022535954, -0.124659868661, -0.019915983972, -0.070623674311, 0.007955265023, -0.030906788152, 0.260445753856, -0.029291999949, 0.002784063171, 0.113776843395, -0.014368643608, -0.128115114916, -0.185467409516, -0.331444999989, -0.103092183947, 0.18254795466, -0.05159412713, -0.013409823567, 0.229197033536, -0.005530224317, -0.104315490041, -0.083243999306, -0.460988805035, 0.083939121958, 0.008572693687],
        [-0.486062668531, -0.137127445124, -0.146025561475, 0.063716967173, 0.296940808856, 0.095712947899, 0.030614159227, 0.093624293561, 0.103436215141, 0.15727976436, 0.188831136064, -0.110990578722, 0.010755714272, -0.069699187714, -0.210401354569, 0.070519349991, 0.07834220616, 0.096372330678, 0.079124074332, -0.022308625431, -0.010965734443, -0.097202892386, -0.039967111316, -0.034955325165, 0.039254562996, -0.049311335689, -0.08597116753, -0.055584046299, -0.105081929287, -0.013528314419, -0.058946047813, 0.037216781257, 0.056174621768, 0.036424009093, 0.204451429975, -0.042802245982, -0.002692371149, -0.111207896849, 0.016353713994, -0.110939050605, 0.062631219888, 0.008561911931, 0.132969801275, -0.001232209445, -0.113646658738, 0.034691341598, 0.081854717406, -0.019807927236, -0.162925681779, 0.030731327568, -0.050723755383, 0.067496228902, 0.053878811991],
        [-0.428744623932, -0.012374428839, -0.072696219395, -0.17874937503, -0.170718568267, -0.15689419532, 0.012758731577, 0.018355433307, 0.05673478012, 0.106544285203, 0.100327849396, 0.01393296338, -0.16661054675, -0.093824201614, 0.030915422236, -0.149936842283, -0.118990577941, 0.020820766143, 0.019493688901, -0.094864319173, -0.024076035374, -0.050362544788, -0.048760156711, -0.112584469795, -0.154969426754, 0.017207175626, -0.011495929527, -0.136270584198, -0.136153503376, 0.007701895267, 0.039696960093, 0.038701987296, 0.00578118544, 0.066904607632, -0.099875097702, -0.058925564484, -0.017502573465, 0.000475552104, 0.104669104001, -0.00562715771, 0.151773769907, -0.025636271334, -0.094378745293, 0.039612762894, 0.043072330264, -0.009968120232, 0.0193005987, 0.121405838638, 0.001413894619, 0.008063215828, 0.034978868267, -0.001254407433, 0.035147135195],
        [0.029179654208, 0.148436105588, 0.094919572859, 0.023835510056, -0.208117267451, 0.028639295577, 0.086008189738, -0.019259651218, 0.142410754187, 0.035016892697, -0.093910573563, 0.024358487993, -0.03642769849, -0.014195768284, 0.023036834932, 0.079412736803, 0.065983506763, 0.065439237947, -0.015303546238, -0.006180132303, 0.029779676013, -0.021449966207, -0.044485765724, -0.036967823858, 0.127592919644, -0.023106665835, 0.023723406036, 0.070342102566, 0.132757845425, 0.114720097892, -0.122928180919, -0.027072721114, 0.009878052055, -0.120685713314, -0.098738140253, 0.003072453414, -0.042958202076, -0.040862305484, 0.087551244903, 0.081976126378, -0.011262003291, 0.125403809443, -0.019989219228, -0.011052663255, -0.134038238395, -0.129709845136, 0.017829483567, -0.058193029213, -0.073686312071, 0.029173339331, 0.288431743834, -0.03187353247, -0.062257340647],
        [-1.010848017396, 0.053588656427, 0.191779121985, 0.084814068633, -0.054250466429, 0.278286456292, 0.103130438711, -0.436053897672, -0.11688740106, 0.288035272797, 0.170246201301, -0.008249462868, -0.09913281898, 0.091294702632, -0.058080256145, 0.408906776155, -0.014886091445, -0.11342141484, -0.01689690126, -0.012438766444, 0.132807148419, 0.451608509333, 0.041529641226, -0.080684196866, -0.098432648829, 0.100235841464, 0.201236167267, 0.221595377414, 0.360291025558, 0.202214186112, 0.168145414554, -0.039722766807, -0.089267453878, 0.047370207143, -0.194228688509, 0.174604364041, 0.200035206907, -0.063922120072, 0.040422054928, 0.1822011082, -0.045921519604, 0.078195288413, -0.077838356981, -0.018613554337, -0.04689281439, 0.183807872686, -0.085885641393, -0.089355012054, -0.028501416938, 0.0876239443, 0.384326700265, -0.123993711235, -0.120131316482],
        [0.43165016188, -0.005262089061, 0.019518447368, -0.122685858493, -0.30618025246, -0.137464845252, 0.01552356007, -0.213389214381, -0.133797193811, 0.160468845858, 0.158899489766, 0.233190707385, 0.228412719982, 0.130029888723, -0.058124018232, 0.013841833687, 0.003758003738, 0.124181743851, -0.038374163018, -0.013197822833, 0.00740656211, 0.057074519811, 0.075277244766, 0.07023677164, -0.025149988485, -0.025030795181, 0.14747986997, 0.063075153343, 0.067508195459, -0.012294770177, 0.003942160866, 0.001499106465, -0.028392081727, 0.02316015029, -0.070229357793, 0.170306175215, -0.008604434137, -0.054861753011, -0.035422981176, 0.165487895899, -0.016953465908, -0.002014635497, 0.111511642775, -0.01796891396, 0.046772287071, -0.108421296644, -0.043090776276, 0.021412291433, 0.022237159661, 0.041577647356, -0.014633598227, -0.033196485644, 0.060981352766],
    ],
    maxLogAdjustment: 0.55,
    fingerprint: "db0792db00c176c05a02efc6603018642b52957dae07306b6aa5551cfdb61e8c",
};
  })(module2.exports, bundledRequire);
  const module3 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.t20LearnedV2Tempo = exports.t20LearnedV2Chase = exports.t20LearnedV2 = void 0;
// Selected on 2023–25 next-ball and complete-innings development checks.
exports.t20LearnedV2 = Object.freeze({
    "baseVersion": "t20-learned-v1",
    "residualScale": 1,
    "runLogAdjustment": 0.28,
    "wicketLogAdjustment": 0.045,
    "tailWicketLogAdjustment": -0.28,
    "maxLogAdjustment": 0.85,
    "baseFingerprint": "db0792db00c176c05a02efc6603018642b52957dae07306b6aa5551cfdb61e8c",
    "fingerprint": "983e9d8bb9c2b888b0bb1ddb699c7905ce2bc4904b91a9c9b32fc51ea2f8128b"
});
exports.t20LearnedV2Chase = Object.freeze({
    ...exports.t20LearnedV2,
    chaseLastWicketLogAdjustment: .25,
    fingerprint: '9848a6889ccd7c9532ce951d42a0cc6ff3f0051153b4e5a37e3f25295db59cc4',
});
exports.t20LearnedV2Tempo = Object.freeze({
    ...exports.t20LearnedV2Chase,
    deathTransitionStart: 82,
    deathTransitionEnd: 96,
    setFourDiscount: .14,
    setSixDiscount: .22,
    singlePowerplayRecoveryScale: .45,
    fingerprint: '7d3a3f84db7b2381fa0eb58bd90b9c3938d31902ace05aa346691844fc7394b8',
});
  })(module3.exports, bundledRequire);
  const module4 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.t20EraAwareV1 = void 0;
// Generated by packages/platform/scripts/train-t20-era-aware.py.
exports.t20EraAwareV1 = {
    version: "t20-era-aware-v1",
    outcomes: ["0", "1", "2", "3", "4", "6", "W"],
    features: [
        { "name": "intercept", "ramps": [] },
        { "name": "chase", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }] },
        { "name": "balls:0–12", "ramps": [{ "field": "balls", "start": 0, "end": 12 }] },
        { "name": "balls:12–30", "ramps": [{ "field": "balls", "start": 12, "end": 30 }] },
        { "name": "balls:30–36", "ramps": [{ "field": "balls", "start": 30, "end": 36 }] },
        { "name": "balls:36–60", "ramps": [{ "field": "balls", "start": 36, "end": 60 }] },
        { "name": "balls:60–84", "ramps": [{ "field": "balls", "start": 60, "end": 84 }] },
        { "name": "balls:84–90", "ramps": [{ "field": "balls", "start": 84, "end": 90 }] },
        { "name": "balls:90–102", "ramps": [{ "field": "balls", "start": 90, "end": 102 }] },
        { "name": "balls:102–114", "ramps": [{ "field": "balls", "start": 102, "end": 114 }] },
        { "name": "balls:114–119", "ramps": [{ "field": "balls", "start": 114, "end": 119 }] },
        { "name": "wickets:0–1", "ramps": [{ "field": "wickets", "start": 0, "end": 1 }] },
        { "name": "wickets:1–3", "ramps": [{ "field": "wickets", "start": 1, "end": 3 }] },
        { "name": "wickets:3–6", "ramps": [{ "field": "wickets", "start": 3, "end": 6 }] },
        { "name": "wickets:6–9", "ramps": [{ "field": "wickets", "start": 6, "end": 9 }] },
        { "name": "strikerBalls:0–4", "ramps": [{ "field": "strikerBalls", "start": 0, "end": 4 }] },
        { "name": "strikerBalls:4–16", "ramps": [{ "field": "strikerBalls", "start": 4, "end": 16 }] },
        { "name": "strikerBalls:16–40", "ramps": [{ "field": "strikerBalls", "start": 16, "end": 40 }] },
        { "name": "nonStrikerBalls:0–4", "ramps": [{ "field": "nonStrikerBalls", "start": 0, "end": 4 }] },
        { "name": "nonStrikerBalls:4–16", "ramps": [{ "field": "nonStrikerBalls", "start": 4, "end": 16 }] },
        { "name": "nonStrikerBalls:16–40", "ramps": [{ "field": "nonStrikerBalls", "start": 16, "end": 40 }] },
        { "name": "partnershipBalls:0–8", "ramps": [{ "field": "partnershipBalls", "start": 0, "end": 8 }] },
        { "name": "partnershipBalls:8–26", "ramps": [{ "field": "partnershipBalls", "start": 8, "end": 26 }] },
        { "name": "partnershipBalls:26–56", "ramps": [{ "field": "partnershipBalls", "start": 26, "end": 56 }] },
        { "name": "partnershipRate:0.6–1.3", "ramps": [{ "field": "partnershipRate", "start": 0.6, "end": 1.3 }] },
        { "name": "partnershipRate:1.3–1.9", "ramps": [{ "field": "partnershipRate", "start": 1.3, "end": 1.9 }] },
        { "name": "partnershipRate:1.9–2.8", "ramps": [{ "field": "partnershipRate", "start": 1.9, "end": 2.8 }] },
        { "name": "scoringRate:0.6–1.3", "ramps": [{ "field": "scoringRate", "start": 0.6, "end": 1.3 }] },
        { "name": "scoringRate:1.3–1.9", "ramps": [{ "field": "scoringRate", "start": 1.3, "end": 1.9 }] },
        { "name": "scoringRate:1.9–2.8", "ramps": [{ "field": "scoringRate", "start": 1.9, "end": 2.8 }] },
        { "name": "recentWickets6:0–1", "ramps": [{ "field": "recentWickets6", "start": 0, "end": 1 }] },
        { "name": "recentWickets6:1–2", "ramps": [{ "field": "recentWickets6", "start": 1, "end": 2 }] },
        { "name": "recentWickets12:1–2", "ramps": [{ "field": "recentWickets12", "start": 1, "end": 2 }] },
        { "name": "recentWickets12:2–3", "ramps": [{ "field": "recentWickets12", "start": 2, "end": 3 }] },
        { "name": "chase requirement:0.7–1.3", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 0.7, "end": 1.3 }] },
        { "name": "chase requirement:1.3–1.8", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 1.3, "end": 1.8 }] },
        { "name": "chase requirement:1.8–2.5", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 1.8, "end": 2.5 }] },
        { "name": "chase requirement:2.5–4", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "requiredRate", "start": 2.5, "end": 4 }] },
        { "name": "early recovery", "ramps": [{ "field": "balls", "start": 30, "end": 40, "invert": true }, { "field": "recentWickets6", "start": 0, "end": 1 }] },
        { "name": "early collapse", "ramps": [{ "field": "balls", "start": 30, "end": 40, "invert": true }, { "field": "wickets", "start": 1, "end": 3 }] },
        { "name": "early recovery with fresh striker", "ramps": [{ "field": "balls", "start": 30, "end": 40, "invert": true }, { "field": "recentWickets6", "start": 0, "end": 1 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "middle with opening pair", "ramps": [{ "field": "balls", "start": 31, "end": 42 }, { "field": "balls", "start": 84, "end": 94, "invert": true }, { "field": "wickets", "start": 0, "end": 1, "invert": true }] },
        { "name": "middle with settled pair", "ramps": [{ "field": "balls", "start": 31, "end": 42 }, { "field": "balls", "start": 84, "end": 94, "invert": true }, { "field": "strikerBalls", "start": 7, "end": 18 }, { "field": "nonStrikerBalls", "start": 7, "end": 18 }] },
        { "name": "death with fresh striker", "ramps": [{ "field": "balls", "start": 84, "end": 96 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "death with set striker", "ramps": [{ "field": "balls", "start": 84, "end": 96 }, { "field": "strikerBalls", "start": 7, "end": 18 }] },
        { "name": "death with fresh striker and set partner", "ramps": [{ "field": "balls", "start": 84, "end": 96 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }, { "field": "nonStrikerBalls", "start": 7, "end": 18 }] },
        { "name": "late first-innings tail", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1, "invert": true }, { "field": "balls", "start": 84, "end": 96 }, { "field": "wickets", "start": 5, "end": 8 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "chase death", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "balls", "start": 84, "end": 96 }] },
        { "name": "late chase with pressure", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "balls", "start": 102, "end": 113 }, { "field": "requiredRate", "start": 1.4, "end": 3 }] },
        { "name": "late chase with fresh striker and pressure", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "balls", "start": 102, "end": 113 }, { "field": "requiredRate", "start": 1.4, "end": 3 }, { "field": "strikerBalls", "start": 1, "end": 8, "invert": true }] },
        { "name": "chase winning runs in reach", "ramps": [{ "field": "inningsIndex", "start": 0, "end": 1 }, { "field": "runsNeeded", "start": 1, "end": 8, "invert": true }] },
        { "name": "over-ending delivery", "ramps": [{ "field": "overFinalBall", "start": 0, "end": 1 }] },
        { "name": "over-ending delivery with exposed tail", "ramps": [{ "field": "overFinalBall", "start": 0, "end": 1 }, { "field": "wickets", "start": 5, "end": 8 }] },
    ],
    coefficients: [
        [1.178760939368, 0.14967584101, -0.110585363455, -0.084872357206, 0.314020376231, -0.063321285789, -0.244705048928, 0.369412080081, -0.159832088748, -0.393487349534, -0.287792041924, -0.044251377541, 0.104573127135, 0.111488260923, 0.421257420901, -0.362663611879, -0.164278985939, -0.168234598215, -0.019515725493, 0.088308264423, -0.036057256925, -0.232464897522, -0.02483105106, 0.089406373348, 0.054668029833, 0.000584907287, -0.099602014505, -0.157077572515, -0.120494496108, -0.156261752963, -0.010362347011, 0.060821344845, 0.035926359758, -0.030049356365, -0.00649258268, -0.198503249136, -0.128993086984, 0.158671810943, -0.199319701633, -0.171711080429, 0.046937041739, 0.151803761737, 0.052851576604, -0.178734726193, 0.262344425005, 0.049128574133, -0.210519144648, 0.027047298512, 0.33495050667, -0.114016093803, -0.175292769644, 0.038688171797, 0.024162420064],
        [0.263858000057, -0.20790381081, 0.007057808524, 0.18744377409, 0.126702180036, -0.050119346081, -0.01482636959, 0.184077249667, 0.098312407853, -0.364332512818, -0.243180933272, -0.090965432775, -0.019161656914, -0.129614659981, -0.123970972959, -0.052104696728, 0.15281404998, -0.028950342943, 0.006375516044, 0.064249667153, -0.101586163024, -0.1127079908, 0.04067314114, 0.103870452199, 0.048629083731, -0.027748876656, -0.181699982495, 0.07429866724, -0.121496284957, -0.12142152656, -0.020296483203, -0.0701549552, 0.007126349724, -0.03186241455, 0.259160972997, -0.026821023909, 0.002783791165, 0.116195098611, -0.014142323041, -0.125372075601, -0.185163460884, -0.330524370513, -0.101790515961, 0.181611571346, -0.050465329885, -0.012595118669, 0.230559346738, -0.006481265403, -0.106005168368, -0.083594897102, -0.460087978631, 0.083647991269, 0.008928612621],
        [-0.491164504211, -0.138631711127, -0.148461839707, 0.059904929204, 0.296239406108, 0.094892838143, 0.028675262485, 0.092839181054, 0.101637697809, 0.154511947836, 0.187096935911, -0.10860611641, 0.015212772469, -0.06486287658, -0.206273346828, 0.070201527276, 0.078780757852, 0.094965036027, 0.080397389207, -0.021592576425, -0.011763483056, -0.097220998435, -0.040226593675, -0.035517592788, 0.038410743244, -0.051389217103, -0.086641682634, -0.045034007246, -0.087959703905, -0.011496725505, -0.059716865489, 0.037391859176, 0.055211081503, 0.035525609276, 0.203144154301, -0.040169557826, -0.002260652839, -0.109432680548, 0.016926166917, -0.108942034402, 0.063075939557, 0.008933673556, 0.134419979128, -0.002389434785, -0.112342321324, 0.035653858228, 0.083057126127, -0.020836607791, -0.164214263364, 0.030475111918, -0.050229171728, 0.067168666973, 0.054420527642],
        [-0.382540542395, -0.014866557886, -0.06896794583, -0.180744427889, -0.171683670323, -0.15826653951, 0.009970479043, 0.01542927565, 0.053538142613, 0.104139864646, 0.099595267367, 0.019519760862, -0.160043789691, -0.0905609769, 0.032135277905, -0.145895065834, -0.121645736399, 0.017780410874, 0.025914220977, -0.096434971162, -0.026784562901, -0.046793014388, -0.051585852468, -0.114692494035, -0.138257820721, 0.03513781715, -0.008596182018, -0.111952084048, -0.098389752636, 0.010397075969, 0.04256871701, 0.038734598223, 0.006855645227, 0.06618983218, -0.099176152134, -0.046518008387, -0.01262393177, 0.000962100892, 0.108141844951, -0.003001398872, 0.154940682309, -0.026398146087, -0.095186953594, 0.038317518544, 0.042367337311, -0.009752355647, 0.019534590273, 0.118874251002, 0.000669552215, 0.00768957647, 0.03487229896, -0.00052977804, 0.035379992363],
        [0.021316052169, 0.155702758357, 0.101770133097, 0.036793948187, -0.207345433336, 0.031345126649, 0.092055866046, -0.016778471207, 0.147678824595, 0.040048322388, -0.090640027475, 0.014834399772, -0.048393278219, -0.026473040871, 0.01095604121, 0.074403771461, 0.065874214566, 0.067883458449, -0.02406625078, -0.006601149393, 0.03134189954, -0.020245088157, -0.044305794614, -0.035425317777, 0.128506684771, -0.024449300572, 0.024894233662, 0.024605897531, 0.08600524573, 0.103498243236, -0.123681277185, -0.02757775252, 0.010265196711, -0.115655456667, -0.095506938022, -0.01448841614, -0.04528880609, -0.041099112167, 0.086668027295, 0.073189398475, -0.01330925946, 0.12263177638, -0.020913870457, -0.007527620171, -0.136966128742, -0.133659571016, 0.012530257633, -0.056371274158, -0.066912747778, 0.030061396423, 0.284505730832, -0.03204369297, -0.062871495299],
        [-1.023244141464, 0.061265324111, 0.199749006013, 0.10365781972, -0.051776764977, 0.282678262729, 0.113062219643, -0.431804898505, -0.107753255992, 0.298933930181, 0.176494769397, -0.022933929528, -0.120367347718, 0.069900310828, -0.076125574424, 0.404037674725, -0.015614033446, -0.107335519149, -0.029336811139, -0.014994976849, 0.137324887825, 0.452013917814, 0.044666763179, -0.077777962252, -0.104739143178, 0.095249827797, 0.20442823843, 0.155764345817, 0.275421182471, 0.187700895889, 0.168207413273, -0.040442029189, -0.086768524589, 0.052291099755, -0.19073994394, 0.157216338478, 0.195413229758, -0.071360726988, 0.037061640607, 0.17046984105, -0.049254636101, 0.075668494934, -0.081424918089, -0.013400693069, -0.051820255839, 0.179532934996, -0.091461899821, -0.083629767269, -0.020902016504, 0.088082803198, 0.381010855425, -0.123541532386, -0.121255153883],
        [0.426440780901, -0.005291894942, 0.019059619937, -0.122480046295, -0.306159197486, -0.137190477783, 0.015683079104, -0.213268164506, -0.133575373827, 0.16011460494, 0.158425514418, 0.232772103971, 0.228120949435, 0.130117785283, -0.058010722695, 0.012459314916, 0.00406200337, 0.123926687543, -0.039801502661, -0.0129718243, 0.007518480509, 0.057619234281, 0.075617475853, 0.070153644543, -0.026861806475, -0.02757184821, 0.147210434082, 0.059576226935, 0.067060627118, -0.01242362042, 0.00333587518, 0.001226126636, -0.028628618605, 0.023571707209, -0.07042524099, 0.169255976553, -0.009015407604, -0.053943865115, -0.035448742512, 0.165314114665, -0.017202115402, -0.002079993844, 0.112144804206, -0.017897150301, 0.046925074483, -0.10832737507, -0.043702086854, 0.021337716123, 0.02240971729, 0.041329990653, -0.014771901599, -0.033448732238, 0.061238716354],
    ],
    eraLogAdjustments: [-0.106923772227, 0.000122893304, -0.008817512092, -0.241803901295, 0.125833092397, 0.203937088031, 0.027646896609],
    maxLogAdjustment: 0.55,
    fingerprint: "ca3f63de70995f4435dfe5e05a2c7983f2b3278e6c206e102116a29b9ac0aa93",
};
  })(module4.exports, bundledRequire);
  const module5 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.t20CatBoostTrialData = exports.t20CatBoostTrial = void 0;
// Generated by scripts/pack-catboost-trial.mjs from the frozen 10% T20I evaluation model.
exports.t20CatBoostTrial = Object.freeze({
    "version": "t20-catboost-10-trial-v1",
    "sourceSha256": "856e3ce2e0d9aa09811d030fa14772cdd2ad7a1a0f1ea1c0c7510a19def6f97d",
    "isIpl": true,
    "season": 2026,
    "temperature": 1,
    "learnedShare": 0.5,
    "maxResolverDraws": 512,
    "fingerprint": "98e81f76185be9ff3543be6c610c0179502a18607eab4d989a5bf44de435f6e5",
    "depth": 5,
    "treeCount": 150,
    "splitCount": 287
});
exports.t20CatBoostTrialData = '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' +
    'v+KhOLGsNlO/EH90N7gWUr/V8d28DlZWvwNXDaeTzFK/AG8MoEsAU78H+1MmlGRAv3gSQ0QYOju/sefGAjXCM7+7xosbZHAyv92/N8/NYTe/DBAmrsijM7/d' +
    'cJMFbqdhPwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAG6FeU4OA7o/wszQ7K+Cwj8aDC5jFVigv2dzrHKY' +
    'B7e/aBgQgi5xlb9ARqCZIa6qvysgBy3dQqq/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABj0I5N6fav' +
    'P19W0mH7MMI/UHqDZ10VoL+mhrT4+Ly3v9+WnRO/BXC/gQBBEfi7nb9QY9eQ00yovwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAdIS4o2dEwT+sjJzEYE22P3ymErz3DJ+/on9Vs+7Zt7/JkL//F3Ccv/Tfk2T6SKq/gfXl3QDik78AAAAAAAAAAAAAAAAAAAAAAAAA' +
    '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' +
    'v7Zr7tG7Naa/Idk7dvaprj8vwdx9ZbBqvw==';
  })(module5.exports, bundledRequire);
  const module6 = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.t20CatBoostTrial = void 0;
exports.catBoostTrialProbabilities = catBoostTrialProbabilities;
exports.catBoostTrialOutcome = catBoostTrialOutcome;
const t20_catboost_trial_data_js_1 = require("./t20-catboost-trial-data.js");
Object.defineProperty(exports, "t20CatBoostTrial", { enumerable: true, get: function () { return t20_catboost_trial_data_js_1.t20CatBoostTrial; } });
const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const classCount = 7;
function decodeModelBytes(encoded) {
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    const bytes = new Uint8Array(encoded.length * 3 / 4 - padding);
    for (let index = 0, offset = 0; index < encoded.length; index += 4, offset += 3) {
        const first = base64.indexOf(encoded[index]);
        const second = base64.indexOf(encoded[index + 1]);
        const third = base64.indexOf(encoded[index + 2]);
        const fourth = base64.indexOf(encoded[index + 3]);
        bytes[offset] = (first << 2) | (second >>> 4);
        if (offset + 1 < bytes.length)
            bytes[offset + 1] = (second << 4) | (third >>> 2);
        if (offset + 2 < bytes.length)
            bytes[offset + 2] = (third << 6) | fourth;
    }
    return new DataView(bytes.buffer);
}
function loadModel() {
    const { depth, splitCount, treeCount } = t20_catboost_trial_data_js_1.t20CatBoostTrial;
    const data = decodeModelBytes(t20_catboost_trial_data_js_1.t20CatBoostTrialData);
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
let model;
/** Conditional odds for ordinary legal deliveries in the frozen IPL scoring context. */
function catBoostTrialProbabilities(state) {
    const { depth, splitCount, treeCount, isIpl, season, temperature } = t20_catboost_trial_data_js_1.t20CatBoostTrial;
    const { splitFeatures, splitThresholds, treeSplits, treeLeaves, leafBlock } = model ??= loadModel();
    const { balls, runs, wickets, inningsIndex, target, strikerBalls, nonStrikerBalls, partnershipBalls, partnershipRuns, recentWickets6, recentWickets12, ballsSinceWicket } = state;
    const runsNeeded = target === null ? 0 : target - runs;
    const maxRunningRuns = target === null ? 3 : Math.min(3, runsNeeded);
    const features = Float32Array.of(balls, wickets, inningsIndex, strikerBalls, nonStrikerBalls, partnershipBalls, recentWickets6, recentWickets12, runsNeeded, runsNeeded / Math.max(1, 120 - balls), (runs + 18) / (balls + 12), (partnershipRuns + 9) / (partnershipBalls + 6), Number(balls % 6 === 5), ballsSinceWicket ?? 120, Number(isIpl), season);
    const directions = new Uint8Array(splitCount);
    for (let split = 0; split < splitCount; split++) {
        directions[split] = Number(features[splitFeatures[split]] > splitThresholds[split]);
    }
    const scores = new Float64Array(classCount);
    for (let tree = 0; tree < treeCount; tree++) {
        let leaf = 0;
        for (let bit = 0; bit < depth; bit++)
            leaf |= directions[treeSplits[tree * depth + bit]] << bit;
        const offset = tree * leafBlock + leaf * classCount;
        for (let kind = 0; kind < classCount; kind++)
            scores[kind] += treeLeaves[offset + kind];
    }
    for (let kind = 1; kind <= 3; kind++) {
        if (kind > maxRunningRuns)
            scores[kind] = -Infinity;
    }
    const maximum = Math.max(...scores);
    const weights = Array.from(scores, score => Math.exp((score - maximum) / temperature));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map(weight => weight / total);
}
function catBoostTrialOutcome(state, draw) {
    if (draw() >= t20_catboost_trial_data_js_1.t20CatBoostTrial.learnedShare)
        return -1;
    const probabilities = catBoostTrialProbabilities(state);
    let remaining = draw();
    for (const [index, probability] of probabilities.entries()) {
        remaining -= probability;
        if (remaining < 0)
            return index;
    }
    return classCount - 1;
}
  })(module6.exports, bundledRequire);
  const engineModule = { exports: {} };
  (function (exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BOWLER_DISMISSALS = exports.T20_CATBOOST_TRIAL_RULES = exports.T20_ERA_AWARE_RULES = exports.T20_LEARNED_RULES_V2_TEMPO = exports.T20_LEARNED_RULES_V2_CHASE = exports.T20_LEARNED_RULES_V2 = exports.T20_LEARNED_RULES = exports.T20_SITUATIONAL_RULES_V2 = exports.T20_SITUATIONAL_RULES = exports.T20_LEAGUE_CALIBRATION = exports.T20_LEAGUE_CALIBRATION_V1 = void 0;
exports.supportsT20RulesVersion = supportsT20RulesVersion;
exports.resolvePlayerAttributes = resolvePlayerAttributes;
exports.resolvePitchProfile = resolvePitchProfile;
exports.formatOvers = formatOvers;
exports.createMatch = createMatch;
exports.currentInnings = currentInnings;
exports.eligibleBowlers = eligibleBowlers;
exports.setBowler = setBowler;
exports.setBattingIntent = setBattingIntent;
exports.previewT20CleanOdds = previewT20CleanOdds;
exports.describeDelivery = describeDelivery;
exports.describeMatchDelivery = describeMatchDelivery;
exports.deliveryContact = deliveryContact;
exports.chooseFollowOn = chooseFollowOn;
exports.canDeclare = canDeclare;
exports.declareInnings = declareInnings;
exports.canTakeNewBall = canTakeNewBall;
exports.takeNewBall = takeNewBall;
exports.playBall = playBall;
exports.playOver = playOver;
exports.playSession = playSession;
exports.simulate = simulate;
exports.playSuperOver = playSuperOver;
const t20_batting_approach_js_1 = require("./t20-batting-approach.js");
const t20_learned_v1_model_js_1 = require("./t20-learned-v1-model.js");
const t20_learned_v2_calibration_js_1 = require("./t20-learned-v2-calibration.js");
const t20_era_aware_v1_model_js_1 = require("./t20-era-aware-v1-model.js");
const t20_next_ball_model_js_1 = require("./t20-next-ball-model.js");
const t20_catboost_trial_js_1 = require("./t20-catboost-trial.js");
const BATTING_ATTRIBUTES = [
    'defence', 'timing', 'judgement', 'placement', 'power', 'vsPace', 'vsFingerSpin', 'vsWristSpin',
    'runningSpeed', 'runningJudgement'
];
const BOWLING_ATTRIBUTES = [
    'accuracy', 'frontFootDiscipline', 'speed', 'seam', 'swing', 'bounce', 'turn', 'drift', 'dip',
    'flight', 'deception', 'stamina'
];
const FIELDING_ATTRIBUTES = ['catching', 'range', 'groundFielding', 'throwing', 'anticipation'];
const KEEPING_ATTRIBUTES = ['takesPace', 'takesSpin', 'reactions', 'stumping', 'standingUp'];
exports.T20_LEAGUE_CALIBRATION_V1 = Object.freeze({
    version: 'ipl-2023-25-v1',
    settings: Object.freeze({
        scoring: 1, boundaries: 1, powerplayScoring: 1.20, middleScoring: 1.06, deathScoring: 1,
        powerplayWickets: .86, middleWickets: .83, deathWickets: .96,
        batting: .75, bowling: .75, fielding: 1, pitch: 1, pressure: 1.05, recovery: .75,
        chaseScoring: 1.02, chaseWickets: .91, chaseDeathScoring: 1, chaseDeathWickets: 1,
    }),
});
exports.T20_LEAGUE_CALIBRATION = Object.freeze({
    version: 'ipl-2023-25-v2',
    settings: Object.freeze({
        ...exports.T20_LEAGUE_CALIBRATION_V1.settings,
        scoring: .99,
        powerplayWickets: .806, middleWickets: .778, deathWickets: .900, chaseWickets: .989,
        lowerOrderWickets: 1.259, chaseLowerOrderWickets: 1.179,
    }),
});
exports.T20_SITUATIONAL_RULES = Object.freeze({
    version: 't20-situational-v1',
    settings: Object.freeze({ ...exports.T20_LEAGUE_CALIBRATION.settings, chaseScoring: 1 }),
});
exports.T20_SITUATIONAL_RULES_V2 = Object.freeze({
    version: 't20-situational-v2',
    settings: Object.freeze({ ...exports.T20_SITUATIONAL_RULES.settings }),
});
exports.T20_LEARNED_RULES = Object.freeze({
    version: 't20-learned-v1',
    settings: Object.freeze({ ...exports.T20_SITUATIONAL_RULES_V2.settings }),
    modelFingerprint: t20_learned_v1_model_js_1.t20LearnedV1.fingerprint,
});
exports.T20_LEARNED_RULES_V2 = Object.freeze({
    version: 't20-learned-v2',
    settings: exports.T20_LEARNED_RULES.settings,
    modelFingerprint: t20_learned_v2_calibration_js_1.t20LearnedV2.fingerprint,
    baseModelFingerprint: t20_learned_v2_calibration_js_1.t20LearnedV2.baseFingerprint,
});
exports.T20_LEARNED_RULES_V2_CHASE = Object.freeze({
    version: 't20-learned-v2.1',
    settings: exports.T20_LEARNED_RULES_V2.settings,
    modelFingerprint: t20_learned_v2_calibration_js_1.t20LearnedV2Chase.fingerprint,
    baseModelFingerprint: t20_learned_v2_calibration_js_1.t20LearnedV2Chase.baseFingerprint,
});
exports.T20_LEARNED_RULES_V2_TEMPO = Object.freeze({
    version: 't20-learned-v2.2',
    settings: exports.T20_LEARNED_RULES_V2_CHASE.settings,
    modelFingerprint: t20_learned_v2_calibration_js_1.t20LearnedV2Tempo.fingerprint,
    baseModelFingerprint: t20_learned_v2_calibration_js_1.t20LearnedV2Tempo.baseFingerprint,
});
exports.T20_ERA_AWARE_RULES = Object.freeze({
    version: 't20-era-aware-v1',
    settings: exports.T20_SITUATIONAL_RULES_V2.settings,
    modelFingerprint: t20_era_aware_v1_model_js_1.t20EraAwareV1.fingerprint,
});
exports.T20_CATBOOST_TRIAL_RULES = Object.freeze({
    version: t20_catboost_trial_js_1.t20CatBoostTrial.version,
    settings: exports.T20_LEARNED_RULES_V2_CHASE.settings,
    modelFingerprint: t20_catboost_trial_js_1.t20CatBoostTrial.fingerprint,
});
const T20_LEAGUE_CALIBRATIONS = {
    [exports.T20_LEAGUE_CALIBRATION_V1.version]: exports.T20_LEAGUE_CALIBRATION_V1,
    [exports.T20_LEAGUE_CALIBRATION.version]: exports.T20_LEAGUE_CALIBRATION,
    [exports.T20_SITUATIONAL_RULES.version]: exports.T20_SITUATIONAL_RULES,
    [exports.T20_SITUATIONAL_RULES_V2.version]: exports.T20_SITUATIONAL_RULES_V2,
    [exports.T20_LEARNED_RULES.version]: exports.T20_LEARNED_RULES,
    [exports.T20_LEARNED_RULES_V2.version]: exports.T20_LEARNED_RULES_V2,
    [exports.T20_LEARNED_RULES_V2_CHASE.version]: exports.T20_LEARNED_RULES_V2_CHASE,
    [exports.T20_LEARNED_RULES_V2_TEMPO.version]: exports.T20_LEARNED_RULES_V2_TEMPO,
    [exports.T20_ERA_AWARE_RULES.version]: exports.T20_ERA_AWARE_RULES,
    [exports.T20_CATBOOST_TRIAL_RULES.version]: exports.T20_CATBOOST_TRIAL_RULES,
};
function supportsT20RulesVersion(value) {
    return typeof value === 'string' && Object.hasOwn(T20_LEAGUE_CALIBRATIONS, value);
}
exports.BOWLER_DISMISSALS = ['caught', 'bowled', 'lbw', 'stumped'];
const FORMATS = {
    T20: { overs: 20, bowlerLimit: 4, attack: 0.45 },
    ODI: { overs: 50, bowlerLimit: 10, attack: -0.25 },
    FC: { days: 4, followOnLead: 150, attack: -0.4 },
    TEST: { days: 5, followOnLead: 200, attack: -0.45 }
};
const BALLS_PER_SESSION = 30 * 6;
const BALLS_PER_DAY = 3 * BALLS_PER_SESSION;
const NEW_BALL_AGE = 80 * 6;
const SESSIONS = ['Morning', 'Afternoon', 'Evening'];
const INTENTS = {
    defensive: -0.75,
    cautious: -0.35,
    balanced: 0,
    positive: 0.35,
    aggressive: 0.75,
    attack: 0.75
};
const MODULUS = 2147483647;
function limit(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}
function rating(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? limit(value, 0, 100) : fallback;
}
function intent(value) {
    const normalized = String(value).toLowerCase();
    return Object.hasOwn(INTENTS, normalized) ? normalized : 'balanced';
}
function seedNumber(seed) {
    let value = 2166136261;
    for (const character of String(seed)) {
        value = Math.imul(value ^ character.codePointAt(0), 16777619);
    }
    return ((value >>> 0) % (MODULUS - 1)) + 1;
}
function resolveAttributeGroup(keys, provided, base, playerId, group) {
    const result = {};
    for (const key of keys) {
        const variation = seedNumber(`${typeof playerId}:${playerId}:${group}:${key}`) % 13 - 6;
        result[key] = Math.round(limit(rating(provided?.[key], base + variation), 1, 100));
    }
    return result;
}
function resolvePlayerAttributes(player) {
    const given = player.attributes;
    return {
        batting: resolveAttributeGroup(BATTING_ATTRIBUTES, given?.batting, rating(player.batting, 50), player.id, 'batting'),
        bowling: resolveAttributeGroup(BOWLING_ATTRIBUTES, given?.bowling, rating(player.bowling, 35), player.id, 'bowling'),
        fielding: resolveAttributeGroup(FIELDING_ATTRIBUTES, given?.fielding, rating(player.fielding, 50), player.id, 'fielding'),
        keeping: resolveAttributeGroup(KEEPING_ATTRIBUTES, given?.keeping, rating(player.keeping, 25), player.id, 'keeping'),
        consistency: Math.round(limit(rating(given?.consistency, 48 + seedNumber(`${typeof player.id}:${player.id}:consistency`) % 17), 1, 100))
    };
}
function resolvePitchProfile(pitch = 'Balanced', overrides = {}) {
    const base = {
        seam: 50, grip: 50, carry: 50, irregularBounce: 50, rough: 0, outfieldSpeed: 50,
        boundaryMetres: 70, dew: 0, swingAvailability: 50, wearRate: 1
    };
    if (/green|seam/i.test(pitch))
        Object.assign(base, { seam: 87, grip: 32, carry: 64, swingAvailability: 69, outfieldSpeed: 45, wearRate: 0.9 });
    else if (/dry|turn|dust|spin/i.test(pitch))
        Object.assign(base, { seam: 25, grip: 86, carry: 42, irregularBounce: 67, rough: 24, swingAvailability: 38, wearRate: 1.35 });
    else if (/flat|hard|bat/i.test(pitch))
        Object.assign(base, { seam: 28, grip: 32, carry: 70, irregularBounce: 26, outfieldSpeed: 69, wearRate: 0.65 });
    return {
        seam: rating(overrides.seam, base.seam),
        grip: rating(overrides.grip, base.grip),
        carry: rating(overrides.carry, base.carry),
        irregularBounce: rating(overrides.irregularBounce, base.irregularBounce),
        rough: rating(overrides.rough, base.rough),
        outfieldSpeed: rating(overrides.outfieldSpeed, base.outfieldSpeed),
        boundaryMetres: typeof overrides.boundaryMetres === 'number' && Number.isFinite(overrides.boundaryMetres)
            ? limit(overrides.boundaryMetres, 45, 95) : base.boundaryMetres,
        dew: rating(overrides.dew, base.dew),
        swingAvailability: rating(overrides.swingAvailability, base.swingAvailability),
        wearRate: typeof overrides.wearRate === 'number' && Number.isFinite(overrides.wearRate)
            ? limit(overrides.wearRate, 0, 2.5) : base.wearRate
    };
}
function random(match) {
    match.randomState = (match.randomState * 48271) % MODULUS;
    return match.randomState / MODULUS;
}
function normalizeTeam(team, weighted = false, seed = 1) {
    if (!team || !Array.isArray(team.players) || team.players.length !== 11) {
        throw new Error('Select eleven players for each side.');
    }
    const players = team.players.map(({ attributes, ...player }) => ({
        ...player, ...(!weighted && attributes ? { attributes: attributes } : {}),
        batting: rating(player.batting, 50),
        bowling: rating(player.bowling, 35),
        fielding: rating(player.fielding, 50),
        keeping: rating(player.keeping, 25),
        form: rating(player.form, 50),
        fatigue: rating(player.fatigue, 0)
    }));
    const ids = new Set(players.map((player) => player.id));
    if (ids.has(undefined) || ids.has(null) || ids.size !== 11) {
        throw new Error('Each player in the XI needs a unique identifier.');
    }
    if (weighted) {
        for (const [index, player] of players.entries()) {
            player.attributes = resolvePlayerAttributes(team.players[index]);
            player.matchFatigue = player.fatigue / 100;
            const shock = 12 * seedNumber(`${seed}:${team.id}:${player.id}:form`) / MODULUS - 6;
            player.matchFormOffset = 4 * (player.form - 50) / 50 + (1 - player.attributes.consistency / 100) * shock;
        }
    }
    const preferred = Array.isArray(team.bowlingOrder)
        ? [...new Set(team.bowlingOrder.filter((id) => ids.has(id)))]
        : [];
    if (preferred.length < 5) {
        const ranked = [...players].sort((a, b) => b.bowling - a.bowling);
        for (const player of ranked) {
            if (!preferred.includes(player.id))
                preferred.push(player.id);
            if (preferred.length === 5)
                break;
        }
    }
    return { ...team, players, battingIntent: intent(team.battingIntent), bowlingOrder: preferred };
}
function formatOvers(balls) {
    return Math.floor(balls / 6) + '.' + (balls % 6);
}
function inningsFor(battingTeam, bowlingTeam, target, number = 1, weighted = false) {
    return {
        teamId: battingTeam.id,
        teamName: battingTeam.name,
        bowlingTeamId: bowlingTeam.id,
        number,
        target,
        runs: 0,
        wickets: 0,
        balls: 0,
        extras: { wides: 0, noBalls: 0, total: 0, ...(weighted ? { byes: 0, legByes: 0 } : {}) },
        batting: battingTeam.players.map((player, index) => ({
            id: player.id,
            name: player.name,
            started: index < 2,
            runs: 0,
            balls: 0,
            fours: 0,
            sixes: 0,
            dismissal: null
        })),
        bowling: bowlingTeam.players.map((player) => ({
            id: player.id,
            name: player.name,
            balls: 0,
            runs: 0,
            wickets: 0,
            wides: 0,
            noBalls: 0,
            maidens: 0
        })),
        events: [],
        battingIntent: battingTeam.battingIntent,
        striker: 0,
        nonStriker: 1,
        nextBatter: 2,
        bowlerId: null,
        previousBowlerId: null,
        nextBowlerId: null,
        overRuns: 0,
        freeHit: false,
        newBallAt: 0,
        newBalls: 1,
        endReason: null
    };
}
function isFormat(value) {
    return Object.hasOwn(FORMATS, value);
}
function usesWeightedEngine(version) {
    if (version == null || version === 'v1')
        return false;
    if (version === 'v2')
        return true;
    throw new Error('This match uses an unsupported engine version.');
}
function validEraWeight(weight) {
    return typeof weight === 'number' && Number.isFinite(weight) && weight >= 0 && weight <= 1;
}
function createMatch({ home, away, format = 'T20', pitch = 'Balanced', pitchProfile, engineVersion, fieldingTraceVersion, t20Calibration, t20EraWeight, seed = 1, toss = 'auto', managedTeamId, tossTeamId = managedTeamId === undefined ? home?.id : managedTeamId, humanTeamIds }) {
    const normalizedFormat = String(format).toUpperCase();
    const aliases = { OD: 'ODI', 'ONE DAY': 'ODI', 'FIRST-CLASS': 'FC', 'FIRST CLASS': 'FC' };
    const key = Object.hasOwn(aliases, normalizedFormat) ? aliases[normalizedFormat] : normalizedFormat;
    if (!isFormat(key))
        throw new Error('Choose T20, ODI, first-class or Test cricket.');
    if (home?.id == null || away?.id == null || home.id === away.id) {
        throw new Error('Select two different sides.');
    }
    const rules = FORMATS[key];
    const localTeamId = managedTeamId === undefined ? tossTeamId : managedTeamId;
    const humanIds = Array.isArray(humanTeamIds) ? humanTeamIds : [localTeamId];
    const weighted = usesWeightedEngine(engineVersion);
    if (t20Calibration !== undefined && (!weighted || key !== 'T20' || !supportsT20RulesVersion(t20Calibration))) {
        throw new Error('Unsupported calibration for this match.');
    }
    if (t20EraWeight !== undefined && (t20Calibration !== exports.T20_ERA_AWARE_RULES.version || !validEraWeight(t20EraWeight))) {
        throw new Error('Set an era weight between zero and one on an era-aware T20 match.');
    }
    const match = {
        home: normalizeTeam(home, weighted, seed),
        away: normalizeTeam(away, weighted, seed),
        format: key,
        overs: rules.overs ?? null,
        managedTeamId: localTeamId,
        humanTeamIds: [...new Set(humanIds.filter((id) => id === home.id || id === away.id))],
        pitch: String(pitch),
        seed,
        randomState: seedNumber(seed),
        toss: null,
        innings: [],
        inningsIndex: 0,
        target: null,
        status: 'live',
        result: null
    };
    if (weighted) {
        match.engineVersion = 'v2';
        match.pitchProfile = resolvePitchProfile(String(pitch), pitchProfile);
        if (fieldingTraceVersion === 1)
            match.fieldingTraceVersion = 1;
    }
    if (t20Calibration !== undefined) {
        const profile = T20_LEAGUE_CALIBRATIONS[t20Calibration];
        match.t20Calibration = { version: t20Calibration, settings: { ...profile.settings } };
        if ('modelFingerprint' in profile)
            match.t20Calibration.modelFingerprint = profile.modelFingerprint;
        if (t20Calibration === exports.T20_ERA_AWARE_RULES.version)
            match.t20Calibration.eraWeight = t20EraWeight ?? 0;
    }
    if (rules.days) {
        match.clock = {
            day: 1, days: rules.days, session: SESSIONS[0], balls: 0, ballsPerDay: BALLS_PER_DAY,
            remainingBalls: rules.days * BALLS_PER_DAY, ballAge: 0
        };
        match.followOn = null;
    }
    const winner = random(match) < 0.5 ? match.home : match.away;
    const loser = winner.id === match.home.id ? match.away : match.home;
    const green = weighted ? match.pitchProfile.seam >= 70 : /green|seam/i.test(match.pitch);
    const batPreference = match.clock ? (green ? 0.44 : 0.68) : 0.5;
    const decision = winner.id === tossTeamId && (toss === 'bat' || toss === 'bowl')
        ? toss
        : random(match) < batPreference ? 'bat' : 'bowl';
    match.toss = { teamId: winner.id, teamName: winner.name, decision };
    const [batting, bowling] = decision === 'bat' ? [winner, loser] : [loser, winner];
    match.innings.push(inningsFor(batting, bowling, null, 1, weighted));
    return match;
}
function currentInnings(match) {
    return match.innings[match.inningsIndex];
}
function teamFor(match, id) {
    return match.home.id === id ? match.home : match.away;
}
function pendingFollowOn(match) {
    return match.followOn?.decision === null;
}
function humanControls(match, teamId) {
    return match.humanTeamIds?.includes(teamId) ?? match.managedTeamId === teamId;
}
function wicketLimit(match) {
    return match.superOver ? 2 : 10;
}
function eligibleBowlers(match) {
    if (match.status !== 'live' || pendingFollowOn(match))
        return [];
    const innings = currentInnings(match);
    if (innings.bowlerId !== null)
        return [];
    const ballLimit = match.clock ? Infinity : 6 * (match.superOver ? 1 : FORMATS[match.format].bowlerLimit);
    return innings.bowling.filter((row) => (row.id !== innings.previousBowlerId && row.balls < ballLimit));
}
function setBowler(match, id) {
    if (!eligibleBowlers(match).some((row) => row.id === id))
        return false;
    currentInnings(match).nextBowlerId = id;
    return true;
}
function setBattingIntent(match, value) {
    if (match.status !== 'live' || pendingFollowOn(match))
        return false;
    currentInnings(match).battingIntent = intent(value);
    return true;
}
function selectBowler(match, innings, team) {
    const eligible = eligibleBowlers(match);
    if (eligible.some((row) => row.id === innings.nextBowlerId))
        return innings.nextBowlerId;
    const order = match.clock ? team.bowlingOrder.slice(0, 5) : team.bowlingOrder;
    const over = Math.floor(innings.balls / 6);
    const first = match.clock
        ? (Math.floor(over / 8) * 2 + over % 2) % order.length
        : over % order.length;
    const preferred = [...order.slice(first), ...order.slice(0, first)];
    for (const id of preferred) {
        if (eligible.some((row) => row.id === id))
            return id;
    }
    return [...eligible].sort((a, b) => {
        const playerA = team.players.find((player) => player.id === a.id);
        const playerB = team.players.find((player) => player.id === b.id);
        return playerB.bowling - playerA.bowling;
    })[0].id;
}
function pitchEffects(match, innings, bowler) {
    const pitch = match.pitch.toLowerCase();
    const style = String(bowler.style).toLowerCase();
    const spinner = /spin|ortho|break|unorthodox|chinaman|slow/.test(style);
    const progress = match.clock
        ? match.clock.balls / (match.clock.balls + match.clock.remainingBalls)
        : innings.balls / (6 * match.overs);
    if (match.clock) {
        const newBall = Math.max(0, 1 - match.clock.ballAge / 132);
        const green = /green|seam/.test(pitch);
        const dry = /dry|turn|dust|spin/.test(pitch);
        const flat = /flat|hard|bat/.test(pitch);
        let control = spinner ? (0.03 + 0.1 * progress) * (1 - 0.7 * newBall) : 0.11 * newBall;
        if (green)
            control += spinner ? 0.01 : 0.16 * (1 - 0.45 * progress) * (0.5 + 0.5 * newBall);
        if (dry && spinner)
            control += 0.12 + 0.14 * progress;
        if (flat)
            control -= 0.085 - 0.035 * progress;
        return { control, scoring: flat ? 0.055 : green || dry ? -0.035 : 0 };
    }
    if (/green|seam/.test(pitch))
        return { control: spinner ? 0.02 : 0.21 * (1 - progress * 0.65), scoring: -0.06 };
    if (/dry|turn|dust|spin/.test(pitch))
        return { control: spinner ? 0.12 + progress * 0.11 : 0.01, scoring: -0.03 };
    if (/flat|hard|bat/.test(pitch))
        return { control: -0.06, scoring: 0.09 };
    return { control: 0, scoring: 0 };
}
function delivery(match, innings, batter, bowler, fieldingTeam) {
    const pitch = pitchEffects(match, innings, bowler);
    const batting = batter.batting + (batter.form - 50) * 0.19 - batter.fatigue * 0.16;
    const bowling = bowler.bowling + (bowler.form - 50) * 0.14 - bowler.fatigue * 0.15;
    const advantage = limit((batting - bowling) / 100 - pitch.control, -0.7, 0.7);
    const ballsRemaining = match.clock ? match.clock.remainingBalls : 6 * match.overs - innings.balls;
    const phase = match.clock ? 0 : innings.balls / (6 * match.overs);
    const requiredRate = innings.target === null
        ? 0
        : (innings.target - innings.runs) / ballsRemaining;
    const chasePressure = match.clock
        ? longChasePressure(requiredRate, innings)
        : !requiredRate ? 0 : limit(requiredRate - (match.format === 'T20' ? 1.3 : 0.9), -0.2, 0.65);
    const attack = limit(FORMATS[match.format].attack + INTENTS[innings.battingIntent]
        + (phase > 0.8 ? 0.32 : 0) + chasePressure
        + (match.superOver ? 0.55 : 0)
        - (innings.wickets > 6 ? 0.15 : 0), -1.15, 1.9);
    const fielding = fieldingTeam.players.reduce((sum, player) => sum + player.fielding, 0) / 11;
    const wide = match.clock
        ? limit(0.008 + (58 - bowling) * 0.00018, 0.002, 0.024)
        : limit(0.023 + (58 - bowling) * 0.00039, 0.007, 0.067);
    const noBall = limit(0.006 + (53 - bowling) * 0.00011, 0.001, 0.018);
    const draw = random(match);
    if (draw < wide)
        return { kind: 'wide', runs: 1, batRuns: 0, legal: false };
    if (draw < wide + noBall)
        return { kind: 'no-ball', runs: 1, batRuns: 0, legal: false };
    const freeHit = innings.freeHit;
    const shortFormat = match.format === 'T20';
    const wicketRate = match.clock ? 0.0125 : shortFormat ? 0.044 : 0.027;
    const attackRisk = match.clock ? 0.0058 : shortFormat ? 0.012 : 0.009;
    const abilityRisk = match.clock ? 0.033 : shortFormat ? 0.058 : 0.048;
    const fieldingRisk = match.clock ? 0.00016 : 0.00029;
    const possibleWicket = limit(wicketRate + attack * attackRisk - advantage * abilityRisk + (fielding - 50) * fieldingRisk, match.clock ? 0.004 : 0.009, 0.115);
    const wicket = freeHit ? possibleWicket * 0.09 : possibleWicket;
    const wicketDraw = random(match);
    if (wicketDraw < wicket) {
        const method = random(match);
        if (freeHit || method < 0.07)
            return { kind: 'wicket', mode: 'run out', runs: 0, batRuns: 0, legal: true };
        if (method < 0.24)
            return { kind: 'wicket', mode: 'bowled', runs: 0, batRuns: 0, legal: true };
        if (method < 0.38)
            return { kind: 'wicket', mode: 'lbw', runs: 0, batRuns: 0, legal: true };
        if (method < 0.43 && /spin|break|slow/.test(String(bowler.style).toLowerCase())) {
            const availableKeepers = fieldingTeam.players.filter((player) => player.id !== bowler.id);
            const keeper = availableKeepers.find((player) => player.id === fieldingTeam.wicketKeeperId)
                ?? availableKeepers.sort((a, b) => b.keeping - a.keeping)[0];
            return { kind: 'wicket', mode: 'stumped', fielder: keeper.name, runs: 0, batRuns: 0, legal: true };
        }
        const fielder = fieldingTeam.players[Math.floor(random(match) * fieldingTeam.players.length)];
        return { kind: 'wicket', mode: 'caught', fielder: fielder.name, runs: 0, batRuns: 0, legal: true };
    }
    const scoring = advantage + pitch.scoring;
    const probabilities = match.clock ? [
        [6, limit(0.012 + attack * 0.015 + scoring * 0.018, 0.002, 0.05)],
        [4, limit(0.060 + attack * 0.029 + scoring * 0.04, 0.016, 0.14)],
        [3, limit(0.006 + scoring * 0.004, 0.002, 0.013)],
        [2, limit(0.047 + attack * 0.014 + scoring * 0.026, 0.014, 0.085)],
        [1, limit(0.233 + attack * 0.021 + scoring * 0.047, 0.12, 0.36)]
    ] : [
        [6, limit(0.034 + attack * 0.048 + scoring * 0.042, 0.005, 0.19)],
        [4, limit(0.095 + attack * 0.044 + scoring * 0.064, 0.035, 0.23)],
        [3, limit(0.007 + scoring * 0.004, 0.003, 0.017)],
        [2, limit(0.072 + attack * 0.007 + scoring * 0.03, 0.035, 0.125)],
        [1, limit(0.35 - attack * 0.043 + scoring * 0.075, 0.22, 0.49)]
    ];
    let runDraw = random(match);
    for (const [possibleRuns, probability] of probabilities) {
        if (runDraw < probability) {
            const needed = innings.target === null ? Infinity : innings.target - innings.runs;
            const runs = possibleRuns < 4 ? Math.min(possibleRuns, needed) : possibleRuns;
            return { kind: runs >= 4 ? 'boundary' : 'runs', runs, batRuns: runs, legal: true };
        }
        runDraw -= probability;
    }
    return { kind: 'dot', runs: 0, batRuns: 0, legal: true };
}
const CONTACT_RUNS = [0, 1, 2, 3, 4, 6];
const CONTACT_BASE = {
    T20: {
        opening: [.39, .27, .075, .005, .16, .045, .055],
        middle: [.30, .35, .08, .01, .13, .06, .07],
        closing: [.245, .31, .10, .005, .15, .09, .10]
    },
    ODI: {
        opening: [.49, .30, .055, .005, .105, .017, .028],
        middle: [.43, .40, .060, .007, .064, .014, .025],
        closing: [.34, .32, .09, .01, .14, .05, .05]
    },
    'red-ball': {
        opening: [.61, .248, .048, .008, .058, .008, .020],
        middle: [.59, .261, .052, .008, .066, .007, .016],
        closing: [.57, .265, .060, .010, .066, .009, .020]
    }
};
const T20_CALIBRATION_CONTACT = {
    opening: [.445, .210, .060, .005, .174, .051, .055],
    middle: [.291, .385, .082, .010, .117, .045, .070],
    closing: [.167, .328, .099, .005, .179, .122, .100],
};
const ODI_CALIBRATION_CONTACT = {
    opening: [.682, .129, .040, .007, .100, .010, .032],
    middle: [.503, .327, .054, .005, .071, .013, .027],
    closing: [.245, .407, .094, .005, .118, .068, .063],
};
function bowlingStyle(style) {
    const label = style ?? '';
    if (/wrist|leg[ -]?(?:spin|break)|unorthodox|chinaman|googly/i.test(label))
        return 'wrist-spin';
    if (/spin|slow|orthodox|break/i.test(label))
        return 'finger-spin';
    return 'pace';
}
function centered(ratingValue) {
    return limit((ratingValue - 50) / 50, -1, 1);
}
function formSkill(player, ratingValue) {
    return centered(ratingValue + (player.matchFormOffset ?? 0));
}
function matchFatigue(player) {
    return player.matchFatigue ?? player.fatigue / 100;
}
function deliveryBallAge(match, innings) {
    if (match.clock)
        return match.clock.ballAge;
    if (match.format !== 'ODI')
        return innings.balls;
    const twoBallPeriod = 34 * 6;
    if (innings.balls >= twoBallPeriod)
        return twoBallPeriod / 2 + innings.balls - twoBallPeriod;
    return Math.floor(innings.balls / 12) * 6 + innings.balls % 6;
}
function phaseFor(match, innings) {
    if (match.superOver)
        return 'closing';
    if (match.clock)
        return match.clock.ballAge < 72 ? 'opening' : match.clock.ballAge >= 360 ? 'closing' : 'middle';
    if (match.format === 'T20')
        return innings.balls < 36 ? 'opening' : innings.balls >= 90 ? 'closing' : 'middle';
    return innings.balls < 60 ? 'opening' : innings.balls >= 240 ? 'closing' : 'middle';
}
function situationBatter(player, ballsFaced, style) {
    const { vsPace, vsFingerSpin, vsWristSpin, ...attributes } = player.attributes.batting;
    const technique = style === 'pace' ? vsPace : style === 'finger-spin' ? vsFingerSpin : vsWristSpin;
    return { ...attributes, ballsFaced, technique };
}
function pitchPar(pitch) {
    return limit(178 + 11 * centered(pitch.outfieldSpeed) + 9 * limit((70 - pitch.boundaryMetres) / 20, -1, 1)
        - 7 * centered(pitch.seam) - 5 * centered(pitch.grip) - 4 * centered(pitch.swingAvailability), 135, 220);
}
function nextBallState(innings) {
    let lastWicket;
    let recentWicketWeight = 0;
    let recentWickets6 = 0;
    let recentWickets12 = 0;
    for (let index = innings.events.length - 1; innings.wickets > 0 && index >= 0; index--) {
        const event = innings.events[index];
        const age = innings.balls - event.balls;
        if (event.kind === 'wicket') {
            lastWicket ??= event;
            recentWicketWeight += Math.max(0, 1 - age / 12);
            if (age < 6)
                recentWickets6++;
            if (age < 12)
                recentWickets12++;
        }
        if (lastWicket && age >= 12)
            break;
    }
    return {
        balls: innings.balls, runs: innings.runs, wickets: innings.wickets, target: innings.target,
        inningsIndex: innings.target === null ? 0 : 1,
        strikerBalls: innings.batting[innings.striker].balls, nonStrikerBalls: innings.batting[innings.nonStriker].balls,
        partnershipBalls: innings.balls - (lastWicket?.balls ?? 0),
        partnershipRuns: innings.runs - (lastWicket?.score ?? 0),
        ballsSinceWicket: lastWicket ? innings.balls - lastWicket.balls : null,
        recentWicketWeight, recentWickets6, recentWickets12,
        lastWicketInPowerplay: lastWicket !== undefined && lastWicket.balls - Number(lastWicket.legal) < 36,
        strikerPosition: innings.striker, nonStrikerPosition: innings.nonStriker,
    };
}
function situationApproach(match, innings, batter, style, edge, revision, state, earlyRecoveryScale) {
    const partner = teamFor(match, innings.teamId).players[innings.nonStriker];
    return (0, t20_batting_approach_js_1.situationalT20Batting)({
        managerIntent: INTENTS[innings.battingIntent],
        ballsRemaining: match.overs * 6 - innings.balls,
        ballsIntoOver: innings.balls % 6,
        runs: innings.runs,
        wickets: innings.wickets,
        target: innings.target,
        par: pitchPar(match.pitchProfile),
        recentWickets: state.recentWicketWeight,
        earlyRecoveryScale,
        partnershipBalls: state.partnershipBalls,
        partnershipRuns: state.partnershipRuns,
        bowlingEdge: edge,
        striker: situationBatter(batter, state.strikerBalls, style),
        partner: situationBatter(partner, state.nonStrikerBalls, style),
    }, revision);
}
function weightedChoice(match, base, shifts) {
    const weights = base.map((weight, index) => weight * Math.exp(shifts[index]));
    let draw = random(match) * weights.reduce((sum, weight) => sum + weight, 0);
    for (const [index, weight] of weights.entries()) {
        draw -= weight;
        if (draw < 0)
            return index;
    }
    return weights.length - 1;
}
function convertChance(match, probability, adjustment) {
    const odds = probability / (1 - probability) * Math.exp(adjustment);
    return random(match) < odds / (1 + odds);
}
function chooseParticipant(match, people) {
    return people[Math.floor(random(match) * people.length)];
}
function availableKeeper(team, bowler, style) {
    const available = team.players.filter((player) => player.id !== bowler.id);
    const skill = style === 'pace' ? 'takesPace' : 'takesSpin';
    return available.find((player) => player.id === team.wicketKeeperId)
        ?? available.sort((a, b) => b.attributes.keeping[skill] - a.attributes.keeping[skill])[0];
}
function weightedResult(legal, batRuns, extras, completedRuns, mode, fielder, fieldingTrace) {
    const runs = batRuns + extras.wides + extras.noBalls + extras.byes + extras.legByes;
    const detail = { extras, completedRuns, ...(fielder ? { fielderId: fielder.id } : {}),
        ...(fieldingTrace ? { fieldingTrace } : {}) };
    if (mode)
        return { kind: 'wicket', mode, legal, runs, batRuns, detail, ...(fielder ? { fielder: fielder.name } : {}) };
    const kind = extras.wides ? 'wide' : extras.noBalls ? 'no-ball' : batRuns >= 4 ? 'boundary' : runs ? 'runs' : 'dot';
    return { kind, legal, runs, batRuns, detail };
}
function fieldingFromOutcome(dismissal, batRuns, completedRuns, fielderKnown) {
    if (dismissal === 'caught')
        return 'catch';
    if (dismissal === 'stumped')
        return 'stumping';
    if (dismissal === 'run out')
        return 'runOut';
    if (!fielderKnown)
        return undefined;
    if (batRuns === 4)
        return 'pastFielder';
    if (completedRuns > 0)
        return 'return';
}
function acceptedFieldingTrace(outcome, detail) {
    if (detail.fieldingTrace)
        return detail.fieldingTrace;
    if (detail.fielderId === undefined)
        return undefined;
    const kind = fieldingFromOutcome(outcome.kind === 'wicket' ? outcome.mode : undefined, outcome.batRuns, detail.completedRuns, true);
    return kind ? { kind, fielderId: detail.fielderId } : undefined;
}
function dismissalDraw(state, salt) {
    let value = (state ^ salt) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
    return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}
function confirmedBowlerWicket(match, extras, original, originalFielder, mix, spin, keeper, outfielders) {
    const alternatives = mix?.[original];
    if (!alternatives)
        return weightedResult(true, 0, extras, 0, original, originalFielder);
    // Choosing the method for a confirmed wicket must not advance the match's delivery RNG.
    let draw = dismissalDraw(match.randomState, 0x4d6a7a45);
    for (const method of exports.BOWLER_DISMISSALS) {
        if (method === original || (method === 'stumped' && !spin))
            continue;
        draw -= alternatives[method] ?? 0;
        if (draw >= 0)
            continue;
        let fielder;
        if (method === 'stumped')
            fielder = keeper;
        if (method === 'caught') {
            const location = dismissalDraw(match.randomState, 0xc204157f);
            fielder = original === 'stumped' || location < .25 ? keeper
                : outfielders[Math.floor((location - .25) / .75 * outfielders.length)] ?? keeper;
        }
        return weightedResult(true, 0, extras, 0, method, fielder);
    }
    return weightedResult(true, 0, extras, 0, original, originalFielder);
}
function extraRunAmount(match, weights) {
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let draw = random(match) * total;
    for (let index = 0; index < weights.length; index++) {
        draw -= weights[index];
        if (draw < 0)
            return index + 1;
    }
    return 1;
}
function cleanT20Outcome(delivery) {
    if (!delivery.legal || delivery.runs !== delivery.batRuns)
        return -1;
    if (delivery.kind === 'wicket')
        return delivery.mode === 'run out' || delivery.runs !== 0 ? -1 : 6;
    return CONTACT_RUNS.indexOf(delivery.batRuns);
}
function weightedDelivery(match, innings, batter, bowler, fieldingTeam, probe) {
    const pitch = match.pitchProfile;
    const style = bowlingStyle(bowler.style);
    const phase = phaseFor(match, innings);
    const t20Rules = match.t20Calibration?.version;
    const tempo = t20Rules === exports.T20_LEARNED_RULES_V2_TEMPO.version && !match.superOver;
    const { deathTransitionStart, deathTransitionEnd } = t20_learned_v2_calibration_js_1.t20LearnedV2Tempo;
    const transition = limit((innings.balls - deathTransitionStart) / (deathTransitionEnd - deathTransitionStart), 0, 1);
    const death = tempo ? transition * transition * (3 - 2 * transition) : Number(phase === 'closing');
    const blend = (middle, closing) => middle + death * (closing - middle);
    const calibration = !match.clock && !match.superOver
        ? match.t20Calibration?.settings ?? match.practiceCalibration : undefined;
    const redBall = match.clock ? match.practiceRedBallCalibration : undefined;
    const ratings = calibration ?? redBall;
    const base = tempo && phase !== 'opening'
        ? T20_CALIBRATION_CONTACT.middle.map((middle, index) => blend(middle, T20_CALIBRATION_CONTACT.closing[index]))
        : calibration ? (match.format === 'ODI' ? ODI_CALIBRATION_CONTACT : T20_CALIBRATION_CONTACT)[phase]
            : CONTACT_BASE[match.clock ? 'red-ball' : match.format === 'T20' ? 'T20' : 'ODI'][phase];
    const bats = batter.attributes.batting;
    const bowls = bowler.attributes.bowling;
    const batSkill = (value) => formSkill(batter, value) * (ratings?.batting ?? 1);
    const bowlSkill = (value) => formSkill(bowler, value) * (ratings?.bowling ?? 1);
    const fieldSkill = (player, value) => formSkill(player, value) * (ratings?.fielding ?? 1);
    const technique = style === 'pace' ? bats.vsPace : style === 'finger-spin' ? bats.vsFingerSpin : bats.vsWristSpin;
    const spin = style !== 'pace';
    const weapon = spin
        ? .40 * bowlSkill(bowls.turn) + .25 * bowlSkill(bowls.drift) + .20 * bowlSkill(bowls.dip) + .15 * bowlSkill(bowls.flight)
        : .35 * bowlSkill(bowls.speed) + .30 * bowlSkill(bowls.seam) + .20 * bowlSkill(bowls.swing) + .15 * bowlSkill(bowls.bounce);
    const accuracy = bowlSkill(bowls.accuracy);
    const fatigue = matchFatigue(bowler);
    const delivered = probe ? innings.balls + probe.state.inningsIndex * 120
        : match.clock?.balls ?? match.innings.reduce((total, frame) => total + frame.balls, 0);
    const wear = limit(delivered / 2160 * pitch.wearRate, 0, 1);
    const newness = limit(1 - deliveryBallAge(match, innings) / 150, 0, 1);
    const pitchWeight = ratings?.pitch ?? 1;
    const dew = limit(pitch.dew / 100 * pitchWeight, 0, 1);
    const rough = limit(pitch.rough / 100 + .45 * wear, 0, 1);
    const seam = limit(.70 * centered(pitch.seam) + .25 * newness - .30 * wear, -1, 1);
    const turn = limit(.75 * centered(pitch.grip) + .40 * wear, -1, 1);
    const bounce = centered(pitch.irregularBounce);
    const movement = limit(spin
        ? .55 * turn + .25 * rough + .20 * bounce - .35 * dew
        : .50 * seam + .20 * bounce + .30 * centered(pitch.swingAvailability) + .12 * centered(pitch.carry) * bowlSkill(bowls.bounce), -1, 1) * pitchWeight;
    const protection = .45 * batSkill(technique) + .35 * batSkill(bats.defence) + .20 * batSkill(bats.judgement);
    const execution = .45 * accuracy + .35 * weapon + .20 * bowlSkill(bowls.deception);
    const edge = limit(execution - protection + .30 * movement * (.65 + .35 * weapon) + .15 * matchFatigue(batter) - .20 * fatigue, -1.25, 1.25);
    const shot = .45 * batSkill(bats.placement) + .35 * batSkill(bats.power) + .20 * batSkill(bats.timing);
    const running = .55 * batSkill(bats.runningSpeed) + .45 * batSkill(bats.runningJudgement);
    const coverage = fieldingTeam.fieldPreset === 'attacking' ? -.6 : fieldingTeam.fieldPreset === 'boundary' ? .65 : 0;
    const outfield = centered(pitch.outfieldSpeed) * pitchWeight;
    const ground = .35 * outfield + .35 * limit((70 - pitch.boundaryMetres) / 20, -1, 1) * pitchWeight - .30 * coverage;
    const targetLeft = innings.target === null ? Infinity : innings.target - innings.runs;
    const phaseRate = base.slice(0, 6).reduce((sum, weight, index) => sum + weight * CONTACT_RUNS[index], 0);
    const urgency = !match.clock && innings.battingIntent === 'balanced' && Number.isFinite(targetLeft)
        ? limit((targetLeft / Math.max(1, match.overs * 6 - innings.balls) - phaseRate) / Math.max(1, phaseRate), -1, 1)
        : 0;
    const ballsFaced = innings.batting[innings.striker].balls;
    const odi = match.format === 'ODI';
    const progress = innings.balls / (odi ? 300 : 120);
    const expectedProgressWickets = (odi ? 6.6 : 6) * progress ** (odi ? 1.1 : 1.18);
    const recovery = calibration ? calibration.recovery * limit((innings.wickets - .5 - expectedProgressWickets) / 3, -1, 1) : 0;
    const rebuild = innings.battingIntent === 'balanced' ? Math.max(0, recovery) * .24 * (1 - Math.max(0, urgency)) : 0;
    const composure = limit(1 - .45 * batSkill(bats.judgement), .5, 1.5);
    const chaseRisk = calibration ? .22 * Math.max(0, urgency) * calibration.pressure * composure : 0;
    const settled = calibration ? .16 * limit((ballsFaced - (odi ? 5 : 3)) / (odi ? 30 : 18), 0, 1) : 0;
    let redBallApproach = 0;
    if (redBall && match.clock && innings.target !== null) {
        const required = targetLeft / Math.max(1, match.clock.remainingBalls);
        const defend = required > .72 || (innings.wickets >= 7 && required > .48);
        redBallApproach = (defend ? -.38 : limit(required - .34, 0, .28)) * redBall.chasePressure;
    }
    const standardAttack = limit(INTENTS[innings.battingIntent] + .35 * urgency * (calibration?.pressure ?? 1)
        - rebuild + redBallApproach + (match.superOver ? .3 : 0), -1, 1);
    const learnedCalibration = tempo ? t20_learned_v2_calibration_js_1.t20LearnedV2Tempo
        : t20Rules === exports.T20_LEARNED_RULES_V2_CHASE.version ? t20_learned_v2_calibration_js_1.t20LearnedV2Chase
            : t20Rules === exports.T20_LEARNED_RULES_V2.version ? t20_learned_v2_calibration_js_1.t20LearnedV2 : null;
    const eraAware = t20Rules === exports.T20_ERA_AWARE_RULES.version;
    const catBoostTrial = !match.superOver && t20Rules === exports.T20_CATBOOST_TRIAL_RULES.version;
    const learned = !match.superOver && (eraAware || learnedCalibration !== null || t20Rules === exports.T20_LEARNED_RULES.version);
    const situational = learned || catBoostTrial || t20Rules === exports.T20_SITUATIONAL_RULES.version || t20Rules === exports.T20_SITUATIONAL_RULES_V2.version;
    const situation = situational && !match.superOver ? probe?.state ?? nextBallState(innings) : null;
    const singlePowerplayLoss = tempo && situation && situation.wickets === 1 && situation.ballsSinceWicket !== null &&
        (situation.lastWicketInPowerplay ?? situation.balls - situation.ballsSinceWicket <= 36);
    const approach = situation
        ? situationApproach(match, innings, batter, style, edge, t20Rules === exports.T20_SITUATIONAL_RULES.version ? 1 : 2, situation, singlePowerplayLoss ? t20_learned_v2_calibration_js_1.t20LearnedV2Tempo.singlePowerplayRecoveryScale : undefined)
        : null;
    const attack = approach ? limit(approach.attack + (innings.freeHit ? .18 : 0), -1, 1) : standardAttack;
    const keeper = availableKeeper(fieldingTeam, bowler, style);
    const keeperSkill = (value) => fieldSkill(keeper, value);
    const takes = keeperSkill(spin ? keeper.attributes.keeping.takesSpin : keeper.attributes.keeping.takesPace);
    const reactions = keeperSkill(keeper.attributes.keeping.reactions);
    const extra = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };
    const chasing = innings.target !== null;
    const practice = match.superOver ? undefined : match.practiceCalibration;
    const extrasProfile = redBall?.extras ?? (chasing ? practice?.chaseExtras ?? practice?.extras : practice?.extras);
    const extraOdds = extrasProfile?.odds;
    const legalityBase = match.clock ? [.990, .006, .004] : match.format === 'T20'
        ? tempo ? [blend(.976, .969), blend(.020, .026), blend(.004, .005)]
            : phase === 'closing' ? [.969, .026, .005] : [.976, .020, .004]
        : [.979, .017, .004];
    const legality = probe ? 0 : weightedChoice(match, legalityBase, [
        0,
        -.80 * accuracy + .40 * fatigue + .35 * (tempo ? blend(.25, .7) : phase === 'closing' ? .7 : .25) + .25 * dew + Math.log(extraOdds?.wides ?? 1),
        -.35 * bowlSkill(bowls.frontFootDiscipline) + .45 * fatigue + .25 * (tempo ? blend(.2, .6) : phase === 'closing' ? .6 : .2) + Math.log(extraOdds?.noBalls ?? 1)
    ]);
    const legal = legality === 0;
    if (legality === 1) {
        extra.wides = 1;
        if (targetLeft === 1)
            return weightedResult(false, 0, extra, 0);
        if (spin && !innings.freeHit && attack > .15 && convertChance(match, .018, .85 * keeperSkill(keeper.attributes.keeping.stumping) + .45 * keeperSkill(keeper.attributes.keeping.standingUp))) {
            return weightedResult(false, 0, extra, 0, 'stumped', keeper);
        }
        if (extrasProfile) {
            const amount = extraRunAmount(match, extrasProfile.wideRuns);
            const completed = amount >= 5 ? 0 : Math.min(amount - 1, targetLeft - 1);
            extra.wides = amount >= 5 ? amount : 1 + completed;
            return weightedResult(false, 0, extra, completed);
        }
        const run = convertChance(match, .12, -.85 * takes - .35 * reactions + .65 * dew) ? 1 : 0;
        extra.wides += run;
        return weightedResult(false, 0, extra, run);
    }
    if (legality === 2) {
        extra.noBalls = extrasProfile?.noBallPenalty ?? 1;
        if (targetLeft <= extra.noBalls)
            return weightedResult(false, 0, extra, 0);
    }
    const phaseScoring = phase === 'opening' ? calibration?.powerplayScoring
        : tempo && calibration ? blend(calibration.middleScoring, calibration.deathScoring)
            : phase === 'middle' ? calibration?.middleScoring : calibration?.deathScoring;
    const closingChase = chasing && phase === 'closing';
    const lateRedBall = redBall && match.inningsIndex >= 2;
    const scoringBias = Math.log(limit(match.practiceScoringOdds ?? 1, .2, 3))
        + Math.log((ratings?.scoring ?? 1) * (phaseScoring ?? 1) * (chasing ? calibration?.chaseScoring ?? 1 : 1)
            * (closingChase ? calibration?.chaseDeathScoring ?? 1 : 1) * (lateRedBall ? redBall.lateScoring : 1));
    const boundaryBias = Math.log(ratings?.boundaries ?? 1);
    const singlesBias = phase === 'opening' ? 0 : Math.log(practice?.singles ?? 1);
    const phaseWickets = phase === 'opening' ? calibration?.powerplayWickets
        : tempo && calibration ? blend(calibration.middleWickets, calibration.deathWickets)
            : phase === 'middle' ? calibration?.middleWickets : calibration?.deathWickets;
    let lowerOrderWicketBias = 0;
    if (match.format === 'T20' && calibration?.lowerOrderWickets !== undefined) {
        // The effect builds as partners are lost. A capable set batter still protects the tail.
        const exposure = limit((innings.wickets - 4) / 3, 0, 1);
        const lowerOrderOdds = calibration.lowerOrderWickets * (chasing ? calibration.chaseLowerOrderWickets ?? 1 : 1);
        lowerOrderWicketBias = Math.log(lowerOrderOdds) * exposure * limit(1 - .5 * protection, .75, 1.25);
    }
    const wicketBias = Math.log((phaseWickets ?? 1) * (chasing ? calibration?.chaseWickets ?? 1 : 1)
        * (closingChase ? calibration?.chaseDeathWickets ?? 1 : 1) * (redBall?.wickets ?? 1) * (lateRedBall ? redBall.lateWickets : 1));
    const contactShifts = [
        .55 * edge - .35 * attack - .25 * shot,
        -.05 * edge - .15 * attack + .25 * running + .15 * coverage + scoringBias + singlesBias,
        -.10 * edge + .15 * attack + .30 * running - .10 * coverage + scoringBias,
        -.10 * edge + .10 * attack + .50 * running - .10 * coverage + scoringBias,
        -.55 * edge + .55 * attack + .45 * shot + .55 * ground + scoringBias + boundaryBias,
        -.75 * edge + .85 * attack + .65 * shot + .40 * ground + scoringBias + boundaryBias,
        1.15 * edge + .60 * attack + wicketBias + chaseRisk - settled - recovery * .85 + lowerOrderWicketBias
    ];
    if (approach) {
        const { rotation, boundary, aerial, wicketRisk } = approach;
        const oddRuns = legal ? approach.strikeShift : 0;
        const shifts = [
            -.25 * rotation + (approach.dot ?? 0), rotation + oddRuns + (approach.single ?? 0),
            .65 * rotation, .5 * oddRuns, boundary, boundary + aerial, wicketRisk,
        ];
        for (const [index, shift] of shifts.entries())
            contactShifts[index] += shift;
    }
    const noDismissal = !legal || innings.freeHit;
    const recordFielding = match.fieldingTraceVersion === 1 && !probe;
    const outfielders = fieldingTeam.players.filter((player) => player.id !== keeper.id && player.id !== bowler.id);
    const resolveContact = (contact, extra) => {
        let runs = contact < CONTACT_RUNS.length ? CONTACT_RUNS[contact] : 0;
        let batRuns = runs;
        let fieldingTrace;
        if (contact === CONTACT_RUNS.length) {
            const chance = weightedChoice(match, spin ? [.30, .46, .18, .06] : [.36, .48, .16, 0], [0, 0, 0, 0]);
            if (!noDismissal) {
                const practice = match.practiceCalibration;
                const dismissalMix = redBall?.dismissalMix ??
                    (chasing ? practice?.chaseDismissalMix ?? practice?.dismissalMix : practice?.dismissalMix);
                const confirm = (method, fielder) => confirmedBowlerWicket(match, extra, method, fielder, dismissalMix, spin, keeper, outfielders);
                if (chance === 0)
                    return confirm(random(match) < .56 ? 'bowled' : 'lbw');
                const difficulty = .25 + .4 * random(match) + .25 * dew;
                if (chance === 1) {
                    const fielder = chooseParticipant(match, outfielders);
                    if (convertChance(match, .62, fieldSkill(fielder, fielder.attributes.fielding.catching) - .45 * coverage - .85 * difficulty)) {
                        return confirm('caught', fielder);
                    }
                    if (recordFielding)
                        fieldingTrace = { kind: 'drop', fielderId: fielder.id };
                }
                else if (chance === 2) {
                    if (convertChance(match, .72, .85 * takes + .35 * reactions - .90 * difficulty)) {
                        return confirm('caught', keeper);
                    }
                    if (recordFielding)
                        fieldingTrace = { kind: 'drop', fielderId: keeper.id };
                }
                else if (attack > -.4 && convertChance(match, .68, .85 * keeperSkill(keeper.attributes.keeping.stumping) + .45 * keeperSkill(keeper.attributes.keeping.standingUp)
                    + .25 * reactions - .70 * difficulty)) {
                    return confirm('stumped', keeper);
                }
            }
            runs = weightedChoice(match, [.60, .30, .10], [0, 0, 0]);
            batRuns = runs;
        }
        let groundFielder;
        if (runs === 4) {
            groundFielder = chooseParticipant(match, outfielders);
            const skill = groundFielder.attributes.fielding;
            if (convertChance(match, .20, .65 * fieldSkill(groundFielder, skill.range) + .40 * fieldSkill(groundFielder, skill.groundFielding)
                + .40 * fieldSkill(groundFielder, skill.anticipation) + .45 * coverage - .55 * outfield)) {
                runs = random(match) < .80 ? 2 : 3;
                batRuns = runs;
                if (recordFielding)
                    fieldingTrace = { kind: 'boundaryStop', fielderId: groundFielder.id };
            }
        }
        if (runs < 4) {
            runs = Math.min(runs, targetLeft - extra.noBalls);
            batRuns = runs;
        }
        if (runs > 0 && runs < 4) {
            groundFielder ??= chooseParticipant(match, outfielders);
            const skill = groundFielder.attributes.fielding;
            const practice = match.practiceCalibration;
            const runOutOdds = redBall?.runOuts ?? (practice?.runOuts ?? 1) * (chasing ? practice?.chaseRunOuts ?? 1 : 1);
            if (convertChance(match, .005, .65 * fieldSkill(groundFielder, skill.throwing) + .35 * fieldSkill(groundFielder, skill.groundFielding)
                - .55 * batSkill(bats.runningJudgement) - .35 * batSkill(bats.runningSpeed) + .30 * (runs - 1) / 2
                + Math.log(runOutOdds))) {
                return weightedResult(legal, 0, extra, 0, 'run out', groundFielder);
            }
        }
        if (runs === 0 && contact === 0) {
            if (convertChance(match, .004, -.85 * takes - .35 * reactions + .65 * Math.abs(movement) + Math.log(extraOdds?.byes ?? 1))) {
                const amount = extrasProfile ? extraRunAmount(match, extrasProfile.byeRuns) : 1;
                extra.byes = amount >= 4 ? amount : Math.min(amount, targetLeft - extra.noBalls);
                runs = extra.byes;
            }
            else if (attack > -.65 && convertChance(match, .005, .35 * Math.abs(movement) + Math.log(extraOdds?.legByes ?? 1))) {
                const amount = extrasProfile ? extraRunAmount(match, extrasProfile.legByeRuns) : 1;
                extra.legByes = amount >= 4 ? amount : Math.min(amount, targetLeft - extra.noBalls);
                runs = extra.legByes;
            }
        }
        return weightedResult(legal, batRuns, extra, runs < 4 ? runs : 0, undefined, groundFielder, fieldingTrace);
    };
    const learnedSituation = singlePowerplayLoss && situation ? {
        ...situation, recentWickets6: 1 - limit(((situation.ballsSinceWicket ?? 0) - 4) / 4, 0, 1),
    } : situation;
    const logAdjustments = learned && learnedSituation ? (learnedCalibration
        ? (0, t20_next_ball_model_js_1.calibratedNextBallLogAdjustments)(t20_learned_v1_model_js_1.t20LearnedV1, learnedCalibration, learnedSituation)
        : (0, t20_next_ball_model_js_1.nextBallLogAdjustments)(eraAware ? t20_era_aware_v1_model_js_1.t20EraAwareV1 : t20_learned_v1_model_js_1.t20LearnedV1, learnedSituation, match.t20Calibration?.eraWeight)) : null;
    if (tempo && logAdjustments) {
        const setAtDeath = death * limit((ballsFaced - 8) / 12, 0, 1);
        logAdjustments[4] -= setAtDeath * t20_learned_v2_calibration_js_1.t20LearnedV2Tempo.setFourDiscount;
        logAdjustments[5] -= setAtDeath * t20_learned_v2_calibration_js_1.t20LearnedV2Tempo.setSixDiscount;
    }
    if (probe) {
        const probabilityMass = probe.probabilities;
        const weights = logAdjustments?.map(value => Math.exp(value));
        for (const [contact, weight] of base.entries()) {
            const mass = weight * Math.exp(contactShifts[contact]) / probe.samplesPerContact;
            for (let attempt = 0; attempt < probe.samplesPerContact; attempt++) {
                const outcome = cleanT20Outcome(resolveContact(contact, { ...extra }));
                if (outcome >= 0)
                    probabilityMass[outcome] += mass * (weights?.[outcome] ?? 1);
            }
        }
        return weightedResult(true, 0, extra, 0);
    }
    const first = resolveContact(weightedChoice(match, base, contactShifts), extra);
    if (catBoostTrial && situation && legal && !innings.freeHit) {
        const firstClass = cleanT20Outcome(first);
        if (firstClass < 0)
            return first;
        const selected = (0, t20_catboost_trial_js_1.catBoostTrialOutcome)(situation, () => random(match));
        if (selected < 0 || selected === firstClass)
            return first;
        for (let attempt = 0; attempt < t20_catboost_trial_js_1.t20CatBoostTrial.maxResolverDraws; attempt++) {
            const candidate = resolveContact(weightedChoice(match, base, contactShifts), { wides: 0, noBalls: 0, byes: 0, legByes: 0 });
            if (cleanT20Outcome(candidate) === selected)
                return candidate;
        }
        return first;
    }
    if (!logAdjustments || !legal || innings.freeHit || cleanT20Outcome(first) < 0)
        return first;
    const highestAdjustment = Math.max(...logAdjustments);
    let candidate = first;
    // Keep exceptional deliveries at their original rate. Reweight only ordinary legal outcomes.
    for (let attempt = 0; attempt < 64; attempt++) {
        const index = cleanT20Outcome(candidate);
        if (index >= 0 && random(match) < Math.exp(logAdjustments[index] - highestAdjustment))
            return candidate;
        if (attempt < 63)
            candidate = resolveContact(weightedChoice(match, base, contactShifts), { wides: 0, noBalls: 0, byes: 0, legByes: 0 });
    }
    return first;
}
/** A repeatable forecast for ordinary legal outcomes, with the selected profile's weights. */
function previewT20CleanOdds(match, state, bowlerId, samplesPerContact = 32) {
    const rules = match.t20Calibration?.version;
    if (match.format !== 'T20' || (rules !== exports.T20_SITUATIONAL_RULES_V2.version &&
        rules !== exports.T20_LEARNED_RULES_V2_CHASE.version && rules !== exports.T20_LEARNED_RULES_V2_TEMPO.version &&
        rules !== exports.T20_CATBOOST_TRIAL_RULES.version) ||
        !Number.isInteger(samplesPerContact) || samplesPerContact < 1 || samplesPerContact > 256) {
        throw new Error('Choose a supported T20 forecast profile and sample count.');
    }
    const template = currentInnings(match);
    const battingTeam = teamFor(match, template.teamId);
    const fielding = teamFor(match, template.bowlingTeamId);
    const batter = battingTeam.players[state.strikerPosition];
    const partner = battingTeam.players[state.nonStrikerPosition];
    const bowler = fielding.players.find(player => player.id === bowlerId);
    if (!batter || !partner || batter === partner || !bowler)
        throw new Error('Invalid reference batting pair or bowler.');
    const batting = template.batting.slice();
    batting[state.strikerPosition] = { ...batting[state.strikerPosition], balls: state.strikerBalls };
    batting[state.nonStrikerPosition] = { ...batting[state.nonStrikerPosition], balls: state.nonStrikerBalls };
    const innings = { ...template, balls: state.balls, runs: state.runs, wickets: state.wickets, target: state.target,
        striker: state.strikerPosition, nonStriker: state.nonStrikerPosition, batting, freeHit: false };
    const probabilities = Array(7).fill(0);
    const savedRandomState = match.randomState;
    try {
        weightedDelivery(match, innings, batter, bowler, fielding, { state, samplesPerContact, probabilities });
    }
    finally {
        match.randomState = savedRandomState;
    }
    const mass = probabilities.reduce((sum, value) => sum + value, 0);
    if (mass <= 0)
        throw new Error('No ordinary T20 outcome found in the reference state.');
    const prior = [.30, .29, .10, .008, .183, .064, .055];
    const smoothing = 1 / (7 * samplesPerContact);
    const weightedOdds = probabilities.map((value, index) => (value / mass + smoothing * prior[index]) / (1 + smoothing));
    if (rules !== exports.T20_CATBOOST_TRIAL_RULES.version)
        return weightedOdds;
    const learnedOdds = (0, t20_catboost_trial_js_1.catBoostTrialProbabilities)(state);
    return weightedOdds.map((value, index) => value * (1 - t20_catboost_trial_js_1.t20CatBoostTrial.learnedShare) + learnedOdds[index] * t20_catboost_trial_js_1.t20CatBoostTrial.learnedShare);
}
function longChasePressure(requiredRate, innings) {
    if (!requiredRate || innings.battingIntent !== 'balanced')
        return 0;
    if (requiredRate > 0.83 || (innings.wickets >= 7 && requiredRate > 0.5))
        return -0.5;
    return limit(requiredRate - 0.4, 0, 0.3);
}
function wicketText(outcome, bowler) {
    switch (outcome.mode) {
        case 'run out': return 'run out';
        case 'bowled': return 'b ' + bowler.name;
        case 'lbw': return 'lbw b ' + bowler.name;
        case 'stumped': return 'st ' + outcome.fielder + ' b ' + bowler.name;
        default: return 'c ' + outcome.fielder + ' b ' + bowler.name;
    }
}
function commentary(outcome, batter, bowler, multiDay) {
    const start = bowler.name + ' to ' + batter.name + '. ';
    if (outcome.detail) {
        const { wides, noBalls, byes, legByes } = outcome.detail.extras;
        if (outcome.kind === 'wicket' && (wides || noBalls)) {
            return start + (wides ? 'Wide.' : 'No-ball.') + ' Wicket! ' + wicketText(outcome, bowler) + '.';
        }
        if (wides)
            return start + (wides === 1 ? 'Wide ball.' : `${wides} wides.`);
        if (noBalls || byes || legByes) {
            const parts = [];
            if (noBalls)
                parts.push(noBalls === 1 ? 'No-ball.' : 'No-ball. ' + noBalls + ' penalty runs.');
            if (outcome.batRuns)
                parts.push(`${outcome.batRuns} off the bat.`);
            if (byes)
                parts.push(byes === 1 ? 'A bye.' : `${byes} byes.`);
            if (legByes)
                parts.push(legByes === 1 ? 'A leg bye.' : `${legByes} leg byes.`);
            if (noBalls && !multiDay)
                parts.push('Free hit to follow.');
            return start + parts.join(' ');
        }
    }
    switch (outcome.kind) {
        case 'wide': return start + 'Wide ball.';
        case 'no-ball': return start + (multiDay ? 'No-ball.' : 'No-ball. Free hit to follow.');
        case 'wicket': return start + 'Wicket! ' + wicketText(outcome, bowler) + '.';
        case 'boundary': return start + (outcome.runs === 6 ? 'Six over the rope!' : 'Four to the boundary.');
        case 'runs': return start + (outcome.runs === 1 ? 'They take a single.' : 'They run ' + outcome.runs + '.');
        default: return start + 'No run.';
    }
}
const narrativeZones = {
    defence: ['straight', 'cover', 'midOff', 'midOn'],
    push: ['midOn', 'midwicket', 'cover', 'point'],
    drive: ['cover', 'cover', 'midOff', 'straight', 'midOn'],
    cut: ['point', 'third', 'point'],
    pull: ['midwicket', 'squareLeg', 'midwicket'],
    glance: ['fineLeg', 'squareLeg'],
    sweep: ['squareLeg', 'fineLeg', 'midwicket'],
    loft: ['midOn', 'midOff', 'straight', 'midwicket', 'cover'],
};
const narrativeLocations = {
    third: 'third', point: 'point', cover: 'cover', midOff: 'mid-off', straight: 'straight',
    midOn: 'mid-on', midwicket: 'midwicket', squareLeg: 'square leg', fineLeg: 'fine leg', behind: 'the keeper',
};
const airLocations = { midOn: 'long-on', midOff: 'long-off', cover: 'deep cover' };
const strokeCalls = {
    defence: ['Defends with soft hands', 'Gets forward and blocks', 'Stays back and drops it'],
    push: ['Works a push', 'Guides it', 'Punches it off the bat'],
    drive: ['Leans into a drive', 'Drives with a full face', 'Steps into the drive'],
    cut: ['Cuts it away', 'Rocks back and cuts', 'Gets room for the cut'],
    pull: ['Swivels into the pull', 'Pulls it away', 'Gets across and pulls'],
    glance: ['Glances it', 'Flicks it off the pads', 'Turns it neatly'],
    sweep: ['Gets down to sweep', 'Sweeps it around the corner', 'Rolls the wrists on the sweep'],
    loft: ['Gets underneath it', 'Swings through the line', 'Picks it up in the air'],
};
function deliveryChoices(event, seed) {
    const key = [seed ?? 0, event.inningsIndex, event.number, event.batterId, event.bowlerId, event.score].join('|');
    let hash = 2166136261;
    for (let i = 0; i < key.length; i++)
        hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
    return (length, salt) => {
        let value = Math.imul(hash ^ salt, 0x7feb352d);
        value = Math.imul(value ^ (value >>> 16), 0x846ca68b);
        return Math.floor(((value ^ (value >>> 15)) >>> 0) / 0x100000000 * length);
    };
}
function inferCommentaryShot(event, context, pick) {
    const { batRuns, dismissal, extras } = event;
    if (batRuns === undefined || dismissal === 'lbw' || extras?.wides ||
        (!batRuns && (extras?.byes || extras?.legByes || extras?.noBalls)))
        return {};
    if (dismissal === 'bowled' || dismissal === 'stumped')
        return { shot: 'miss', controlled: false };
    const spin = /spin|orthodox|break|chinaman|googly/i.test(context.bowlerStyle ?? '');
    const dot = event.kind === 'dot';
    const dropped = event.fieldingTrace?.kind === 'drop';
    const probe = pick(100, 11);
    if (dot && !dropped && probe < (spin ? 15 : 27))
        return { shot: 'leave' };
    if (dot && !dropped && probe < (spin ? 24 : 39))
        return { shot: 'miss', controlled: false };
    const caughtBehind = (dismissal === 'caught' || dropped) && context.keeperCatch;
    let choices;
    if (caughtBehind)
        choices = ['defence', 'drive', 'cut', 'glance'];
    else if (batRuns === 6)
        choices = ['loft', 'loft', 'pull', 'loft'];
    else if (batRuns === 4)
        choices = spin ? ['drive', 'sweep', 'drive', 'cut'] : ['drive', 'drive', 'cut', 'pull', 'glance'];
    else if (dot)
        choices = ['defence', 'defence', 'defence', 'push', 'drive'];
    else
        choices = spin ? ['push', 'push', 'drive', 'cut', 'sweep'] : ['push', 'push', 'drive', 'cut', 'glance', 'pull'];
    const shot = choices[pick(choices.length, 23)];
    const skill = context.batter?.attributes?.batting.timing ?? context.batter?.batting ?? 50;
    const quality = pick(100, 37) + (skill - 50) / 5;
    const timing = caughtBehind || (batRuns !== 6 && quality < (dismissal === 'caught' ? 22 : 5)) ? 'edged'
        : quality < (batRuns === 6 ? -4 : 13) ? 'mistimed'
            : quality > (batRuns >= 4 ? 53 : 83) ? 'middled' : 'wellTimed';
    const zones = timing === 'edged'
        ? batRuns ? ['third', 'fineLeg', 'point'] : ['behind', 'third', 'fineLeg']
        : narrativeZones[shot];
    const direction = caughtBehind ? 'behind' : zones[pick(zones.length, 41)];
    return { shot, direction, timing, controlled: timing !== 'edged' && timing !== 'mistimed' && dismissal !== 'caught' && !dropped };
}
function commentaryStroke(detail, aerial, pick) {
    if (!detail.shot)
        return '';
    if (detail.shot === 'leave')
        return ['Shoulders arms.', 'Leaves it alone.', 'Lets it pass.'][pick(3, 43)];
    if (detail.shot === 'miss')
        return ['Plays and misses.', 'Beaten by the delivery.', 'Swings without contact.'][pick(3, 43)];
    const zone = detail.direction ?? 'straight';
    const location = aerial ? airLocations[zone] ?? narrativeLocations[zone] : narrativeLocations[zone];
    if (detail.timing === 'edged') {
        if (zone === 'behind')
            return 'Takes the edge and carries behind.';
        return 'Takes the edge and goes towards ' + location + '.';
    }
    const call = strokeCalls[detail.shot][pick(strokeCalls[detail.shot].length, 43)];
    if (zone === 'behind')
        return call + ' towards the keeper.';
    if (detail.shot === 'loft')
        return call + (zone === 'straight' ? ' and sends it straight back over the bowler.' : ' and sends it over ' + location + '.');
    if (aerial)
        return call + (zone === 'straight' ? ' high down the ground.' : ' high over ' + location + '.');
    return call + (zone === 'straight' ? ' down the ground.' : ' towards ' + location + '.');
}
function commentaryWicket(event, fielder) {
    switch (event.dismissal) {
        case 'caught': return fielder ? 'Taken by ' + fielder + '.' : 'The catch is held.';
        case 'bowled': return 'The ball hits the stumps. Bowled.';
        case 'lbw': return 'Struck on the pad and given lbw.';
        case 'stumped': return (fielder ?? 'The keeper') + ' takes off the bails with the batter out of the crease.';
        case 'run out': return (fielder ? fielder + ' makes the return. ' : '') + 'The batter is short of the crease. Run out.';
        default: return undefined;
    }
}
function commentaryExtras(extras) {
    if (!extras)
        return [];
    return [
        extras.wides > 0 ? (extras.wides === 1 ? 'Called wide.' : extras.wides + ' wides added.') : '',
        extras.noBalls > 0 ? (extras.noBalls === 1 ? 'Called a no-ball.' : 'No-ball, with ' + extras.noBalls + ' penalty runs.') : '',
        extras.byes > 0 ? (extras.byes === 1 ? 'One bye.' : extras.byes + ' byes.') : '',
        extras.legByes > 0 ? (extras.legByes === 1 ? 'One leg bye.' : extras.legByes + ' leg byes.') : '',
    ].filter(Boolean);
}
function commentaryNote(event, context) {
    if (typeof context.target === 'number' && event.score >= context.target)
        return 'Target reached.';
    const milestone = Math.floor((context.batterRuns ?? 0) / 50) * 50;
    if (milestone && event.batRuns && context.batterRuns - event.batRuns < milestone) {
        return event.batter + ' reaches ' + milestone + '.';
    }
    if (event.kind === 'wicket' && event.dismissal && event.dismissal !== 'run out' && context.bowlerWickets === 5) {
        return 'Five wickets for ' + event.bowler + '.';
    }
    if (event.extras?.noBalls && (context.format === 'T20' || context.format === 'ODI'))
        return 'Free hit to follow.';
    if (event.freeHit)
        return 'Free-hit delivery.';
    if (typeof context.target === 'number' && typeof context.ballsRemaining === 'number' && context.ballsRemaining > 0 && context.ballsRemaining <= 12
        && (event.kind === 'wicket' || event.batRuns === 4 || event.batRuns === 6 || event.balls % 6 === 0)) {
        return (context.target - event.score) + ' needed from ' + context.ballsRemaining +
            (context.ballsRemaining === 1 ? ' ball.' : ' balls.');
    }
}
function describeDelivery(event, context = {}, shot) {
    const note = commentaryNote(event, context);
    if (event.batRuns === undefined)
        return { text: event.text, ...(note ? { note } : {}) };
    const pick = deliveryChoices(event, context.seed);
    const detail = shot ?? inferCommentaryShot(event, context, pick);
    const { batRuns, extras, dismissal } = event;
    const fielder = context.fielder;
    const fielding = event.fieldingTrace?.kind ?? fieldingFromOutcome(dismissal, batRuns, event.completedRuns ?? 0, Boolean(fielder));
    const boundary = context.boundaryMetres;
    const power = context.batter?.attributes?.batting.power ?? context.batter?.batting ?? 50;
    const carryMetres = batRuns === 6 && typeof boundary === 'number' && boundary >= 45 && boundary <= 100
        ? Math.min(124, Math.round(boundary + 4 + pick(14, 53) + power / 18 + (detail.timing === 'middled' ? 5 : 0)))
        : undefined;
    const parts = commentaryExtras(extras);
    const aerialChance = (dismissal === 'caught' || fielding === 'drop') && !context.keeperCatch && detail.shot === 'loft';
    const stroke = commentaryStroke(detail, batRuns === 6 || aerialChance, pick);
    if (stroke)
        parts.push(stroke);
    if (fielder && fielding === 'drop')
        parts.push('Dropped by ' + fielder + '.');
    if (fielder && fielding === 'boundaryStop')
        parts.push(fielder + ' cuts it off before the rope.');
    const wicket = commentaryWicket(event, fielder);
    if (wicket) {
        if (batRuns)
            parts.push(batRuns === 1 ? 'One run completed off the bat.' : batRuns + ' runs completed off the bat.');
        parts.push(wicket);
    }
    else if (batRuns === 6) {
        parts.push(carryMetres === undefined ? 'Six.' : 'Six. Estimated carry ' + carryMetres + ' m.');
    }
    else if (batRuns === 4) {
        parts.push(fielder ? 'Beats ' + fielder + ' and runs away for four.' : 'Gets through to the rope for four.');
    }
    else if (batRuns) {
        if (fielder && fielding === 'return')
            parts.push(fielder + ' gathers and returns it.');
        parts.push(batRuns === 1 ? 'One off the bat.' : batRuns + ' off the bat.');
    }
    else if (event.legal && event.runs === 0)
        parts.push('No run.');
    const text = parts.length ? event.bowler + ' to ' + event.batter + '. ' + parts.join(' ') : event.text;
    return { ...detail, text, ...(note ? { note } : {}), ...(fielding ? { fielding } : {}),
        ...(fielder ? { fielder } : {}), ...(event.fieldingTrace ? { fielderId: event.fieldingTrace.fielderId } : {}),
        ...(carryMetres === undefined ? {} : { carryMetres }) };
}
function describeMatchDelivery(match, innings, event, { shot, batterRuns, bowlerWickets, maxBalls } = {}) {
    const batting = innings.teamId === match.home.id ? match.home : match.away;
    const bowling = innings.bowlingTeamId === match.home.id ? match.home : match.away;
    const batter = batting.players.find(player => player.id === event.batterId);
    const bowler = bowling.players.find(player => player.id === event.bowlerId);
    const fielderId = event.fieldingTrace?.fielderId ?? event.fielderId;
    const fielder = bowling.players.find(player => player.id === fielderId);
    const delivered = innings.events;
    if (delivered[0]?.number === 1) {
        if (batterRuns === undefined && event.batRuns)
            batterRuns = delivered.slice(0, event.number)
                .reduce((total, ball) => total + (ball.batterId === event.batterId ? ball.batRuns ?? 0 : 0), 0);
        if (bowlerWickets === undefined && event.dismissal && event.dismissal !== 'run out') {
            bowlerWickets = delivered.slice(0, event.number).filter(ball => ball.bowlerId === event.bowlerId &&
                ball.dismissal && ball.dismissal !== 'run out').length;
        }
    }
    const balls = maxBalls ?? (match.overs == null ? undefined : match.overs * 6);
    return describeDelivery(event, {
        seed: [match.format, batting.id, bowling.id].join('|'), format: match.format, batter, bowlerStyle: bowler?.style, fielder: fielder?.name,
        keeperCatch: fielder !== undefined && fielder.id === bowling.wicketKeeperId,
        boundaryMetres: match.pitchProfile?.boundaryMetres, target: innings.target,
        ballsRemaining: balls === undefined ? undefined : balls - event.balls, batterRuns, bowlerWickets,
    }, shot);
}
function deliveryContact(presentation) {
    if (!presentation?.timing)
        return '';
    const timing = { middled: 'Middled', wellTimed: 'Well timed', mistimed: 'Mistimed', edged: 'Edged' }[presentation.timing];
    return presentation.controlled === undefined ? timing
        : timing + (presentation.controlled ? ' · Controlled' : ' · Uncontrolled');
}
function endInnings(match, innings, battingTeam, bowlingTeam) {
    if (match.inningsIndex === 0) {
        match.target = innings.runs + 1;
        match.inningsIndex = 1;
        match.innings.push(inningsFor(bowlingTeam, battingTeam, match.target, 1, match.engineVersion === 'v2'));
        return;
    }
    match.status = 'complete';
    const difference = innings.runs - match.innings[0].runs;
    if (difference > 0) {
        const margin = wicketLimit(match) - innings.wickets;
        match.result = {
            winnerId: battingTeam.id,
            margin,
            type: 'wickets',
            text: battingTeam.name + ' won by ' + margin + (margin === 1 ? ' wicket' : ' wickets')
        };
    }
    else if (difference < 0) {
        const margin = -difference;
        match.result = {
            winnerId: bowlingTeam.id,
            margin,
            type: 'runs',
            text: bowlingTeam.name + ' won by ' + margin + (margin === 1 ? ' run' : ' runs')
        };
    }
    else {
        match.result = { winnerId: null, margin: 0, type: 'tie', text: 'Match tied' };
    }
}
function teamTotal(match, teamId) {
    return match.innings.reduce((total, innings) => total + (innings.teamId === teamId ? innings.runs : 0), 0);
}
function openLongInnings(match, battingId, target = null) {
    const batting = teamFor(match, battingId);
    const bowling = battingId === match.home.id ? match.away : match.home;
    const number = match.innings.some((innings) => innings.teamId === battingId) ? 2 : 1;
    match.innings.push(inningsFor(batting, bowling, target, number, match.engineVersion === 'v2'));
    match.inningsIndex = match.innings.length - 1;
    match.target = target;
    match.clock.ballAge = 0;
}
function finishLongMatch(match, type, winnerId = null, margin = 0) {
    const winner = winnerId === null ? null : teamFor(match, winnerId);
    let text = type === 'draw' ? 'Match drawn' : 'Match tied';
    if (winner) {
        const unit = type === 'wickets' ? 'wicket' : 'run';
        const inningsVictory = type === 'innings' ? 'an innings and ' : '';
        text = winner.name + ' won by ' + inningsVictory + margin + ' ' + unit + (margin === 1 ? '' : 's');
    }
    match.status = 'complete';
    match.result = { winnerId, margin, type, text };
}
function chooseFollowOn(match, enforce) {
    if (match.status !== 'live' || !pendingFollowOn(match) || typeof enforce !== 'boolean')
        return false;
    match.followOn.decision = enforce;
    openLongInnings(match, match.innings[enforce ? 1 : 0].teamId);
    return true;
}
function resolveFollowOn(match) {
    const { lead, minimumLead } = match.followOn;
    const remainingOvers = match.clock.remainingBalls / 6;
    const enforce = remainingOvers < 160 || (lead >= minimumLead + 100 && match.innings[1].balls < 360);
    chooseFollowOn(match, enforce);
}
function endLongInnings(match, reason) {
    const innings = currentInnings(match);
    innings.endReason = reason;
    const index = match.inningsIndex;
    const { teamId, bowlingTeamId } = innings;
    const difference = teamTotal(match, teamId) - teamTotal(match, bowlingTeamId);
    if (index === 3 && reason !== 'time') {
        if (difference > 0)
            finishLongMatch(match, 'wickets', teamId, 10 - innings.wickets);
        else if (difference < 0)
            finishLongMatch(match, 'runs', bowlingTeamId, -difference);
        else
            finishLongMatch(match, 'tie');
        return;
    }
    if (index === 2 && difference < 0 && reason !== 'time') {
        finishLongMatch(match, 'innings', bowlingTeamId, -difference);
        return;
    }
    if (match.clock.remainingBalls === 0) {
        finishLongMatch(match, 'draw');
        return;
    }
    if (index === 1 && -difference >= FORMATS[match.format].followOnLead) {
        match.followOn = {
            teamId: bowlingTeamId,
            eligible: true,
            lead: -difference,
            minimumLead: FORMATS[match.format].followOnLead,
            decision: null
        };
        if (!humanControls(match, bowlingTeamId))
            resolveFollowOn(match);
        return;
    }
    openLongInnings(match, bowlingTeamId, index === 2 ? difference + 1 : null);
}
function canDeclare(match) {
    if (!match.clock || match.status !== 'live' || match.inningsIndex === 3 || pendingFollowOn(match))
        return false;
    return currentInnings(match).events.length > 0;
}
function declareInnings(match) {
    if (!canDeclare(match))
        return false;
    endLongInnings(match, 'declared');
    return true;
}
function canTakeNewBall(match) {
    if (match.status !== 'live' || !match.clock || pendingFollowOn(match))
        return false;
    const innings = currentInnings(match);
    return innings.bowlerId === null && match.clock.ballAge >= NEW_BALL_AGE;
}
function takeNewBall(match) {
    if (!canTakeNewBall(match))
        return false;
    const innings = currentInnings(match);
    innings.newBallAt = innings.balls;
    innings.newBalls += 1;
    match.clock.ballAge = 0;
    return true;
}
function updateClock(match, innings) {
    const clock = match.clock;
    clock.balls += 1;
    clock.remainingBalls -= 1;
    clock.day = Math.min(clock.days, Math.floor(clock.balls / clock.ballsPerDay) + 1);
    const session = Math.min(clock.days * SESSIONS.length - 1, Math.floor(clock.balls / (clock.ballsPerDay / SESSIONS.length)));
    clock.session = SESSIONS[session % SESSIONS.length];
    clock.ballAge = innings.balls - innings.newBallAt;
}
function wantsDeclaration(match, innings) {
    const sessionsLeft = match.clock.remainingBalls / BALLS_PER_SESSION;
    const threshold = match.practiceRedBallCalibration?.declarations ?? 1;
    if (match.inningsIndex === 0)
        return innings.runs >= 570 * threshold;
    const lead = teamTotal(match, innings.teamId) - teamTotal(match, innings.bowlingTeamId);
    if (match.inningsIndex === 1)
        return innings.runs >= 425 * threshold && lead >= 160 && sessionsLeft <= 5;
    const defendable = limit(50 + sessionsLeft * 72, 210, 400);
    const lateThreshold = match.practiceRedBallCalibration?.lateDeclarations ?? threshold;
    return match.inningsIndex === 2 && sessionsLeft >= 0.4 && lead >= defendable * lateThreshold;
}
function prepareDelivery(match, automatic) {
    if (!match.clock)
        return;
    if (pendingFollowOn(match)) {
        if (!automatic && (match.humanTeamIds?.length ?? 0) > 1)
            return;
        resolveFollowOn(match);
    }
    const innings = currentInnings(match);
    if (innings.bowlerId !== null)
        return;
    const canControlBatting = automatic || !humanControls(match, innings.teamId);
    if (canControlBatting && canDeclare(match) && wantsDeclaration(match, innings)) {
        declareInnings(match);
        if (pendingFollowOn(match) && automatic)
            resolveFollowOn(match);
    }
    else if ((automatic || !humanControls(match, innings.bowlingTeamId)) && canTakeNewBall(match)) {
        takeNewBall(match);
    }
}
function addWeightedWorkload(match, batter, bowler, outcome, previousDay) {
    const workPerOver = bowlingStyle(bowler.style) === 'pace' ? .030 : .018;
    const staminaFactor = 1 - .35 * formSkill(bowler, bowler.attributes.bowling.stamina);
    bowler.matchFatigue = limit(matchFatigue(bowler) + workPerOver / 6 * staminaFactor, 0, 1);
    if (outcome.legal || outcome.batRuns) {
        batter.matchFatigue = limit(matchFatigue(batter) + .016 / 6, 0, 1);
    }
    if (match.clock && previousDay !== match.clock.day) {
        for (const team of [match.home, match.away]) {
            for (const player of team.players)
                player.matchFatigue = matchFatigue(player) * .65;
        }
    }
}
function playBall(match, automatic = false) {
    if (match.status !== 'live')
        return null;
    const calibration = match.t20Calibration;
    const profile = calibration && T20_LEAGUE_CALIBRATIONS[calibration.version];
    if (calibration?.version === exports.T20_ERA_AWARE_RULES.version && !validEraWeight(calibration.eraWeight)) {
        throw new Error('This match needs its original T20 era weight.');
    }
    if (calibration && profile && 'modelFingerprint' in profile && (calibration.modelFingerprint !== profile.modelFingerprint ||
        ('baseModelFingerprint' in profile && profile.baseModelFingerprint !== t20_learned_v1_model_js_1.t20LearnedV1.fingerprint))) {
        throw new Error('This match needs its original trained T20 model.');
    }
    const weighted = usesWeightedEngine(match.engineVersion);
    prepareDelivery(match, automatic);
    if (match.status !== 'live' || pendingFollowOn(match))
        return null;
    const innings = currentInnings(match);
    const battingTeam = teamFor(match, innings.teamId);
    const bowlingTeam = teamFor(match, innings.bowlingTeamId);
    if (innings.bowlerId === null) {
        innings.bowlerId = selectBowler(match, innings, bowlingTeam);
        innings.nextBowlerId = null;
    }
    const batter = battingTeam.players[innings.striker];
    const bowler = bowlingTeam.players.find((player) => player.id === innings.bowlerId);
    const batRow = innings.batting[innings.striker];
    const bowlRow = innings.bowling.find((row) => row.id === bowler.id);
    const over = Math.floor(innings.balls / 6) + '.' + ((innings.balls % 6) + 1);
    const wasFreeHit = innings.freeHit;
    const timeOfDelivery = match.clock ? { day: match.clock.day, session: match.clock.session } : {};
    const outcome = weighted
        ? weightedDelivery(match, innings, batter, bowler, bowlingTeam)
        : delivery(match, innings, batter, bowler, bowlingTeam);
    const detail = outcome.detail;
    const bowlerRuns = detail ? outcome.runs - detail.extras.byes - detail.extras.legByes : outcome.runs;
    innings.runs += outcome.runs;
    innings.overRuns += bowlerRuns;
    bowlRow.runs += bowlerRuns;
    if (outcome.legal) {
        innings.balls += 1;
        bowlRow.balls += 1;
        batRow.balls += 1;
        innings.freeHit = false;
        if (match.clock)
            updateClock(match, innings);
    }
    else if (!detail) {
        innings.extras.total += outcome.runs - outcome.batRuns;
        if (outcome.kind === 'wide') {
            innings.extras.wides += 1;
            bowlRow.wides += 1;
        }
        else {
            innings.extras.noBalls += 1;
            bowlRow.noBalls += 1;
            innings.freeHit = !match.clock;
        }
    }
    if (detail) {
        const { wides, noBalls, byes, legByes } = detail.extras;
        innings.extras.wides += wides;
        innings.extras.noBalls += noBalls;
        innings.extras.byes = (innings.extras.byes ?? 0) + byes;
        innings.extras.legByes = (innings.extras.legByes ?? 0) + legByes;
        innings.extras.total += wides + noBalls + byes + legByes;
        bowlRow.wides += wides;
        bowlRow.noBalls += noBalls;
        if (noBalls) {
            innings.freeHit = !match.clock;
            if (outcome.batRuns)
                batRow.balls += 1;
        }
        addWeightedWorkload(match, batter, bowler, outcome, timeOfDelivery.day);
    }
    batRow.runs += outcome.batRuns;
    if (outcome.batRuns === 4)
        batRow.fours += 1;
    if (outcome.batRuns === 6)
        batRow.sixes += 1;
    if (outcome.kind === 'wicket') {
        innings.wickets += 1;
        if (outcome.mode !== 'run out')
            bowlRow.wickets += 1;
        batRow.dismissal = wicketText(outcome, bowler);
    }
    const fieldingTrace = match.fieldingTraceVersion === 1 && detail ? acceptedFieldingTrace(outcome, detail) : undefined;
    const event = {
        inningsIndex: match.inningsIndex,
        number: innings.events.length + 1,
        legal: outcome.legal,
        over,
        runs: outcome.runs,
        batterId: batter.id,
        bowlerId: bowler.id,
        batter: batter.name,
        bowler: bowler.name,
        kind: outcome.kind,
        text: commentary(outcome, batter, bowler, Boolean(match.clock)),
        score: innings.runs,
        wickets: innings.wickets,
        balls: innings.balls,
        freeHit: wasFreeHit,
        ...timeOfDelivery,
        ...(detail ? {
            batRuns: outcome.batRuns,
            extras: detail.extras,
            completedRuns: detail.completedRuns,
            bowlerRuns,
            ...(outcome.kind === 'wicket' ? { dismissedPlayerId: batter.id, dismissal: outcome.mode } : {}),
            ...(detail.fielderId === undefined ? {} : { fielderId: detail.fielderId }),
            ...(fieldingTrace ? { fieldingTrace } : {})
        } : {})
    };
    innings.events.push(event);
    const overComplete = outcome.legal && innings.balls % 6 === 0;
    if (overComplete) {
        if (innings.overRuns === 0)
            bowlRow.maidens += 1;
        innings.previousBowlerId = innings.bowlerId;
        innings.bowlerId = null;
        innings.overRuns = 0;
    }
    const targetReached = innings.target !== null && innings.runs >= innings.target;
    const allOut = innings.wickets === wicketLimit(match);
    const oversComplete = !match.clock && innings.balls === match.overs * 6;
    const timeExpired = match.clock?.remainingBalls === 0;
    if (allOut || oversComplete || targetReached || timeExpired) {
        const reason = targetReached ? 'target' : allOut ? 'all-out' : oversComplete ? 'overs' : 'time';
        if (match.clock) {
            endLongInnings(match, reason);
        }
        else {
            innings.endReason = reason;
            endInnings(match, innings, battingTeam, bowlingTeam);
        }
        return event;
    }
    if (outcome.kind === 'wicket') {
        innings.striker = innings.nextBatter;
        innings.batting[innings.nextBatter].started = true;
        innings.nextBatter += 1;
    }
    else if ((detail?.completedRuns ?? outcome.batRuns) % 2 !== 0) {
        [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
    }
    if (overComplete)
        [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
    return event;
}
function playOver(match, automatic = false, observe) {
    if (match.status !== 'live')
        return [];
    const events = [];
    while (match.status === 'live') {
        const event = playBall(match, automatic);
        if (!event)
            break;
        events.push(event);
        observe?.(event, match.innings[event.inningsIndex]);
        if (match.inningsIndex !== event.inningsIndex || pendingFollowOn(match) || (event.legal && event.balls % 6 === 0))
            break;
    }
    return events;
}
function playSession(match) {
    if (!match.clock || match.status !== 'live')
        return [];
    const { day, session } = match.clock;
    const events = [];
    while (match.status === 'live' && !pendingFollowOn(match) && match.clock.day === day && match.clock.session === session) {
        const event = playBall(match);
        if (event)
            events.push(event);
    }
    return events;
}
function simulate(match, observe) {
    while (match.status === 'live')
        playOver(match, true, observe);
    return match;
}
function playSuperOver({ firstBattingId, ...options } = {}, observe) {
    const match = createMatch({ ...options, format: 'T20' });
    if (firstBattingId === match.home.id || firstBattingId === match.away.id) {
        const batting = teamFor(match, firstBattingId);
        const bowling = batting.id === match.home.id ? match.away : match.home;
        match.innings[0] = inningsFor(batting, bowling, null, 1, match.engineVersion === 'v2');
        match.toss = null;
    }
    match.superOver = true;
    match.overs = 1;
    return simulate(match, observe);
}
  })(engineModule.exports, bundledRequire);
  if (typeof module !== 'undefined' && module.exports) module.exports = engineModule.exports;
  root.CricketEngine = engineModule.exports;
})(globalThis);
