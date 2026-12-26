"""Fit the small T20 engine correction and score it on a later IPL season.

Requires Python and NumPy. Inputs are the clean-legal delivery CSV from
t20_training_rows.py and the aligned situation-v2 probability reference CSV.
The model predicts seven outcomes conditional on a standard legal delivery.
"""

import argparse
import csv
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np


OUTCOMES = ("0", "1", "2", "3", "4", "6", "W")
RUNS = np.array((0, 1, 2, 3, 4, 6, 0))
TRAIN_SEASONS = tuple(range(2020, 2026))
TUNING_SEASONS = (2023, 2024, 2025)
HOLDOUT = 2026
RIDGE_GRID = (.0005, .002, .008, .032)
MAX_LOG_ADJUSTMENT = .55
PROBABILITY_FLOOR = 1e-10


def ramp(field, start, end, invert=False):
    return {"field": field, "start": start, "end": end, **({"invert": True} if invert else {})}


def feature_set():
    features = [{"name": "intercept", "ramps": []}]

    def add(name, *terms):
        features.append({"name": name, "ramps": list(terms)})

    def segments(field, knots):
        for lo, hi in zip(knots, knots[1:]):
            add(f"{field}:{lo}–{hi}", ramp(field, lo, hi))

    first = ramp("inningsIndex", 0, 1, True)
    chase = ramp("inningsIndex", 0, 1)
    early = ramp("balls", 30, 40, True)
    middle_start = ramp("balls", 31, 42)
    middle_end = ramp("balls", 84, 94, True)
    death = ramp("balls", 84, 96)
    finish = ramp("balls", 102, 113)
    fresh = ramp("strikerBalls", 1, 8, True)
    set_batter = ramp("strikerBalls", 7, 18)
    set_partner = ramp("nonStrikerBalls", 7, 18)
    early_loss = ramp("recentWickets6", 0, 1)
    several_losses = ramp("wickets", 1, 3)
    tail = ramp("wickets", 5, 8)
    pressure = ramp("requiredRate", 1.4, 3)
    easy_target = ramp("runsNeeded", 1, 8, True)
    over_end = ramp("overFinalBall", 0, 1)

    add("chase", chase)
    segments("balls", (0, 12, 30, 36, 60, 84, 90, 102, 114, 119))
    segments("wickets", (0, 1, 3, 6, 9))
    segments("strikerBalls", (0, 4, 16, 40))
    segments("nonStrikerBalls", (0, 4, 16, 40))
    segments("partnershipBalls", (0, 8, 26, 56))
    segments("partnershipRate", (.6, 1.3, 1.9, 2.8))
    segments("scoringRate", (.6, 1.3, 1.9, 2.8))
    segments("recentWickets6", (0, 1, 2))
    segments("recentWickets12", (1, 2, 3))
    for lo, hi in ((.7, 1.3), (1.3, 1.8), (1.8, 2.5), (2.5, 4)):
        add(f"chase requirement:{lo}–{hi}", chase, ramp("requiredRate", lo, hi))

    add("early recovery", early, early_loss)
    add("early collapse", early, several_losses)
    add("early recovery with fresh striker", early, early_loss, fresh)
    add("middle with opening pair", middle_start, middle_end, ramp("wickets", 0, 1, True))
    add("middle with settled pair", middle_start, middle_end, set_batter, set_partner)
    add("death with fresh striker", death, fresh)
    add("death with set striker", death, set_batter)
    add("death with fresh striker and set partner", death, fresh, set_partner)
    add("late first-innings tail", first, death, tail, fresh)
    add("chase death", chase, death)
    add("late chase with pressure", chase, finish, pressure)
    add("late chase with fresh striker and pressure", chase, finish, pressure, fresh)
    add("chase winning runs in reach", chase, easy_target)
    add("over-ending delivery", over_end)
    add("over-ending delivery with exposed tail", over_end, tail)
    return features


def open_csv(path):
    opener = gzip.open if path.suffix.lower() == ".gz" else open
    return opener(path, "rt", encoding="utf-8-sig", newline="")


