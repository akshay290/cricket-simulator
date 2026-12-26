import type { T20NextBallCalibration } from './t20-next-ball-model.js';

// Selected on 2023–25 next-ball and complete-innings development checks.
export const t20LearnedV2: T20NextBallCalibration = Object.freeze({
  "baseVersion": "t20-learned-v1",
  "residualScale": 1,
  "runLogAdjustment": 0.28,
  "wicketLogAdjustment": 0.045,
  "tailWicketLogAdjustment": -0.28,
  "maxLogAdjustment": 0.85,
  "baseFingerprint": "db0792db00c176c05a02efc6603018642b52957dae07306b6aa5551cfdb61e8c",
  "fingerprint": "983e9d8bb9c2b888b0bb1ddb699c7905ce2bc4904b91a9c9b32fc51ea2f8128b"
});

export const t20LearnedV2Chase: T20NextBallCalibration = Object.freeze({
  ...t20LearnedV2,
  chaseLastWicketLogAdjustment: .25,
  fingerprint: '9848a6889ccd7c9532ce951d42a0cc6ff3f0051153b4e5a37e3f25295db59cc4',
});

export const t20LearnedV2Tempo = Object.freeze({
  ...t20LearnedV2Chase,
  deathTransitionStart: 82,
  deathTransitionEnd: 96,
  setFourDiscount: .14,
  setSixDiscount: .22,
  singlePowerplayRecoveryScale: .45,
  fingerprint: '7d3a3f84db7b2381fa0eb58bd90b9c3938d31902ace05aa346691844fc7394b8',
});
