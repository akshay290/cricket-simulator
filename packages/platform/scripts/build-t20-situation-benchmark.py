"""Extract comparable T20 batting situations from Cricsheet's IPL JSON ZIP.

Run with the original Cricsheet archive, not the existing match-level
benchmark, because the conditions are evaluated before each delivery.
"""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile


MATCH_BALLS = 120
POWERPLAY_BALLS = 36
DEATH_START = 90
EARLY_WICKET_WINDOW = 6
FRESH_LIMIT = 3
SET_MINIMUM = 15
NON_DISMISSALS = {"retired hurt", "retired not out"}
COLUMNS = ["legalBalls", "totalRuns", "batRuns", "dots", "singles", "fours", "sixes", "wickets"]
DEATH_TRANSITION_WINDOWS = {
    "pre15": (78, 90), "post15": (90, 102), "post17": (102, 114), "final-over": (114, 120),
}
POWERPLAY_WICKET_BUCKETS = ("0", "1", "2+")


def deliveries(innings):
    for over in innings["overs"]:
        yield from over["deliveries"]


def is_legal(ball):
    return not {"wides", "noballs"}.intersection(ball.get("extras", {}))


def wickets_lost(ball):
    return sum(wicket["kind"] not in NON_DISMISSALS for wicket in ball.get("wickets", []))


def comparable_innings(match):
    return comparable_fixture(match)[1]


def comparable_fixture(match):
    info = match["info"]
    outcome = info["outcome"]
    innings = [entry for entry in match["innings"] if not entry.get("super_over")]
    if info["match_type"] != "T20" or info["event"]["name"] != "Indian Premier League":
        return "otherCompetitionOrFormat", None
    if outcome.get("result") == "no result":
        return "noResult", None
    if "method" in outcome:
        return "adjustedMethod", None
    if info["overs"] != 20 or info["balls_per_over"] != 6:
        return "outsideRegulationT20", None
    if len(innings) != 2:
        return "missingRegulationInnings", None
    if innings[1].get("target", {}).get("overs") != 20:
        return "nonRegulationTarget", None

    first = innings[0]
    legal = lost = 0
    for ball in deliveries(first):
        legal += is_legal(ball)
        lost += wickets_lost(ball)
    if legal < MATCH_BALLS and lost + len(first.get("absent_hurt", [])) < 10:
        return "unfinishedFirstInnings", None
    return None, innings


def batter_state(balls_faced):
    if balls_faced <= FRESH_LIMIT:
        return "fresh"
    return "set" if balls_faced >= SET_MINIMUM else "building"


def situation_groups(innings, legal_balls, wickets, since_wicket, opening_pair, striker, partner, runs_needed):
    phase = "powerplay" if legal_balls < POWERPLAY_BALLS else "middle" if legal_balls < DEATH_START else "death"
    prefix = f"{innings}.{phase}"
    yield f"{prefix}.all"

    if phase == "powerplay":
        if not wickets:
            situation = "no-loss"
        elif since_wicket < EARLY_WICKET_WINDOW:
            situation = "after-first-loss" if wickets == 1 else "after-multiple-losses"
        else:
            situation = "outside-recovery-window"
        yield f"{prefix}.{situation}"

    if phase == "middle":
        pairing = "opening-pair" if opening_pair else "replacement-pair"
        paired_state = "both-set" if striker == partner == "set" else "at-least-one-not-set"
        yield f"{prefix}.{pairing}.{paired_state}"

    if phase == "death":
        yield f"{prefix}.{striker}"
        if striker in ("fresh", "set"):
            partner_state = "partner-set" if partner == "set" else "partner-not-set"
            yield f"{prefix}.{striker}.{partner_state}"

    balls_left = MATCH_BALLS - legal_balls
    if runs_needed is not None and runs_needed > 0 and 0 < balls_left <= 12:
        runs_in_six = runs_needed * 6
        pressure = "at-most-9" if runs_in_six <= 9 * balls_left else "9-to-12" if runs_in_six <= 12 * balls_left else "above-12"
        yield f"chase.last-12.{pressure}.all"
        yield f"chase.last-12.{pressure}.{striker}"


def add_stats(counts, key, stats):
    total = counts[key]
    for index, value in enumerate(stats):
        total[index] += value


