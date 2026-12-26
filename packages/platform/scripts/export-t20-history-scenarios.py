#!/usr/bin/env python3
"""Export comparable regulation innings from the historical T20 SQLite dataset."""

import argparse
from collections import Counter
from contextlib import closing
import gzip
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory


def export_innings(db, frame, names):
    events = []
    batting_order = {}
    stumping_evidence = set()
    dismissal_events = {}

    for row in db.execute("""
        SELECT w.id, w.delivery_id, w.dismissal_kind, w.player_id, f.player_id AS fielder_id
        FROM deliveries AS d
        JOIN dismissals AS w ON w.delivery_id = d.id AND w.counts_as_wicket = 1
        LEFT JOIN dismissal_fielders AS f ON f.dismissal_id = w.id
        WHERE d.innings_id = ?
        ORDER BY d.delivery_no, w.id, f.position
    """, (frame["id"],)):
        dismissals = dismissal_events.setdefault(row["delivery_id"], {})
        detail = dismissals.setdefault(row["id"], {
            "kind": row["dismissal_kind"],
            "batter": names[(frame["batting_team"], row["player_id"])],
        })
        if row["fielder_id"]:
            detail.setdefault("fielders", []).append(names[(frame["bowling_team"], row["fielder_id"])])

    scores = Counter()
    for row in db.execute("SELECT * FROM deliveries WHERE innings_id = ? ORDER BY delivery_no", (frame["id"],)):
        batter = names[(frame["batting_team"], row["batter_id"])]
        non_striker = names[(frame["batting_team"], row["non_striker_id"])]
        bowler = names[(frame["bowling_team"], row["bowler_id"])]
        for player in (batter, non_striker):
            batting_order.setdefault(player, None)
        wickets = list(dismissal_events.get(row["id"], {}).values())
        for wicket in wickets:
            fielders = wicket.get("fielders", [])
            if len(fielders) == 1:
                wicket["fielder"] = fielders[0]
                if wicket["kind"] == "stumped":
                    stumping_evidence.add(fielders[0])
        event = {
            "batter": batter, "nonStriker": non_striker, "bowler": bowler,
            "legal": bool(row["legal"]), "batRuns": row["bat_runs"], "runs": row["total_runs"],
            "wide": row["wides"], "noBall": row["no_balls"], "byes": row["byes"], "legByes": row["leg_byes"],
            "nonBoundary": row["bat_runs"] in (4, 6) and not row["boundary"], "wickets": wickets,
        }
        if row["penalty_runs"]:
            event["penaltyRuns"] = row["penalty_runs"]
        if len(wickets) != row["wickets_lost"] or row["bat_runs"] + row["extras_runs"] != row["total_runs"]:
            raise ValueError(f"Inconsistent delivery {row['id']} in match {frame['match_id']}")
        scores["runs"] += row["total_runs"]
        scores["legalBalls"] += row["legal"]
        scores["wickets"] += len(wickets)
        events.append(event)

    if (scores["runs"] + frame["penalty_pre"] + frame["penalty_post"] != frame["total_runs"]
            or scores["wickets"] != frame["wickets"] or scores["legalBalls"] != frame["legal_balls"]):
        raise ValueError(f"Delivery totals differ from innings {frame['innings_no']} of {frame['match_id']}")
    innings = {
        "team": frame["batting_team"], "opposition": frame["bowling_team"],
        "runs": frame["total_runs"], "wickets": frame["wickets"], "target": frame["target_runs"],
        "battingOrder": list(batting_order),
        "keeper": next(iter(stumping_evidence)) if len(stumping_evidence) == 1 else None,
        "events": events,
    }
    if frame["penalty_pre"]:
        innings["prePenaltyRuns"] = frame["penalty_pre"]
    if frame["penalty_post"]:
        innings["postPenaltyRuns"] = frame["penalty_post"]
    return innings, scores["legalBalls"]


def export(db, cohort, from_year, to_year, output):
    counts = Counter()
    seasons = Counter()
    opener = gzip.open if output.suffix.lower() == ".gz" else open
    options = {"compresslevel": 6} if opener is gzip.open else {}
    with opener(output, "wt", encoding="utf-8", newline="\n", **options) as stream:
        stream.write("[\n")
        for match in db.execute("""
            SELECT id, match_year FROM matches
            WHERE cohort = ? AND comparable_20 = 1 AND match_year BETWEEN ? AND ?
            ORDER BY id
        """, (cohort, from_year, to_year)):
            names = {(row["team"], row["player_id"]): row["name"] for row in db.execute(
                "SELECT team, player_id, name FROM match_players WHERE match_id = ?", (match["id"],))}
            frames = db.execute("""
                SELECT * FROM innings WHERE match_id = ? AND is_super_over = 0 ORDER BY innings_no
            """, (match["id"],)).fetchall()
            if len(frames) != 2 or frames[1]["target_runs"] is None:
                raise ValueError(f"Missing regulation innings or chase target for {match['id']}")
            innings = []
            for frame in frames:
                normalized, legal_balls = export_innings(db, frame, names)
                innings.append(normalized)
                counts["events"] += len(normalized["events"])
                counts["legalBalls"] += legal_balls
            innings[0]["target"] = None
            chase_runs_needed = innings[1]["target"] - innings[1]["runs"]
            first_won = None if chase_runs_needed == 1 else chase_runs_needed > 1
            payload = {"matchId": match["id"], "season": str(match["match_year"]),
                       "firstWon": first_won, "innings": innings}
            if counts["matches"]:
                stream.write(",\n")
            stream.write(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
            counts["matches"] += 1
            counts["ties"] += first_won is None
            counts["chaseWins"] += first_won is False
            seasons[str(match["match_year"])] += 1
        stream.write("\n]\n")
    if not counts["matches"]:
        raise ValueError(f"No {cohort} comparable matches from {from_year} to {to_year}")
    return {**counts, "matchesPerSeason": dict(sorted(seasons.items()))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("cohort", choices=("IPL", "MT20I", "WT20I"))
    parser.add_argument("output", type=Path, help="Output .json or .json.gz match array")
    parser.add_argument("--from-year", type=int, default=2015)
    parser.add_argument("--to-year", type=int, default=2026)
    args = parser.parse_args()
    if args.from_year > args.to_year:
        parser.error("--from-year cannot be after --to-year")
    if not args.database.is_file():
        parser.error("SQLite dataset file does not exist")
    if not args.output.name.lower().endswith((".json", ".json.gz")) or args.output.resolve() == args.database.resolve():
        parser.error("Choose a distinct .json or .json.gz output path")
    with TemporaryDirectory(prefix=".t20-scenarios-", dir=args.output.parent) as folder:
        staging = Path(folder) / args.output.name
        with closing(sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            db.row_factory = sqlite3.Row
            summary = export(db, args.cohort, args.from_year, args.to_year, staging)
        staging.replace(args.output)
    print(json.dumps({"cohort": args.cohort, **summary, "output": str(args.output)}, indent=2))


if __name__ == "__main__":
    main()
