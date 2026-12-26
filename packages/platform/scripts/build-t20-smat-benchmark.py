"""Build a chronological domestic T20 benchmark from Cricsheet's SMAT JSON ZIP."""

import argparse
import hashlib
import json
import re
import runpy
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from zipfile import ZipFile


SMAT = "Syed Mushtaq Ali Trophy"
ARCHIVE_URL = "https://cricsheet.org/downloads/sma_json.zip"
MATCH = runpy.run_path(str(Path(__file__).with_name("build-t20-situation-benchmark.py")))
COLUMNS = MATCH["COLUMNS"]
THRESHOLDS = {
    "inningsBalls": MATCH["MATCH_BALLS"],
    "powerplayBalls": MATCH["POWERPLAY_BALLS"],
    "deathStart": MATCH["DEATH_START"],
    "earlyWicketWindow": MATCH["EARLY_WICKET_WINDOW"],
    "freshLimit": MATCH["FRESH_LIMIT"],
    "setMinimum": MATCH["SET_MINIMUM"],
}
DIVISIONS = ("elite", "plate", "unclassified")
BCCI_FIXTURES = {
    "elite": "https://www.bcci.tv/series/domestic/031a8575-b948-4641-9717-177d5edcecff/syed-mushtaq-ali-trophy-elite-9255",
    "eliteMatch113": "https://www.bcci.tv/matches/641a9c9e-abab-41a3-bd47-fe27674eaf8d/rajasthan-vs-punjab/match-details",
    "plate": "https://www.bcci.tv/series/domestic/27ea835f-04ed-488f-be9a-bf8ed69114b0/syed-mushtaq-ali-trophy-plate-9256",
}
# Official 2026/27 scorecards for fixtures without an explicit Cricsheet division.
BCCI_ELITE_FIXTURES = {
    "2026-11-30": [("Punjab", "Rajasthan"), ("Vidarbha", "Keralam"), ("Mumbai", "Andhra"), ("Delhi", "Baroda")],
    "2026-12-02": [("Keralam", "Baroda"), ("Rajasthan", "Andhra"), ("Delhi", "Vidarbha"), ("Punjab", "Mumbai")],
    "2026-12-04": [("Punjab", "Andhra"), ("Vidarbha", "Baroda"), ("Mumbai", "Rajasthan"), ("Keralam", "Delhi")],
    "2026-12-06": [("Andhra", "Baroda")],
}
BCCI_PLATE_FINAL = ("2026-11-24", frozenset(("Services", "Meghalaya")))


@dataclass(frozen=True)
class Fixture:
    season: str
    date: str
    division: str
    drop: str | None
    first: tuple[int, int] | None = None
    chase: tuple[int, int] | None = None
    groups: dict[str, list[int]] | None = None


def division_of(info):
    event = info.get("event", {})
    markers = re.findall(r"\b(elite|plate)\b", str(event.get("group", "")).lower())
    if len(set(markers)) == 1:
        return markers[0]
    if str(info["season"]) == "2026/27":
        date = info["dates"][0]
        teams = frozenset(info["teams"])
        if any(teams == frozenset(pairing) for pairing in BCCI_ELITE_FIXTURES.get(date, ())):
            return "elite"
        if (date, teams) == BCCI_PLATE_FINAL:
            return "plate"
    return "unclassified"


def ends_before_limit(innings, wickets):
    balls = sum(MATCH["is_legal"](ball) for ball in MATCH["deliveries"](innings))
    available_wickets = 10 - len(innings.get("absent_hurt", []))
    return balls < THRESHOLDS["inningsBalls"] and wickets < available_wickets