def record_innings(counts, innings, target=None, *, include_audit=False):
    balls = wickets = 0
    last_wicket_at = 0
    runs = innings.get("penalty_runs", {}).get("pre", 0)
    faced = Counter()
    original_pair = None
    side = "first" if target is None else "chase"
    powerplay = []
    for ball in deliveries(innings):
        batting = ball["batter"]
        non_striker = ball["non_striker"]
        pair = frozenset((batting, non_striker))
        if original_pair is None:
            original_pair = pair

        legal = is_legal(ball)
        lost = wickets_lost(ball)
        delivery_runs = ball["runs"]
        total_runs = delivery_runs["total"]
        bat_runs = delivery_runs["batter"]
        boundary = not delivery_runs.get("non_boundary")
        stats = (int(legal), total_runs, bat_runs, int(legal and total_runs == 0),
                 int(legal and bat_runs == 1), int(boundary and bat_runs == 4), int(boundary and bat_runs == 6), lost)
        striker = batter_state(faced[batting])
        keys = situation_groups(
            side, balls, wickets, balls - last_wicket_at, pair == original_pair,
            striker, batter_state(faced[non_striker]), None if target is None else target - runs,
        )
        for key in keys:
            add_stats(counts, key, stats)
        if include_audit:
            legal_boundaries = stats if legal else (*stats[:5], 0, 0, lost)
            if balls < POWERPLAY_BALLS:
                powerplay.append(legal_boundaries)
            elif striker == "set":
                phase = "middle" if balls < DEATH_START else "death"
                add_stats(counts, f"{side}.{phase}.set-striker", legal_boundaries)
                for label, (start, stop) in DEATH_TRANSITION_WINDOWS.items():
                    if start <= balls < stop:
                        add_stats(counts, f"{side}.{label}.set-striker", legal_boundaries)

        balls += legal
        runs += total_runs
        if legal or ("noballs" in ball.get("extras", {}) and bat_runs > 0):
            faced[batting] += 1
        if lost:
            wickets += lost
            last_wicket_at = balls
    if include_audit:
        record_powerplay_windows(counts, side, powerplay)
    return runs + innings.get("penalty_runs", {}).get("post", 0), wickets


def first_six_legal(rows):
    window = []
    balls = 0
    for row in rows:
        window.append(row)
        balls += row[0]
        if balls == EARLY_WICKET_WINDOW:
            return window
    return []


def record_powerplay_windows(counts, side, powerplay):
    first_loss = next((index for index, row in enumerate(powerplay) if row[-1]), None)
    if first_loss is None:
        return
    before = first_six_legal(reversed(powerplay[:first_loss]))
    after = first_six_legal(powerplay[first_loss + 1:])
    if not before or not after:
        return
    cohort = "repeat" if any(row[-1] for row in after) else "no-repeat"
    for timing, window in (("before", before), ("after", after)):
        for row in window:
            add_stats(counts, f"{side}.powerplay.first-wicket-window.{timing}.all", row)
            add_stats(counts, f"{side}.powerplay.first-wicket-window.{timing}.{cohort}", row)


def powerplay_wicket_bucket(innings):
    balls = wickets = 0
    for ball in deliveries(innings):
        wickets += wickets_lost(ball)
        balls += is_legal(ball)
        if balls == POWERPLAY_BALLS:
            break
    return str(wickets) if wickets < 2 else "2+"


def date_range(dates):
    return {"from": min(dates), "to": max(dates)} if dates else None


def ipl_season(info):
    season = str(info["season"])
    # Cricsheet's "2020/21" IPL took place entirely in calendar 2020.
    return info["dates"][0][:4] if "/" in season else season


