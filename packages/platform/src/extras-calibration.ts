import type { DeliveryExtras, PracticeExtrasCalibration } from '../../match-engine/src/engine';

export const extraLabels = { wides: 'Wides', noBalls: 'No-balls', byes: 'Byes', legByes: 'Leg byes' };
export const extraKeys = Object.keys(extraLabels) as (keyof DeliveryExtras)[];

export function readExtraRuns([wides, noBalls, byes, legByes]: number[]): DeliveryExtras {
  return { wides, noBalls, byes, legByes };
}

export function extraRunsFromSizes(sizes: number[][]): DeliveryExtras {
  return readExtraRuns(sizes.map(counts => counts.reduce((total, count, index) => total + count * (index + 1), 0)));
}

export function sumExtraRuns(innings: readonly { extras?: Partial<DeliveryExtras> }[]): DeliveryExtras {
  const counts = readExtraRuns([0, 0, 0, 0]);
  for (const { extras } of innings) {
    for (const key of extraKeys) counts[key] += extras?.[key] ?? 0;
  }
  return counts;
}

export function formatExtrasRate(runs: number, balls: number): string {
  return balls ? (100 * runs / balls).toFixed(2) : '—';
}

type ExtrasPreset = {
  extras: PracticeExtrasCalibration;
  chaseExtras?: PracticeExtrasCalibration;
  scoring?: number;
  chaseScoring?: number;
  interruptions?: number;
  maxOversLost?: number;
};

// Practice profiles fitted to Cricsheet rates and run amounts. County Championship no-balls carry a two-run penalty.
export const extrasPresets = {
  "FC": {
    "scoring": 0.81,
    "interruptions": 92,
    "extras": {
      "odds": {
        "wides": 0.19,
        "noBalls": 1.26,
        "byes": 1.9,
        "legByes": 2.2
      },
      "wideRuns": [
        85.14,
        3.27,
        1.26,
        0.2,
        10.13
      ],
      "byeRuns": [
        34.27,
        11.42,
        1.3,
        52.98,
        0.02
      ],
      "legByeRuns": [
        71.18,
        9.41,
        0.61,
        18.75,
        0.05
      ],
      "noBallPenalty": 2
    },
    "maxOversLost": 170
  },
  "TEST": {
    "scoring": 0.79,
    "interruptions": 50,
    "extras": {
      "odds": {
        "wides": 0.38,
        "noBalls": 1.18,
        "byes": 1.65,
        "legByes": 1.83
      },
      "wideRuns": [
        84.28,
        1.9,
        0.66,
        0,
        13.15
      ],
      "byeRuns": [
        33.68,
        11.76,
        2.2,
        52.36
      ],
      "legByeRuns": [
        72.48,
        9.82,
        1.25,
        16.34,
        0.11
      ]
    }
  },
  "ODI": {
    "extras": {
      "odds": {
        "wides": 1.36,
        "noBalls": 0.55,
        "byes": 1.28,
        "legByes": 3.18
      },
      "wideRuns": [
        93.01,
        2.89,
        0.81,
        0.11,
        3.19
      ],
      "byeRuns": [
        59.68,
        9.68,
        2.7,
        27.93
      ],
      "legByeRuns": [
        82.37,
        8.49,
        0.7,
        8.35,
        0.09
      ]
    },
    "chaseExtras": {
      "odds": {
        "wides": 1.29,
        "noBalls": 0.53,
        "byes": 1.03,
        "legByes": 3.13
      },
      "wideRuns": [
        91.38,
        2.99,
        1.16,
        0.35,
        4.11
      ],
      "byeRuns": [
        49.55,
        14.24,
        4.15,
        32.05
      ],
      "legByeRuns": [
        79.69,
        9.65,
        0.67,
        9.99
      ]
    },
    "scoring": 0.98,
    "chaseScoring": 1.06
  },
  "T20": {
    "chaseScoring": 1.01,
    "extras": {
      "odds": {
        "wides": 1.94,
        "noBalls": 1.11,
        "byes": 2.87,
        "legByes": 8.88
      },
      "wideRuns": [
        93.14,
        3.66,
        0.18,
        0,
        3.02
      ],
      "byeRuns": [
        71.19,
        3.39,
        0,
        25.42
      ],
      "legByeRuns": [
        89.02,
        2.97,
        0,
        8.01
      ]
    },
    "chaseExtras": {
      "odds": {
        "wides": 1.88,
        "noBalls": 1.1,
        "byes": 2.61,
        "legByes": 9.98
      },
      "wideRuns": [
        92.12,
        4,
        0.32,
        0,
        3.56
      ],
      "byeRuns": [
        63.64,
        9.09,
        0,
        27.27
      ],
      "legByeRuns": [
        82.12,
        5.76,
        0,
        12.12
      ]
    },
    "scoring": 0.96
  }
} satisfies Record<'FC' | 'TEST' | 'ODI' | 'T20', ExtrasPreset>;