def classify(match):
    info = match["info"]
    outcome = info["outcome"]
    if outcome.get("result") in ("no result", "abandoned"):
        return "noResult", None
    if "method" in outcome:
        return "adjustedMethod", None
    if (info["match_type"] != "T20" or info["overs"] != 20 or info["balls_per_over"] != 6):
        return "outsideRegulationT20", None
    innings = [entry for entry in match["innings"] if not entry.get("super_over")]
    if len(innings) != 2:
        return "missingRegulationInnings", None
    target = innings[1].get("target")
    if target is not None and (target.get("overs") != 20 or not isinstance(target.get("runs"), int)):
        return "nonRegulationTarget", None

    groups = defaultdict(lambda: [0] * len(COLUMNS))
    first = MATCH["record_innings"](groups, innings[0])
    if ends_before_limit(innings[0], first[1]):
        return "unfinishedFirstInnings", None
    standard_target = first[0] + 1
    if target is not None and target["runs"] != standard_target:
        return "nonRegulationTarget", None
    chase = MATCH["record_innings"](groups, innings[1], standard_target)
    if chase[0] < standard_target and ends_before_limit(innings[1], chase[1]):
        return "unfinishedChase", None
    if chase[0] == first[0]:
        consistent = outcome.get("result") == "tie"
    else:
        winner = innings[1 if chase[0] > first[0] else 0]["team"]
        consistent = outcome.get("winner") == winner
    if not consistent:
        return "inconsistentResult", None
    return None, (first, chase, dict(groups))


def read_fixtures(path):
    with ZipFile(path) as archive:
        for member in sorted(archive.namelist()):
            if not member.endswith(".json"):
                continue
            match = json.loads(archive.read(member))
            info = match["info"]
            event = info.get("event", {})
            if event.get("name") != SMAT:
                raise ValueError(f"Unexpected competition in {member}. Supply the SMAT archive.")
            drop, accepted = classify(match)
            yield Fixture(str(info["season"]), info["dates"][0], division_of(info), drop,
                          *(accepted or (None, None, None)))


def date_range(dates):
    return {"from": min(dates), "to": max(dates)} if dates else None


def summarize(fixtures, seasons):
    totals = Counter(dict.fromkeys(("matches", "firstRuns", "firstWickets", "firstEightPlus", "firstNinePlus",
                                    "firstAllOuts", "chaseRuns", "chaseWickets", "chaseEightPlus", "chaseNinePlus",
                                    "chaseAllOuts", "chaseWins", "ties"), 0))
    groups = defaultdict(lambda: [0] * len(COLUMNS))
    first_scores, chase_scores, retained_dates, archive_dates = [], [], [], []
    dropped = Counter()
    for record in fixtures:
        archive_dates.append(record.date)
        if record.drop:
            dropped[record.drop] += 1
            continue
        first_runs, first_wickets = record.first
        chase_runs, chase_wickets = record.chase
        first_scores.append(first_runs)
        chase_scores.append(chase_runs)
        retained_dates.append(record.date)
        totals.update({
            "matches": 1, "firstRuns": first_runs, "firstWickets": first_wickets,
            "firstEightPlus": int(first_wickets >= 8), "firstNinePlus": int(first_wickets >= 9),
            "firstAllOuts": int(first_wickets == 10),
            "chaseRuns": chase_runs, "chaseWickets": chase_wickets,
            "chaseEightPlus": int(chase_wickets >= 8), "chaseNinePlus": int(chase_wickets >= 9),
            "chaseAllOuts": int(chase_wickets == 10),
            "chaseWins": int(chase_runs > first_runs), "ties": int(chase_runs == first_runs),
        })
        for key, row in record.groups.items():
            MATCH["add_stats"](groups, key, row)

    return {
        "seasons": seasons, "archivedMatches": len(archive_dates), "archiveDateRange": date_range(archive_dates),
        "matchDateRange": date_range(retained_dates), "dropReasons": dict(sorted(dropped.items())),
        "totals": dict(totals, firstScores=sorted(first_scores), chaseScores=sorted(chase_scores)),
        "groups": dict(sorted(groups.items())),
    }


