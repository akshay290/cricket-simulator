"""Extract men's Tests (2017–2025) or County Championship (2018–2026) from Cricsheet."""

import argparse
import json
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

from extras_benchmark import new_extras, record_extras


def innings_sample(innings):
    deliveries = [ball for over in innings["overs"] for ball in over["deliveries"]]
    balls = sum(not ({"wides", "noballs"} & ball.get("extras", {}).keys()) for ball in deliveries)
    runs = sum(ball["runs"]["total"] for ball in deliveries) + sum(innings.get("penalty_runs", {}).values())
    wickets = sum(wicket["kind"] not in {"retired hurt", "retired not out"}
                  for ball in deliveries for wicket in ball.get("wickets", []))
    return [runs, wickets, balls, bool(innings.get("declared"))]


def extract(archive, county=False, fielding=None, extras=None):
    seasons = {str(year): [] for year in (range(2018, 2027) if county else range(2017, 2026))}
    with ZipFile(archive) as matches:
        for filename in sorted(matches.namelist()):
            if not filename.endswith(".json"):
                continue
            match = json.loads(matches.read(filename))
            info = match["info"]
            year = info["dates"][0][:4]
            if (year not in seasons or info["gender"] != "male" or info["match_type"] != ("MDM" if county else "Test")
                    or info["balls_per_over"] != 6):
                continue
            event = info.get("event", {}).get("name", "")
            if county and (year == "2020" or (event and "county championship" not in event.casefold())):
                continue
            result = info["outcome"]
            if result.get("result") in ("draw", "tie"):
                outcome = result["result"]
            else:
                margins = result.get("by", {})
                outcome = "innings" if "innings" in margins else next(iter(margins), None)
            if outcome not in ("draw", "tie", "runs", "wickets", "innings"):
                continue
            innings = [innings_sample(innings) for innings in match["innings"] if innings.get("overs")]
            if county and any(sample[1] > 10 for sample in innings):
                continue
            if innings:
                seasons[year].append([outcome, innings])
                if extras is not None:
                    season = extras.setdefault(year, {"balls": 0, "sizes": new_extras()})
                    season["balls"] += sum(sample[2] for sample in innings)
                    for inning in match["innings"]:
                        for over in inning.get("overs", []):
                            for ball in over["deliveries"]:
                                record_extras(season["sizes"], ball.get("extras", {}))
                if fielding is not None:
                    totals = fielding.setdefault(year, Counter())
                    for inning in match["innings"]:
                        for over in inning.get("overs", []):
                            for ball in over["deliveries"]:
                                for wicket in ball.get("wickets", []):
                                    kind = wicket["kind"]
                                    if kind in ("retired hurt", "retired not out"):
                                        continue
                                    action = {
                                        "caught": "catch", "caught and bowled": "catch",
                                        "stumped": "stumping", "run out": "runOut",
                                        "bowled": "bowled", "lbw": "lbw",
                                    }.get(kind, "other")
                                    totals[action] += 1
    return {
        "sourceUrl": "https://cricsheet.org/downloads/cch_json.zip" if county else "https://cricsheet.org/downloads/tests_male_json.zip",
        "licenseUrl": "https://cricsheet.org/licensing/",
        "seasons": {year: matches for year, matches in seasons.items() if matches} if county else seasons,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--format", choices=("test", "county"), default="test")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--fielding-output", type=Path, help="Also write dismissal-method counts by season")
    parser.add_argument("--extras-output", type=Path, help="Also write extras totals by season")
    args = parser.parse_args()
    output = args.output or Path(__file__).parents[1] / "src" / f"{args.format}-benchmark.json"
    fielding = {} if args.fielding_output else None
    extras = {} if args.extras_output else None
    benchmark = extract(args.archive, args.format == "county", fielding, extras)
    output.write_text(json.dumps(benchmark, separators=(",", ":")) + "\n", encoding="utf-8")
    if args.fielding_output:
        args.fielding_output.write_text(json.dumps(fielding, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    if args.extras_output:
        args.extras_output.write_text(json.dumps(extras, separators=(",", ":")) + "\n", encoding="utf-8")