def load_examples(rows_path, reference_path, features):
    fields = {term["field"] for item in features for term in item["ramps"]} | {
        "balls", "wickets", "strikerBalls", "nonStrikerBalls", "inningsIndex", "recentWickets6",
    }
    inputs = {field: [] for field in sorted(fields)}
    seasons, matches, labels, reference = [], [], [], []
    previous_match, previous_location = None, None
    seen_matches = {}
    with open_csv(rows_path) as rows_file, open_csv(reference_path) as reference_file:
        for row, base in zip(csv.DictReader(rows_file), csv.DictReader(reference_file), strict=True):
            if row["rowId"] != base["rowId"]:
                raise ValueError(f"Reference order mismatch for row {row['rowId']}.")
            year = int(row["season"])
            if year not in (*TRAIN_SEASONS, HOLDOUT) or row["split"] != (
                "holdout" if year == HOLDOUT else "development"
            ):
                raise ValueError(f"Unexpected season or split in row {row['rowId']}.")
            match = row["matchId"]
            location = int(row["inningsIndex"]), int(row["deliveryIndex"])
            if location[0] not in (0, 1) or location[1] < 1:
                raise ValueError(f"Unexpected delivery location in row {row['rowId']}.")
            if match != previous_match:
                if match in seen_matches:
                    raise ValueError(f"Match {match} appears in two blocks.")
                seen_matches[match] = year
            elif location <= previous_location or year != seen_matches[match]:
                raise ValueError(f"Unexpected location or split in match {match}.")
            previous_match, previous_location = match, location

            balls, runs = int(row["balls"]), int(row["runs"])
            balls_left = int(row["ballsRemaining"])
            partnership_balls, partnership_runs = int(row["partnershipBalls"]), int(row["partnershipRuns"])
            runs_needed = int(row["target"]) - runs if row["target"] else 0
            if balls_left != 120 - balls or balls_left < 1 or runs_needed < location[0]:
                raise ValueError(f"Unexpected pre-ball state in row {row['rowId']}.")
            values = {
                **row,
                "runsNeeded": runs_needed,
                "requiredRate": runs_needed / balls_left,
                "scoringRate": (runs + 18) / (balls + 12),
                "partnershipRate": (partnership_runs + 9) / (partnership_balls + 6),
                "overFinalBall": int(balls % 6 == 5),
            }
            for field, series in inputs.items():
                series.append(float(values[field]))
            seasons.append(year)
            matches.append(match)
            labels.append(OUTCOMES.index(row["outcome"]))
            reference.append([float(base[f"p{outcome}"]) for outcome in OUTCOMES])

    if set(seasons) != {*TRAIN_SEASONS, HOLDOUT}:
        raise ValueError("The input must include every season from 2020 to 2026.")
    columns = {key: np.array(series) for key, series in inputs.items()}
    probabilities = np.array(reference)
    if (not np.isfinite(probabilities).all() or np.any(probabilities < 0)
            or np.any(np.abs(probabilities.sum(axis=1) - 1) > 1e-5)):
        raise ValueError("Reference probabilities must be non-negative, finite and sum to one for every row.")
    probabilities = np.maximum(PROBABILITY_FLOOR, probabilities)
    probabilities /= probabilities.sum(axis=1, keepdims=True)
    return columns, np.array(seasons), np.array(matches), np.array(labels), probabilities


def design_matrix(columns, features):
    matrix = np.ones((len(columns["balls"]), len(features)))
    for index, item in enumerate(features):
        for term in item["ramps"]:
            start, end = term["start"], term["end"]
            value = np.clip((columns[term["field"]] - start) / (end - start), 0, 1)
            matrix[:, index] *= 1 - value if term.get("invert") else value
    return matrix


def corrected(offset, adjustment):
    logits = offset + np.clip(adjustment, -MAX_LOG_ADJUSTMENT, MAX_LOG_ADJUSTMENT)
    weights = np.exp(logits - logits.max(axis=1, keepdims=True))
    return weights / weights.sum(axis=1, keepdims=True)


