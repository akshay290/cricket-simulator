"""Build the Lab benchmarks from Cricsheet's ipl_json.zip or odis_male_json.zip."""

import argparse
import json
import runpy
from pathlib import Path
from zipfile import ZipFile

from extras_benchmark import add_extras, extra_runs, new_extras, record_extras

DISMISSAL_COLUMNS = ["caught", "bowled", "lbw", "stumped"]
IPL = runpy.run_path(str(Path(__file__).with_name("build-t20-situation-benchmark.py")))


def innings_totals(innings, powerplay, death, contact=None):
    phases = [[0] * 6 for _ in range(3)]
    run_outs = 0
    methods = [0] * len(DISMISSAL_COLUMNS)
    extra_sizes = new_extras()
    for over in innings["overs"]:
        index = 0 if over["over"] < powerplay else 1 if over["over"] < death else 2
        phase = phases[index]
        for ball in over["deliveries"]:
            extras = ball.get("extras", {})
            record_extras(extra_sizes, extras)
            legal = not ("wides" in extras or "noballs" in extras)
            runs = ball["runs"]
            phase[0] += legal
            phase[1] += runs["total"]
            dismissals = [wicket["kind"] for wicket in ball.get("wickets", [])]
            phase[2] += sum(kind not in {"retired hurt", "retired not out"} for kind in dismissals)
            run_outs += dismissals.count("run out")
            for kind in dismissals:
                method = "caught" if kind == "caught and bowled" else kind
                if method in DISMISSAL_COLUMNS:
                    methods[DISMISSAL_COLUMNS.index(method)] += 1
            phase[3] += legal and runs["total"] == 0
            phase[4] += runs["batter"] == 4 and not runs.get("non_boundary")
            phase[5] += runs["batter"] == 6 and not runs.get("non_boundary")
            if contact is not None and legal:
                bat_runs = runs["batter"]
                category = (0, 1, 2, 3, 4, 6).index(bat_runs) if bat_runs in (0, 1, 2, 3, 4, 6) else 3
                contact[index][category] += 1
    balls, runs, wickets, *_ = map(sum, zip(*phases))
    return balls, runs + sum(innings.get("penalty_runs", {}).values()), wickets, phases, run_outs, methods, extra_sizes


def add_phases(totals, phases):
    for phase_total, phase in zip(totals, phases):
        for index, value in enumerate(phase):
            phase_total[index] += value


def extract(archive, format):
    odi = format == "odi"
    overs, powerplay, death = (50, 10, 40) if odi else (20, 6, 15)
    years = range(2017, 2026) if odi else range(2020, 2027)
    seasons = {str(year): {"innings": [], "phases": [[0] * 6 for _ in range(3)],
                           "chases": [], "chaseFrames": [], "chasePhases": [[0] * 6 for _ in range(3)],
                           "runOuts": [], "dismissals": [], "extras": [],
                           "extraSizes": [new_extras(), new_extras()]}
               for year in years}
    if odi:
        for season in seasons.values():
            season["contact"] = [[0] * 6 for _ in range(3)]
    with ZipFile(archive) as matches:
        for name in sorted(matches.namelist()):
            if not name.endswith(".json"):
                continue
            match = json.loads(matches.read(name))
            info = match["info"]
            year = info["dates"][0][:4] if odi else IPL["ipl_season"](info)
            season = seasons.get(year)
            if season is None:
                continue
            if odi:
                innings = [entry for entry in match["innings"] if not entry.get("super_over")]
                if (info["gender"] != "male" or info["match_type"] != "ODI"
                        or info["overs"] != overs or info["balls_per_over"] != 6
                        or len(innings) != 2 or "method" in info["outcome"]
                        or info["outcome"].get("result") == "no result"
                        or innings[1].get("target", {}).get("overs") != overs):
                    continue
            else:
                innings = IPL["comparable_innings"](match)
                if innings is None:
                    continue

            first, second = innings
            contact = [[0] * 6 for _ in range(3)] if odi else None
            balls, runs, wickets, phases, first_run_outs, first_methods, first_extras = innings_totals(first, powerplay, death, contact)
            completed_overs = balls >= overs * 6 or (odi and len(first["overs"]) == overs and first.get("miscounted_overs"))
            if odi and not completed_overs and wickets + len(first.get("absent_hurt", [])) < 10:
                continue
            season["innings"].append([runs, wickets])
            add_phases(season["phases"], phases)
            if contact is not None:
                add_phases(season["contact"], contact)
            _, runs, wickets, phases, chase_run_outs, chase_methods, chase_extras = innings_totals(second, powerplay, death)
            season["chases"].append([runs, wickets, second["target"]["runs"]])
            season["chaseFrames"].append(phases)
            add_phases(season["chasePhases"], phases)
            season["runOuts"].append([first_run_outs, chase_run_outs])
            season["dismissals"].append([first_methods, chase_methods])
            season["extras"].append([extra_runs(first_extras), extra_runs(chase_extras)])
            add_extras(season["extraSizes"][0], first_extras)
            add_extras(season["extraSizes"][1], chase_extras)

    return {
        "source": "Cricsheet",
        "sourceUrl": "https://cricsheet.org/downloads/odis_male_json.zip" if odi else "https://cricsheet.org/downloads/ipl_json.zip",
        "license": "Open Data Commons Attribution License v1.0",
        "licenseUrl": "https://cricsheet.org/licensing/",
        "phaseColumns": ["balls", "runs", "wickets", "dots", "fours", "sixes"],
        "dismissalColumns": DISMISSAL_COLUMNS,
        "seasons": seasons,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--format", choices=("t20", "odi"), default="t20")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    output = args.output or Path(__file__).parents[1] / "src" / f"{args.format}-benchmark.json"
    output.write_text(json.dumps(extract(args.archive, args.format), separators=(",", ":")) + "\n", encoding="utf-8")
