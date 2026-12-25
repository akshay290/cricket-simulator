import type { BowlerDismissal, PracticeDismissalMix } from '../../match-engine/src/engine';

export const bowlerDismissalLabels = { caught: 'Caught', bowled: 'Bowled', lbw: 'LBW', stumped: 'Stumped' };
export const bowlerDismissalKeys = Object.keys(bowlerDismissalLabels) as BowlerDismissal[];
export type BowlerDismissalCounts = Record<BowlerDismissal, number>;

const noDismissals = (): BowlerDismissalCounts => ({ caught: 0, bowled: 0, lbw: 0, stumped: 0 });

export function countBowlerDismissals(events: readonly { dismissal?: string }[] = []): BowlerDismissalCounts {
  const counts = noDismissals();
  for (const { dismissal } of events) {
    if (dismissal === 'caught' || dismissal === 'bowled' || dismissal === 'lbw' || dismissal === 'stumped') counts[dismissal]++;
  }
  return counts;
}

export function sumBowlerDismissals(innings: readonly { dismissals?: BowlerDismissalCounts }[]): BowlerDismissalCounts {
  const counts = noDismissals();
  for (const { dismissals } of innings) {
    if (!dismissals) continue;
    for (const method of bowlerDismissalKeys) counts[method] += dismissals[method];
  }
  return counts;
}

// Transfers are fractions of confirmed legal dismissals. Remaining wickets retain their original method.
// Fitted against the matching Cricsheet samples with the existing run-out presets.
export const dismissalMixes = {
  "FC": {
    "all": {
      "bowled": {
        "caught": 0.12868,
        "lbw": 0.04318
      },
      "stumped": {
        "caught": 0.54173,
        "lbw": 0.18179
      }
    }
  },
  "TEST": {
    "all": {
      "bowled": {
        "caught": 0.22735
      },
      "lbw": {
        "caught": 0.14779
      },
      "stumped": {
        "caught": 0.36237
      }
    }
  },
  "ODI": {
    "first": {
      "bowled": {
        "caught": 0.18259
      },
      "lbw": {
        "caught": 0.434
      },
      "stumped": {
        "caught": 0.11
      }
    },
    "chase": {
      "bowled": {
        "caught": 0.18278
      },
      "lbw": {
        "caught": 0.292
      }
    }
  },
  "T20": {
    "first": {
      "bowled": {
        "caught": 0.3985
      },
      "lbw": {
        "caught": 0.69109
      },
      "stumped": {
        "caught": 0.14539
      }
    },
    "chase": {
      "bowled": {
        "caught": 0.32982
      },
      "lbw": {
        "caught": 0.6305
      },
      "stumped": {
        "caught": 0.25065
      }
    }
  }
} satisfies Record<string, Record<string, PracticeDismissalMix>>;