def fit(matrix, labels, offset, ridge):
    """Limited-memory BFGS for the regularized, additive multinomial fit.

    The runtime bound is applied when selecting and evaluating the fitted
    model. The training objective is smooth and convex before that bound.
    """
    count = len(labels)
    rows = np.arange(count)
    penalties = np.full((matrix.shape[1], len(OUTCOMES)), ridge)
    penalties[0] *= .25
    rates = np.exp(offset).mean(axis=0)
    mean_square = np.mean(matrix ** 2, axis=0)[:, None]
    scale = 1 / np.sqrt(mean_square * rates * (1 - rates) + penalties)

    def loss_gradient(parameters):
        coef = parameters * scale
        logits = offset + matrix @ coef
        logits -= logits.max(axis=1, keepdims=True)
        weights = np.exp(logits)
        totals = weights.sum(axis=1)
        loss = (np.log(totals) - logits[rows, labels]).mean() + .5 * np.sum(penalties * coef ** 2)
        weights /= totals[:, None]
        weights[rows, labels] -= 1
        return loss, scale * (matrix.T @ weights / count + penalties * coef)

    parameters = np.zeros_like(penalties)
    loss, gradient = loss_gradient(parameters)
    history = []
    for iteration in range(600):
        if np.max(np.abs(gradient)) < 1e-6:
            return parameters * scale, iteration
        direction = gradient.copy()
        first_pass = []
        for change, slope, inverse in reversed(history):
            weight = inverse * np.sum(change * direction)
            first_pass.append(weight)
            direction -= weight * slope
        if history:
            change, slope, _ = history[-1]
            direction *= np.sum(change * slope) / np.sum(slope * slope)
        for (change, slope, inverse), weight in zip(history, reversed(first_pass), strict=True):
            direction += change * (weight - inverse * np.sum(slope * direction))
        direction = -direction
        descent = np.sum(gradient * direction)
        step = 1.
        for _ in range(30):
            trial = parameters + step * direction
            next_loss, next_gradient = loss_gradient(trial)
            if next_loss <= loss + (1e-4 * step * descent):
                break
            step *= .5
        else:
            raise RuntimeError("Next-ball optimizer could not find a downhill step.")
        change = trial - parameters
        slope = next_gradient - gradient
        curvature = np.sum(change * slope)
        if curvature > 1e-16:
            history.append((change, slope, 1 / curvature))
            history = history[-12:]
        parameters, loss, gradient = trial, next_loss, next_gradient
    raise RuntimeError(f"Next-ball optimization did not converge for ridge={ridge:g} "
                       f"(maximum scaled gradient {np.max(np.abs(gradient)):g}).")


def loss_per_ball(probabilities, labels):
    return -np.log(probabilities[np.arange(len(labels)), labels])


def score(probabilities, labels):
    observed_p = probabilities[np.arange(len(labels)), labels]
    mean = probabilities.mean(axis=0)
    return {
        "logLoss": float(-np.log(observed_p).mean()),
        "brier": float((np.sum(probabilities ** 2, axis=1) - 2 * observed_p + 1).mean()),
        "runsPerSix": float(6 * (mean @ RUNS)),
        "outcomePct": {label: float(100 * chance) for label, chance in zip(OUTCOMES, mean)},
    }


def summarize_observed(mask, matches, labels):
    if not np.any(mask):
        return {"balls": 0, "matches": 0}
    selected = labels[mask]
    outcome_rates = np.bincount(selected, minlength=len(OUTCOMES)) / len(selected)
    return {
        "balls": len(selected),
        "matches": len(np.unique(matches[mask])),
        "observed": {
            "runsPerSix": float(6 * (outcome_rates @ RUNS)),
            "outcomePct": {label: float(100 * chance) for label, chance in zip(OUTCOMES, outcome_rates)},
        },
    }


def summarize(mask, matches, labels, baseline, learned):
    summary = summarize_observed(mask, matches, labels)
    if summary["balls"]:
        selected = labels[mask]
        summary["reference"] = score(baseline[mask], selected)
        summary["learned"] = score(learned[mask], selected)
    return summary


def scenario_masks(columns):
    balls, wickets = columns["balls"], columns["wickets"]
    first = columns["inningsIndex"] == 0
    early, middle, death = balls < 36, (balls >= 36) & (balls < 90), balls >= 90
    fresh, set_batter = columns["strikerBalls"] <= 3, columns["strikerBalls"] >= 15
    recent = columns["recentWickets6"] > 0
    for name, innings in (("first", first), ("chase", ~first)):
        for phase, mask in (("powerplay", early), ("middle", middle), ("death", death)):
            yield f"{name}.{phase}", innings & mask
        yield f"{name}.early-without-loss", innings & early & (wickets == 0)
        yield f"{name}.early-after-first-loss", innings & early & recent & (wickets == 1)
        yield f"{name}.early-after-multiple-losses", innings & early & recent & (wickets >= 2)
        yield f"{name}.middle-set-pair", innings & middle & set_batter & (columns["nonStrikerBalls"] >= 15)
        yield f"{name}.death-fresh", innings & death & fresh
        yield f"{name}.death-set", innings & death & set_batter
    yield "first.death-exposed-tail", first & death & fresh & (wickets >= 6)
    last_twelve = ~first & (balls >= 108)
    rate = columns["requiredRate"]
    yield "chase.last-12-at-most-9", last_twelve & (rate <= 1.5)
    yield "chase.last-12-9-to-12", last_twelve & (rate > 1.5) & (rate <= 2)
    yield "chase.last-12-above-12", last_twelve & (rate > 2)
    yield "chase.last-12-above-12-fresh", last_twelve & (rate > 2) & fresh


