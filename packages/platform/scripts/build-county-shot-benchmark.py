"""Summarize County Championship deliveries from Himanish Ganjoo's published mixed-format CSV."""

import argparse
import csv
import io
import json
from collections import Counter
from itertools import groupby
from pathlib import Path


SHOT_FAMILIES = {
    "defence": {"defending", "fended"},
    "push": {"working", "pushing", "flick", "dropped"},
    "drive": {"driving"},
    "cut": {"cutting", "late cut", "steer"},
    "pull": {"pulling", "hooking"},
    "glance": {"glancing"},
    "sweep": {"sweeping", "reverse sweeping", "slog sweeping"},
    "loft": {"slog", "scoop", "switch hit"},
    "leave": {"leave", "shoulders arms"},
}
SHOTS = {shot: family for family, shots in SHOT_FAMILIES.items() for shot in shots}
DIRECTIONS = {
    "third man": "third", "point": "point", "gully": "point", "cover": "cover",
    "mid off": "midOff", "long off": "midOff", "back to bowler": "straight",
    "mid on": "midOn", "long on": "midOn", "mid wicket": "midwicket",
    "square leg": "squareLeg", "short leg": "squareLeg", "fine leg": "fineLeg", "slip": "behind",
}


def fixtures(path, header):
    if header is None:
        with path.open(encoding="utf-8-sig", newline="") as raw:
            for key, rows in groupby(csv.DictReader(raw), key=lambda row: row["fixtureId"]):
                yield key, list(rows)
        return
    data = path.read_bytes()
    interior = data[data.find(b"\n") + 1:data.rfind(b"\n")].decode("utf-8", errors="replace")
    rows = csv.DictReader(io.StringIO(header + "\n" + interior))
    groups = [(key, list(group)) for key, group in groupby(rows, key=lambda row: row["fixtureId"])]
    yield from groups[1:-1]  # Exclude the two fixtures cut by the range boundaries.


def summarize(paths, header):
    seen = set()
    seasons, shots, directions = Counter(), Counter(), Counter()
    faced = classified = controlled = 0
    for path in paths:
        for key, balls in fixtures(path, header):
            meta = balls[0]
            if not key or key in seen or meta["format"] != "First Class Domestic":
                continue
            if "county championship" not in meta["competition"].lower():
                continue
            seen.add(key)
            seasons[meta["year"]] += 1
            for ball in balls:
                if ball["ballfaced"] != "1":
                    continue
                faced += 1
                control = ball["control"].strip()
                shot = "miss" if control == "miss" else SHOTS.get(ball["shot"].strip())
                if shot is None or control == "hit pad":
                    continue
                shots[shot] += 1
                if shot != "leave" and ball["ctrl"] in ("0", "1"):
                    classified += 1
                    controlled += int(ball["ctrl"])
                runs = ball["runs_scored"]
                if runs and float(runs) > 0 and (direction := DIRECTIONS.get(ball["area"].strip())):
                    directions[direction] += 1
    if not seen:
        raise ValueError("No complete County Championship fixtures were found in the supplied CSV data.")
    return {
        "sourceUrl": "https://himanishganjoo.com/cricket-data/",
        "coverage": "sample" if header is not None else "supplied file",
        "seasons": dict(seasons),
        "batterBalls": faced,
        "batting": {
            "shots": dict(shots),
            "directions": dict(directions),
            "classifiedControl": classified,
            "controlled": controlled,
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", nargs="+", type=Path)
    parser.add_argument("--range-header", type=Path, help="Column header if inputs are partial byte ranges")
    parser.add_argument("--output", type=Path, default=Path(__file__).parents[1] / "src" / "county-shot-benchmark.json")
    args = parser.parse_args()
    header = args.range_header.read_text(encoding="utf-8-sig").splitlines()[0] if args.range_header else None
    args.output.write_text(json.dumps(summarize(args.csv, header), indent=2, sort_keys=True) + "\n", encoding="utf-8")
