"""Build aggregate match-situation benchmarks from the four Cricsheet JSON archives."""

import argparse
import hashlib
import json
import runpy
from pathlib import Path
from zipfile import ZipFile

FORMATS = {
    "T20": ("ipl", 2020, 2026),
    "ODI": ("odis_male", 2017, 2025),
    "FC": ("cch", 2018, 2026),
    "TEST": ("tests_male", 2017, 2025),
}
NON_DISMISSALS = {"retired hurt", "retired not out"}
IPL = runpy.run_path(str(Path(__file__).with_name("build-t20-situation-benchmark.py")))


def tally(counts, key, total, count):
    entry = counts.setdefault(key, [0, 0])
    entry[0] += total
    entry[1] += count


def deliveries(innings):
    for over in innings.get("overs", []):
        for ball in over["deliveries"]:
            legal = not ({"wides", "noballs"} & ball.get("extras", {}).keys())
            wickets = sum(wicket["kind"] not in NON_DISMISSALS for wicket in ball.get("wickets", []))
            yield int(legal), ball["runs"]["total"], ball["runs"]["batter"], wickets


def limited_observations(counts, innings, odi, target=None):
    powerplay, death, checkpoint = (60, 240, 240) if odi else (36, 90, 102)
    balls = wickets = 0
    runs = innings.get("penalty_runs", {}).get("pre", 0)
    recovery_group = chase_group = None
    for legal, scored, bat_runs, lost in deliveries(innings):
        phase = "opening" if balls < powerplay else "middle" if balls < death else "finish"
        if legal:
            tally(counts, f"{phase}.singles", int(bat_runs == 1), 1)
        if recovery_group and phase == "middle":
            tally(counts, f"recovery.{recovery_group}.runs", scored, legal)
            tally(counts, f"recovery.{recovery_group}.wickets", lost, legal)
        balls += legal
        runs += scored
        wickets += lost
        if target is None and legal and balls == powerplay and wickets < 10:
            recovery_group = "early-losses" if wickets >= 2 else "steady"
        if target is not None and legal and balls == checkpoint and runs < target and wickets < 10:
            rate = (target - runs) / (10 if odi else 3)
            low, high = (6, 8) if odi else (8, 12)
            pressure = "low" if rate < low else "middle" if rate < high else "high"
            batting = "7–10" if wickets <= 3 else "4–6" if wickets <= 6 else "1–3"
            chase_group = f"chase.{pressure}.{batting}"
    if chase_group:
        runs += innings.get("penalty_runs", {}).get("post", 0)
        tally(counts, chase_group, int(runs >= target), 1)


def record_limited(season, match, odi):
    if odi:
        info = match["info"]
        overs = 50
        innings = [entry for entry in match["innings"] if not entry.get("super_over")]
        if (info["overs"] != overs or len(innings) != 2 or "method" in info["outcome"]
                or info["outcome"].get("result") == "no result"
                or innings[1].get("target", {}).get("overs") != overs):
            return
        first = innings[0]
        balls, _, _, wickets = map(sum, zip(*deliveries(first), strict=True)) if first.get("overs") else (0, 0, 0, 0)
        completed_overs = balls >= overs * 6 or (len(first["overs"]) == overs and first.get("miscounted_overs"))
        if not completed_overs and wickets + len(first.get("absent_hurt", [])) < 10:
            return
    else:
        innings = IPL["comparable_innings"](match)
        if innings is None:
            return
    first, second = innings
    target = second["target"]["runs"]
    low, high = (250, 300) if odi else (170, 200)
    group = "low" if target < low else "middle" if target < high else "high"
    limited_observations(season.setdefault("first", {}), first, odi)
    limited_observations(season.setdefault(group, {}), second, odi, target)


def record_red_ball(season, match, county):
    outcome = match["info"]["outcome"]
    if outcome.get("result") not in ("draw", "tie") and not ({"runs", "wickets", "innings"} & outcome.get("by", {}).keys()):
        return
    innings = [entry for entry in match["innings"] if entry.get("overs")]
    if not innings or (county and any(sum(ball[3] for ball in deliveries(frame)) > 10 for frame in innings)):
        return
    counts = season.setdefault("match", {})
    match_balls = 0
    scores = []
    for index, frame in enumerate(innings):
        if index == 3:
            target = 1 + sum(-runs if team == frame["team"] else runs for team, runs in scores)
            close = "close" if target <= 200 else "distant"
            time = "late" if (4 if county else 5) * 540 - match_balls <= 360 else "early"
            tally(counts, f"fourth.{close}.{time}.win", int(outcome.get("winner") == frame["team"]), 1)
            tally(counts, f"fourth.{close}.{time}.draw", int(outcome.get("result") == "draw"), 1)
        balls = wickets = 0
        runs = sum(frame.get("penalty_runs", {}).values())
        for legal, scored, _, lost in deliveries(frame):
            age = "first20" if balls < 120 else "next60" if balls < 480 else "past80"
            progress = "first90" if match_balls < 540 else "next180" if match_balls < 1620 else "past270"
            for phase in (f"age.{age}", f"progress.{progress}"):
                tally(counts, f"{phase}.runs", scored, legal)
                tally(counts, f"{phase}.wickets", lost, legal)
            if wickets >= 7:
                tally(counts, "tail.runs", scored, legal)
                tally(counts, "tail.wickets", lost, legal)
            balls += legal
            match_balls += legal
            wickets += lost
            runs += scored
        scores.append((frame["team"], runs))
        if index == 1:
            tally(counts, "lead", abs(scores[0][1] - runs), 1)


def extract(source, format, start, end):
    seasons = {}
    match_type = {"T20": "T20", "ODI": "ODI", "TEST": "Test", "FC": "MDM"}[format]
    with ZipFile(source) as archive:
        for name in sorted(archive.namelist()):
            if not name.endswith(".json"):
                continue
            match = json.loads(archive.read(name))
            info = match["info"]
            season_year = IPL["ipl_season"](info) if format == "T20" else info["dates"][0][:4]
            if not season_year.isdigit():
                continue
            year = int(season_year)
            if (not start <= year <= end or info["gender"] != "male"
                    or info["match_type"] != match_type or info["balls_per_over"] != 6):
                continue
            if format == "FC":
                event = info.get("event", {}).get("name", "")
                if year == 2020 or (event and "county championship" not in event.casefold()):
                    continue
            season = seasons.setdefault(str(year), {})
            if format in ("T20", "ODI"):
                record_limited(season, match, format == "ODI")
            else:
                record_red_ball(season, match, format == "FC")
    if not any(seasons.values()):
        raise ValueError(f"No {format} benchmarks found in {source}")
    return dict(sorted((year, values) for year, values in seasons.items() if values))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, help="Directory containing ipl.zip, odis_male.zip, cch.zip and tests_male.zip")
    parser.add_argument("--output", type=Path, default=Path(__file__).parents[1] / "src" / "realism-benchmark.json")
    args = parser.parse_args()
    formats = {format: extract(args.archives / f"{archive}.zip", format, start, end)
               for format, (archive, start, end) in FORMATS.items()}
    content = json.dumps(formats, separators=(",", ":"), ensure_ascii=False, sort_keys=True)
    version = hashlib.sha256(content.encode()).hexdigest()[:12]
    args.output.write_text(json.dumps({"version": version, "formats": formats},
                                     separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")