def archive_scenario_scores(columns, seasons, matches, labels, predictions):
    """Describe a frozen model without mixing archive metrics into selection."""
    masks = dict(scenario_masks(columns))
    chasing, wickets = columns["inningsIndex"] == 1, columns["wickets"]
    masks.update({
        "tailAtSevenPlus": wickets >= 7,
        "chaseAtEightPlus": chasing & (wickets >= 8),
        "chaseAtEight": chasing & (wickets == 8),
        "chaseAtNine": chasing & (wickets == 9),
    })

    def summarize_predictions(mask):
        result = summarize_observed(mask, matches, labels)
        if result["balls"]:
            selected = labels[mask]
            result["predictions"] = {
                key: score(probabilities[mask], selected) for key, probabilities in predictions.items()
            }
        return result

    def period(years, sample_role):
        selected = np.isin(seasons, years)
        return {
            "seasons": years,
            "sampleRole": sample_role,
            "overall": summarize_predictions(selected),
            "scenarios": {key: summarize_predictions(selected & mask) for key, mask in masks.items()},
        }

    assessment = period((HOLDOUT,), "out-of-time-assessment")
    return {
        "scope": "Eligible standard legal IPL deliveries at observed pre-delivery states.",
        "usage": "Descriptive archive only. The pooled period includes fitted and assessment deliveries. Use the chronological validation for model selection and the separate frozen assessment for 2026.",
        "periods": {
            "2020-26": period((*TRAIN_SEASONS, HOLDOUT), "mixed-fit-and-assessment"),
            "2020-22": period((2020, 2021, 2022), "fit-sample"),
            "2023-26": period((2023, 2024, 2025, HOLDOUT), "mixed-fit-and-assessment"),
            "2023-25": period((2023, 2024, 2025), "fit-sample"),
            "2026": assessment,
        },
        "bySeason": {
            **{str(year): period((year,), "fit-sample") for year in TRAIN_SEASONS},
            str(HOLDOUT): assessment,
        },
    }


def match_bootstrap(matches, difference):
    _, indices = np.unique(matches, return_inverse=True)
    ball_counts = np.bincount(indices)
    match_sums = np.bincount(indices, weights=difference)
    rng = np.random.default_rng(4520)
    samples = rng.integers(len(ball_counts), size=(3000, len(ball_counts)))
    deltas = match_sums[samples].sum(axis=1) / ball_counts[samples].sum(axis=1)
    return [float(value) for value in np.quantile(deltas, (.025, .975))]


def digest_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_runtime_model(artifact, path):
    """Generate the typed data module used by the three engine builds."""
    header = (
        "// Generated by packages/platform/scripts/train-t20-next-ball.py.\n"
        "import type { T20NextBallModel } from './t20-next-ball-model.js';\n\n"
        "export const t20LearnedV1: T20NextBallModel = {\n"
    )
    lines = [header]
    for key, value in artifact.items():
        if key in ("features", "coefficients"):
            entries = ",\n".join(f"    {json.dumps(item, ensure_ascii=False)}" for item in value)
            lines.append(f"  {key}: [\n{entries},\n  ],\n")
        else:
            lines.append(f"  {key}: {json.dumps(value, ensure_ascii=False)},\n")
    path.write_text("".join(lines) + "};\n", encoding="utf-8")