def extract(archive_path, calibration_seasons, holdout_seasons):
    calibration = set(calibration_seasons)
    holdout = set(holdout_seasons)
    if calibration & holdout:
        raise ValueError("Calibration and hold-out seasons must be disjoint.")
    if len(calibration) != len(calibration_seasons) or len(holdout) != len(holdout_seasons):
        raise ValueError("Each season may be included only once in its split.")
    labels = calibration | holdout
    counts = {season: defaultdict(lambda: [0] * len(COLUMNS)) for season in labels}
    totals = {season: Counter() for season in labels}
    scores = {season: {"firstScores": [], "chaseScores": []} for season in labels}
    outcomes = {season: {bucket: Counter() for bucket in POWERPLAY_WICKET_BUCKETS} for season in labels}
    archived_dates = {season: [] for season in labels}
    retained_dates = {season: [] for season in labels}
    drops = {season: Counter() for season in labels}
    with ZipFile(archive_path) as archive:
        for member in sorted(archive.namelist()):
            if not member.endswith(".json"):
                continue
            match = json.loads(archive.read(member))
            date = match["info"]["dates"][0]
            season = ipl_season(match["info"])
            if season not in labels:
                continue
            archived_dates[season].append(date)
            reason, innings = comparable_fixture(match)
            if innings is None:
                drops[season][reason] += 1
                continue
            retained_dates[season].append(date)
            target = innings[1]["target"]["runs"]
            runs, wickets = record_innings(counts[season], innings[0], include_audit=True)
            chase_runs, chase_wickets = record_innings(counts[season], innings[1], target, include_audit=True)
            scores[season]["firstScores"].append(runs)
            scores[season]["chaseScores"].append(chase_runs)
            result = "chaseWins" if chase_runs >= target else "ties" if chase_runs == target - 1 else "firstWins"
            outcomes[season][powerplay_wicket_bucket(innings[0])].update(("matches", result))
            totals[season].update({
                "matches": 1, "firstRuns": runs, "firstWickets": wickets,
                "firstEightPlus": int(wickets >= 8), "firstNinePlus": int(wickets >= 9),
                "firstAllOuts": int(wickets == 10), "chaseRuns": chase_runs, "chaseWickets": chase_wickets,
                "chaseEightPlus": int(chase_wickets >= 8), "chaseNinePlus": int(chase_wickets >= 9),
                "chaseAllOuts": int(chase_wickets == 10),
                "chaseWins": int(result == "chaseWins"), "ties": int(result == "ties"),
            })

    missing = sorted(season for season in labels if not totals[season]["matches"])
    if missing:
        raise ValueError("Archive has no comparable IPL matches for: " + ", ".join(missing))

    def aggregate(seasons):
        groups = defaultdict(lambda: [0] * len(COLUMNS))
        summary = Counter()
        excluded = Counter()
        powerplay = {bucket: Counter(matches=0, firstWins=0, chaseWins=0, ties=0)
                     for bucket in POWERPLAY_WICKET_BUCKETS}
        for season in seasons:
            summary.update(totals[season])
            excluded.update(drops[season])
            for bucket in POWERPLAY_WICKET_BUCKETS:
                powerplay[bucket].update(outcomes[season][bucket])
            for key, row in counts[season].items():
                add_stats(groups, key, row)
        archive = [date for season in seasons for date in archived_dates[season]]
        retained = [date for season in seasons for date in retained_dates[season]]
        return {
            "seasons": seasons,
            "totals": dict(summary,
                firstScores=sorted(score for season in seasons for score in scores[season]["firstScores"]),
                chaseScores=sorted(score for season in seasons for score in scores[season]["chaseScores"]),
                firstPowerplayWickets=powerplay),
            "groups": dict(sorted(groups.items())),
            "archivedMatches": len(archive), "archiveDateRange": date_range(archive),
            "matchDateRange": date_range(retained), "dropReasons": dict(sorted(excluded.items())),
        }

    def eras(seasons):
        before = [season for season in seasons if int(season) < 2023]
        since = [season for season in seasons if int(season) >= 2023]
        return {name: aggregate(years) for name, years in (("before2023", before), ("since2023", since)) if years}

    benchmark_seasons = sorted(labels)
    checksum = hashlib.sha256(archive_path.read_bytes()).hexdigest()
    return {
        "version": 2,
        "source": "Cricsheet Indian Premier League JSON data",
        "sourceUrl": "https://cricsheet.org/downloads/ipl_json.zip",
        "coverageUrl": "https://cricsheet.org/coverage/",
        "license": "Open Data Commons Attribution License v1.0",
        "licenseUrl": "https://cricsheet.org/licensing/",
        "archiveSha256": checksum,
        "filters": "Full 20-over regulation innings. Excludes shortened or method-adjusted matches and no-results. Keeps regulation ties without Super Overs.",
        "countNotes": "States are assigned before delivery. Divide counts by legalBalls for rates. Run, boundary and wicket totals include illegal deliveries when those outcomes occur. Dots and singles use legal deliveries. Non-boundary fours and sixes are excluded from boundary counts.",
        "stateNotes": "After-wicket groups cover the next six legal balls. Fresh means 0–3 balls faced and set means 15 or more. A no-ball scored off the bat counts towards balls faced. The labels describe observed match states without inferring the batter's intent.",
        "auditNotes": "Set-striker and first-wicket-window groups count boundaries on legal deliveries only. The first-wicket window excludes the loss delivery and takes six legal balls before and after, including intervening extras. Both windows must be wholly within the powerplay. The repeat label means a further dismissal in the post-loss window. Powerplay outcome buckets apply to the first innings. Tied regulation scores remain ties.",
        "coverageNotes": "The full benchmark and era summaries combine all selected seasons for comparison. Calibration and holdout remain separate. Archived counts and date ranges include excluded records from the supplied ZIP. Drop reasons are mutually exclusive.",
        "columns": COLUMNS,
        "thresholds": {
            "inningsBalls": MATCH_BALLS, "powerplayBalls": POWERPLAY_BALLS, "deathStart": DEATH_START,
            "earlyWicketWindow": EARLY_WICKET_WINDOW, "freshLimit": FRESH_LIMIT, "setMinimum": SET_MINIMUM,
        },
        "deathTransitionWindows": DEATH_TRANSITION_WINDOWS,
        "matchesPerSeason": {season: totals[season]["matches"] for season in benchmark_seasons},
        "calibration": aggregate(calibration_seasons),
        "holdout": aggregate(holdout_seasons),
        "calibrationEras": eras(calibration_seasons),
        "allSeasons": aggregate(benchmark_seasons),
        "bySeason": {season: aggregate([season]) for season in benchmark_seasons},
        "benchmarkEras": eras(benchmark_seasons),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Cricsheet IPL JSON ZIP")
    parser.add_argument("output", type=Path, help="Benchmark JSON to write")
    parser.add_argument("--calibration-seasons", nargs="+", default=["2020", "2021", "2022", "2023", "2024", "2025"])
    parser.add_argument("--holdout-seasons", nargs="+", default=["2026"])
    args = parser.parse_args()
    result = extract(args.archive, args.calibration_seasons, args.holdout_seasons)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