def division_summaries(fixtures, seasons):
    summaries = {}
    for label in DIVISIONS:
        selection = [record for record in fixtures if record.division == label]
        if selection:
            present = {record.season for record in selection}
            summaries[label] = summarize(selection, [season for season in seasons if season in present])
    return summaries


def extract(archive_path, first_calibration_season=None, holdout_season=None):
    fixtures = list(read_fixtures(archive_path))
    records = defaultdict(list)
    for record in fixtures:
        records[record.season].append(record)
    seasons = sorted(records, key=lambda season: min(record.date for record in records[season]))
    if len(seasons) < 2:
        raise ValueError("The SMAT archive must contain at least two seasons.")
    holdout_season = holdout_season or seasons[-1]
    first_calibration_season = first_calibration_season or seasons[0]
    if holdout_season not in records or first_calibration_season not in records:
        raise ValueError("Select exact season labels present in the archive.")
    development_seasons = seasons[seasons.index(first_calibration_season):seasons.index(holdout_season)]
    if not development_seasons:
        raise ValueError("At least one development season must precede the holdout.")
    development = [record for season in development_seasons for record in records[season]]
    holdout = records[holdout_season]
    calibration_sample = summarize(development, development_seasons)
    holdout_sample = summarize(holdout, [holdout_season])
    if not calibration_sample["totals"]["matches"] or not holdout_sample["totals"]["matches"]:
        raise ValueError("Both benchmark splits must contain comparable matches.")

    return {
        "version": 1,
        "source": "Cricsheet Syed Mushtaq Ali Trophy JSON data",
        "sourceUrl": ARCHIVE_URL,
        "coverageUrl": "https://cricsheet.org/coverage/",
        "license": "Open Data Commons Attribution License v1.0",
        "licenseUrl": "https://cricsheet.org/licensing/",
        "archiveSha256": hashlib.sha256(archive_path.read_bytes()).hexdigest(),
        "archiveMatches": len(fixtures),
        "archiveDateRange": date_range([record.date for record in fixtures]),
        "filters": "Comparable 20-over matches with two regulation innings. Excludes shortened or method-adjusted matches, no-results, non-standard targets, incomplete innings and inconsistent scorecards. Older scorecards without target metadata use first score plus one where the innings lengths and recorded result reconcile. Regulation ties remain ties, including those later decided in a Super Over.",
        "coverageNotes": "Archive counts describe supplied scorecards. Cricsheet coverage varies by season, team and division. Missing seasons are not imputed. By-season rows cover every archived season, including those outside the comparison and hold-out samples.",
        "divisionNotes": "Elite and Plate come from explicit Cricsheet event groups or exact date and team matches verified on BCCI scorecards for the 2026/27 Super League and finals. Other letter-only groups and unlabeled knockout rounds are unclassified and retained in overall summaries.",
        "divisionSources": BCCI_FIXTURES,
        "stateNotes": "Situations are assigned before delivery with the same thresholds and rate denominators as the IPL benchmark. Chase scores and wickets describe innings stopped at the target, all-out or end of overs.",
        "columns": COLUMNS,
        "thresholds": THRESHOLDS,
        "matchesPerSeason": {season: sum(record.drop is None for record in records[season]) for season in seasons},
        "calibration": calibration_sample,
        "holdout": holdout_sample,
        "calibrationEras": division_summaries(development, development_seasons),
        "holdoutGroups": division_summaries(holdout, [holdout_season]),
        "bySeason": {season: dict(summarize(records[season], [season]),
                                  divisions=division_summaries(records[season], [season])) for season in seasons},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Official Cricsheet sma_json.zip")
    parser.add_argument("output", type=Path, help="Domestic benchmark JSON to write")
    parser.add_argument("--from-season", help="First comparison season, using the exact archive label")
    parser.add_argument("--holdout-season", help="Independent test season, defaulting to the latest archived season")
    args = parser.parse_args()
    result = extract(args.archive, args.from_season, args.holdout_season)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