def run(args):
    features = feature_set()
    columns, seasons, matches, labels, baseline = load_examples(args.rows, args.reference, features)
    matrix = design_matrix(columns, features)
    offsets = np.log(baseline)
    folds = {}
    for ridge in RIDGE_GRID:
        pooled, per_season = [], {}
        for year in TUNING_SEASONS:
            past = seasons < year
            validate = seasons == year
            coef, iterations = fit(matrix[past], labels[past], offsets[past], ridge)
            learned = corrected(offsets[validate], matrix[validate] @ coef)
            losses = loss_per_ball(learned, labels[validate])
            print(f"Ridge {ridge:g}, validation {year}, log loss {losses.mean():.6f}.", file=sys.stderr, flush=True)
            pooled.append(losses)
            per_season[str(year)] = {
                "trainMatches": len(np.unique(matches[past])),
                "validationMatches": len(np.unique(matches[validate])),
                "validationBalls": int(validate.sum()),
                "reference": score(baseline[validate], labels[validate]),
                "learned": score(learned, labels[validate]),
                "optimizerSteps": iterations,
            }
        folds[ridge] = {"pooledLogLoss": float(np.concatenate(pooled).mean()), "folds": per_season}
    best = min(RIDGE_GRID, key=lambda ridge: folds[ridge]["pooledLogLoss"])
    development, holdout = seasons < HOLDOUT, seasons == HOLDOUT
    coef, iterations = fit(matrix[development], labels[development], offsets[development], best)
    coef = np.round(coef, 12)
    artifact = {
        "version": "t20-learned-v1",
        "outcomes": OUTCOMES,
        "features": features,
        "coefficients": coef.T.tolist(),
        "maxLogAdjustment": MAX_LOG_ADJUSTMENT,
    }
    canonical = json.dumps(artifact, ensure_ascii=False, separators=(",", ":"))
    artifact["fingerprint"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    args.artifact.write_text(json.dumps(artifact, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    if args.runtime_model:
        write_runtime_model(artifact, args.runtime_model)

    adjustment = matrix @ coef
    learned = corrected(offsets, adjustment)
    losses = loss_per_ball(learned[holdout], labels[holdout]) - loss_per_ball(baseline[holdout], labels[holdout])
    report = {
        "model": artifact["version"],
        "reference": "Situation-v2 standard legal outcomes with fixed reference squads. Historical player, pitch and weather ratings are unavailable in this fit.",
        "evaluation": "Seven-way evaluation conditional on a standard legal delivery. Wicket in this report means a scoreless bowler-credited dismissal. Metrics use pre-delivery match states.",
        "source": json.loads(args.manifest.read_text(encoding="utf-8-sig")) if args.manifest else None,
        "referenceSha256": digest_file(args.reference),
        "modelFingerprint": artifact["fingerprint"],
        "features": len(features),
        "parameters": int(coef.size),
        "trainingSeasons": TRAIN_SEASONS,
        "trainingMatches": len(np.unique(matches[development])),
        "trainingBalls": int(development.sum()),
        "holdoutSeason": HOLDOUT,
        "ridge": best,
        "optimizerSteps": iterations,
        "chronologicalSelection": folds,
        "holdout": summarize(holdout, matches, labels, baseline, learned),
        "holdoutPairedLogLossDelta": float(losses.mean()),
        "holdoutPairedLogLossDelta95PctMatchBootstrap": match_bootstrap(matches[holdout], losses),
        "holdoutPctRowsWithBoundedAdjustment": float(100 * np.any(np.abs(adjustment[holdout]) > MAX_LOG_ADJUSTMENT, axis=1).mean()),
        "holdoutScenarios": {
            name: summarize(holdout & mask, matches, labels, baseline, learned)
            for name, mask in scenario_masks(columns)
        },
    }
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.archive_report:
        archive = archive_scenario_scores(columns, seasons, matches, labels, {"reference": baseline, "learnedV1": learned})
        archive.update(model=artifact["version"], modelFingerprint=artifact["fingerprint"],
                       referenceSha256=report["referenceSha256"], rowsSha256=digest_file(args.rows))
        args.archive_report.write_text(json.dumps(archive, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "trainingMatches": report["trainingMatches"], "trainingBalls": report["trainingBalls"],
        "ridge": best, "holdout": report["holdout"],
        "holdoutPairedLogLossDelta95PctMatchBootstrap": report["holdoutPairedLogLossDelta95PctMatchBootstrap"],
    }, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rows", type=Path, help="Clean-legal training rows CSV, optionally gzipped.")
    parser.add_argument("reference", type=Path, help="Aligned rowId and reference probabilities CSV, optionally gzipped.")
    parser.add_argument("artifact", type=Path, help="Output engine coefficient JSON.")
    parser.add_argument("report", type=Path, help="Output chronological validation report JSON.")
    parser.add_argument("--manifest", type=Path, help="Cricsheet extraction manifest to embed in the report.")
    parser.add_argument("--runtime-model", type=Path, help="Also emit the typed engine data module.")
    parser.add_argument("--archive-report", type=Path, help="Write a separate descriptive 2020–26 scenario report.")
    run(parser.parse_args())


if __name__ == "__main__":
    main()
