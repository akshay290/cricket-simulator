#!/usr/bin/env python3
"""Build the offline Creasecraft T20 scenario database from Cricsheet JSON ZIPs."""

import argparse
from collections import Counter, deque
from contextlib import closing
from datetime import date
from hashlib import file_digest
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
from zipfile import ZipFile


START = date(2015, 1, 1)
END = date(2026, 12, 31)
SOURCE_URLS = {
    "ipl": "https://cricsheet.org/downloads/ipl_json.zip",
    "t20i": "https://cricsheet.org/downloads/t20s_json.zip",
}
LICENSE_URL = "https://cricsheet.org/licensing/"
SCHEMA = Path(__file__).with_name("t20-history-schema.sql")
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "data" / "t20-history" / "t20-history-2015-2026.sqlite3"
NON_DISMISSALS = {"retired hurt", "retired not out"}
NON_BOWLER_WICKETS = NON_DISMISSALS | {"run out", "retired out", "obstructing the field", "timed out", "hit the ball twice"}
INSERT_WIDTHS = {"matches": 23, "players": 2, "match_players": 5, "innings": 15,
                 "deliveries": 42, "dismissals": 6, "dismissal_fielders": 4}
INSERT = {table: f"INSERT INTO {table} VALUES ({','.join('?' for _ in range(width))})"
          for table, width in INSERT_WIDTHS.items()}


def sha256(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def split_overs(overs):
    whole, _, part = str(overs).partition(".")
    return int(whole), int(part or 0)


def overs_to_balls(overs, balls_per_over):
    if overs is None:
        return None
    whole, part = split_overs(overs)
    return whole * balls_per_over + part


def is_legal(extras):
    return not (extras.get("wides") or extras.get("noballs"))


def comparison_exclusion(info, innings):
    """Apply the same regulation selection as the archived IPL benchmark."""
    outcome = info["outcome"]
    if outcome.get("result") == "no result":
        return "noResult"
    if "method" in outcome:
        return "adjustedMethod"
    if info["overs"] != 20 or info["balls_per_over"] != 6:
        return "outsideRegulationT20"
    frames = [frame for frame in innings if not frame.get("super_over")]
    if len(frames) != 2 or any(frame.get("forfeited") for frame in frames):
        return "missingRegulationInnings"
    if frames[1].get("target", {}).get("overs") != 20:
        return "nonRegulationTarget"
    first = frames[0]
    deliveries = [ball for over in first.get("overs", []) for ball in over["deliveries"]]
    legal = sum(is_legal(ball.get("extras", {})) for ball in deliveries)
    wickets = sum(wicket["kind"] not in NON_DISMISSALS
                  for ball in deliveries for wicket in ball.get("wickets", []))
    if legal < 120 and wickets + len(first.get("absent_hurt", [])) < 10:
        return "unfinishedFirstInnings"
    return None


def cohort_for(source, info):
    if info["match_type"] != "T20":
        raise ValueError(f"Unexpected match type {info['match_type']}")
    if source == "ipl" and info.get("event", {}).get("name") == "Indian Premier League":
        return "IPL"
    if source == "t20i" and info.get("team_type") == "international":
        return {"male": "MT20I", "female": "WT20I"}[info["gender"]]
    raise ValueError(f"Unexpected match in {source} source")


def phase_at(super_over, standard_quota, powerplays, over, ball_label, legal_before):
    if super_over:
        return None, None
    coordinate = split_overs(ball_label) if ball_label else (over, legal_before % 6 + 1)
    if any(first <= coordinate <= last for first, last in powerplays):
        return "powerplay", "recorded"
    if standard_quota:
        if not powerplays and legal_before < 36:
            return "powerplay", "standard"
        return ("middle" if legal_before < 90 else "death"), "standard"
    return None, None


def write_innings(db, keys, match_id, index, info, frame, teams, player):
    keys["innings"] += 1
    innings_id = keys["innings"]
    batting_team = frame["team"]
    bowling_team, = (team for team in teams if team != batting_team)
    super_over = bool(frame.get("super_over"))
    balls_per_over = info["balls_per_over"]
    target = frame.get("target", {})
    target_runs = target.get("runs")
    if super_over:
        quota = overs_to_balls(target.get("overs", 1), balls_per_over)
    elif "overs" in target:
        quota = overs_to_balls(target["overs"], balls_per_over)
    elif "method" in info["outcome"]:
        quota = None
    else:
        quota = overs_to_balls(info["overs"], balls_per_over)
    standard_quota = quota == 120 and balls_per_over == 6
    powerplays = [(split_overs(period["from"]), split_overs(period["to"]))
                  for period in frame.get("powerplays", []) if period["type"] == "mandatory"]
    penalty = frame.get("penalty_runs", {})
    pre, post = penalty.get("pre", 0), penalty.get("post", 0)
    balls = wickets = partnership_start_balls = 0
    runs = partnership_start_runs = pre
    pair = None
    last_wicket = None
    recent_wickets = deque()
    recent_runs = deque()
    rolling_runs = 0
    batter_balls, batting_runs = Counter(), Counter()
    bowler_balls, bowler_runs, bowler_wickets = Counter(), Counter(), Counter()
    batting_positions = {}
    free_hit = False
    deliveries, dismissals, fielders = [], [], []

    for over in frame.get("overs", []):
        over_no = over["over"]
        for ball in over["deliveries"]:
            keys["deliveries"] += 1
            delivery_id = keys["deliveries"]
            batter = player(ball["batter"], batting_team)
            non_striker = player(ball["non_striker"], batting_team)
            bowler = player(ball["bowler"], bowling_team)
            for batting_player in (batter, non_striker):
                batting_positions.setdefault(batting_player, len(batting_positions) + 1)
            observed_pair = frozenset((batter, non_striker))
            if pair != observed_pair:
                pair = observed_pair
                partnership_start_balls, partnership_start_runs = balls, runs
            while recent_wickets and balls - recent_wickets[0][0] >= 12:
                recent_wickets.popleft()
            while recent_runs and balls - recent_runs[0][0] >= 6:
                rolling_runs -= recent_runs.popleft()[1]

            extras = ball.get("extras", {})
            scoring = ball["runs"]
            legal = is_legal(extras)
            wide, no_ball = extras.get("wides", 0), extras.get("noballs", 0)
            bye, leg_bye, penalty_runs = (extras.get(key, 0) for key in ("byes", "legbyes", "penalty"))
            bat_runs, total = scoring["batter"], scoring["total"]
            boundary = bat_runs in (4, 6) and not scoring.get("non_boundary")
            lost = credited = 0
            for dismissal in ball.get("wickets", []):
                keys["dismissals"] += 1
                dismissal_id = keys["dismissals"]
                kind = dismissal["kind"]
                wicket = kind not in NON_DISMISSALS
                bowler_credited = kind not in NON_BOWLER_WICKETS
                lost += wicket
                credited += bowler_credited
                dismissals.append((dismissal_id, delivery_id, player(dismissal["player_out"], batting_team),
                                   kind, wicket, bowler_credited))
                # Caught and bowled implicitly identifies its fielder even if the source omits the list.
                recorded = dismissal.get("fielders", [])
                if kind == "caught and bowled" and not recorded:
                    recorded = [{"name": ball["bowler"]}]
                for position, fielder in enumerate(recorded, start=1):
                    name = fielder.get("name")
                    fielders.append((dismissal_id, player(name, bowling_team) if name else None,
                                     position, bool(fielder.get("substitute"))))

            label = ball.get("actual_delivery")
            phase, phase_source = phase_at(super_over, standard_quota, powerplays, over_no, label, balls)
            remaining = None if quota is None else max(0, quota - balls)
            rate = max(0, target_runs - runs) * balls_per_over / remaining if target_runs and remaining else None
            deliveries.append((
                delivery_id, innings_id, len(deliveries) + 1, over_no, label, phase, phase_source, legal,
                balls, remaining, runs, wickets, target_runs, rate, batter, non_striker, bowler,
                batting_positions[batter], batting_positions[non_striker], batter_balls[batter], batter_balls[non_striker],
                batting_runs[batter], bowler_balls[bowler], bowler_runs[bowler], bowler_wickets[bowler],
                runs - partnership_start_runs, balls - partnership_start_balls,
                None if last_wicket is None else balls - last_wicket,
                sum(count for at, count in recent_wickets if balls - at < 6),
                sum(count for _, count in recent_wickets), rolling_runs, free_hit,
                bat_runs, total, scoring["extras"], wide, no_ball, bye, leg_bye, penalty_runs, boundary, lost,
            ))

            recent_runs.append((balls + 1, total))
            rolling_runs += total
            balls += legal
            runs += total
            batting_runs[batter] += bat_runs
            batter_balls[batter] += bool(legal or (no_ball and bat_runs))
            bowler_balls[bowler] += legal
            bowler_runs[bowler] += total - bye - leg_bye - penalty_runs
            bowler_wickets[bowler] += credited
            if lost:
                wickets += lost
                last_wicket = balls
                recent_wickets.append((balls, lost))
                pair = None
            if legal:
                free_hit = False
            elif no_ball:
                free_hit = True

    db.execute(INSERT["innings"], (innings_id, match_id, index, batting_team, bowling_team, super_over,
                                  quota, target_runs, runs + post, wickets, balls, pre, post,
                                  len(frame.get("absent_hurt", [])), bool(frame.get("forfeited"))))
    db.executemany(INSERT["deliveries"], deliveries)
    db.executemany(INSERT["dismissals"], dismissals)
    db.executemany(INSERT["dismissal_fielders"], fielders)


def write_match(db, keys, source, match_id, match, match_date):
    info = match["info"]
    meta = match["meta"]
    frames = match.get("innings", [])
    cohort = cohort_for(source, info)
    outcome = info["outcome"]
    toss = info.get("toss", {})
    teams = info["teams"]
    exclusion = comparison_exclusion(info, frames)
    result = outcome.get("result", "winner" if "winner" in outcome else "unknown")
    db.execute(INSERT["matches"], (
        match_id, cohort, match_date.year, match_date.isoformat(), str(info["season"]),
        info.get("event", {}).get("name"), info.get("venue"), info.get("city"), info["gender"],
        *teams, toss.get("winner"), toss.get("decision"), outcome.get("winner"), result, outcome.get("method"),
        info["overs"], info["balls_per_over"], exclusion is None, exclusion, source,
        meta.get("revision"), meta.get("data_version"),
    ))
    registry = info.get("registry", {}).get("people", {})
    known = {}
    rosters = {}

    def player(name, team, listed=False):
        identity = registry.get(name) or f"unregistered:{match_id}:{name}"
        if identity not in known:
            known[identity] = name
            db.execute(INSERT["players"].replace("INSERT", "INSERT OR IGNORE", 1), (identity, name))
        rosters.setdefault((team, identity), (match_id, team, identity, name, listed))
        return identity

    for team, names in info.get("players", {}).items():
        for name in names:
            player(name, team, listed=True)
    for index, frame in enumerate(frames, start=1):
        write_innings(db, keys, match_id, index, info, frame, teams, player)
    db.executemany(INSERT["match_players"], rosters.values())


def ingest(db, keys, source, path):
    with ZipFile(path) as archive:
        members = sorted(name for name in archive.namelist() if re.fullmatch(r"[0-9]+\.json", name))
        if not members or len(members) != len(set(members)):
            raise ValueError(f"No unique Cricsheet match members found in {path}")
        license_text = archive.read("LICENSE.txt").decode("utf-8")
        if "ODC Attribution License (ODC-By)" not in license_text:
            raise ValueError(f"Expected the Cricsheet ODC-By licence in {path}")
        selected = 0
        for name in members:
            try:
                match = json.loads(archive.read(name))
                match_date = date.fromisoformat(match["info"]["dates"][0])
                if START <= match_date <= END:
                    write_match(db, keys, source, Path(name).stem, match, match_date)
                    selected += 1
            except Exception as error:
                raise ValueError(f"Could not import {name} from {path.name}: {error}") from error
    return {"file": path.name, "url": SOURCE_URLS[source], "sha256": sha256(path),
            "recordsInSource": len(members), "includedMatches": selected}


def validate(db):
    if db.execute("PRAGMA quick_check").fetchone()[0] != "ok" or db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("Database integrity or foreign-key check failed")
    failures = db.execute("""
        SELECT i.id FROM innings i LEFT JOIN deliveries d ON d.innings_id = i.id
        GROUP BY i.id HAVING i.total_runs <> COALESCE(SUM(d.total_runs), 0) + i.penalty_pre + i.penalty_post
         OR i.legal_balls <> COALESCE(SUM(d.legal), 0) OR i.wickets <> COALESCE(SUM(d.wickets_lost), 0)
    """).fetchmany(1)
    if failures:
        raise ValueError(f"Innings totals failed reconciliation: {failures}")
    failures = db.execute("""
        SELECT d.id FROM deliveries d LEFT JOIN dismissals w ON w.delivery_id = d.id
        GROUP BY d.id HAVING d.wickets_lost <> COALESCE(SUM(w.counts_as_wicket), 0)
    """).fetchmany(1)
    if failures:
        raise ValueError(f"Dismissal records failed reconciliation: {failures}")
    coverage = {}
    for cohort, year, matches in db.execute("SELECT cohort, match_year, COUNT(*) FROM matches GROUP BY cohort, match_year"):
        coverage.setdefault(cohort, {})[year] = matches
    years = set(range(START.year, END.year + 1))
    if set(coverage) != {"IPL", "MT20I", "WT20I"} or any(set(by_year) != years for by_year in coverage.values()):
        raise ValueError(f"Archive coverage is missing a requested cohort or year: {coverage}")


def manifest_for(db, sources):
    db.row_factory = sqlite3.Row
    def rows(sql):
        return [dict(row) for row in db.execute(sql)]

    return {
        "schemaVersion": 1,
        "selection": {"firstMatchDate": START.isoformat(), "lastMatchDate": END.isoformat(),
                      "coverage": "All matching IPL and official men's and women's T20I records in the provided Cricsheet archives."},
        "attribution": {"provider": "Cricsheet", "downloadPage": "https://cricsheet.org/downloads/",
                        "license": "Open Data Commons Attribution License v1.0", "licenseUrl": LICENSE_URL},
        "sources": sources,
        "counts": {name: db.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0] for name in INSERT},
        "cohorts": rows("""
            SELECT cohort, COUNT(*) AS matches, SUM(comparable_20) AS comparable_matches,
                   MIN(match_date) AS first_match, MAX(match_date) AS last_match
            FROM matches GROUP BY cohort
        """),
        "seasons": rows("""
            SELECT cohort, match_year, COUNT(*) AS matches, SUM(comparable_20) AS comparable_matches,
                   MIN(match_date) AS first_match, MAX(match_date) AS last_match
            FROM matches GROUP BY cohort, match_year
        """),
        "deliveriesByCohort": rows("""
            SELECT cohort, COUNT(*) AS delivery_events, SUM(legal) AS legal_balls,
                   SUM(is_super_over) AS super_over_delivery_events
            FROM v_delivery_situations GROUP BY cohort
        """),
        "exclusions": rows("""
            SELECT cohort, comparison_exclusion AS reason, COUNT(*) AS matches
            FROM matches WHERE comparison_exclusion IS NOT NULL GROUP BY cohort, comparison_exclusion
        """),
    }


def build(ipl, t20i, output):
    schema, indexes = SCHEMA.read_text(encoding="utf-8").split("-- Build indexes after import", 1)
    output.parent.mkdir(parents=True, exist_ok=True)
    manifest_path = output.with_suffix(".manifest.json")
    with TemporaryDirectory(prefix=".build-", dir=output.parent) as folder:
        staged = Path(folder) / output.name
        with closing(sqlite3.connect(staged)) as db, db:
            # A failed build discards the entire staging file. The published database stays readable.
            db.execute("PRAGMA journal_mode = OFF")
            db.execute("PRAGMA synchronous = OFF")
            db.execute("PRAGMA foreign_keys = ON")
            db.executescript(schema)
            keys = Counter()
            sources = {"ipl": ingest(db, keys, "ipl", ipl), "t20i": ingest(db, keys, "t20i", t20i)}
            db.executescript(indexes)
            db.execute("ANALYZE")
            validate(db)
            manifest = manifest_for(db, sources)
        manifest["database"] = {"file": output.name, "bytes": staged.stat().st_size, "sha256": sha256(staged)}
        manifest_stage = Path(folder) / manifest_path.name
        manifest_stage.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        staged.replace(output)
        manifest_stage.replace(manifest_path)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ipl", type=Path, required=True, help="Cricsheet ipl_json.zip")
    parser.add_argument("--t20i", type=Path, required=True, help="Cricsheet t20s_json.zip (men and women combined)")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    if args.output.suffix != ".sqlite3" or args.output.resolve() in (args.ipl.resolve(), args.t20i.resolve()):
        parser.error("Choose a distinct output path ending in .sqlite3")
    result = build(args.ipl, args.t20i, args.output)
    print(f"Wrote {result['counts']['matches']:,} match records and {result['counts']['deliveries']:,} delivery events to {args.output}.")
    for item in result["cohorts"]:
        print(f"{item['cohort']}: {item['matches']:,} matches, {item['comparable_matches']:,} standard comparisons; "
              f"{item['first_match']} to {item['last_match']}")


if __name__ == "__main__":
    main()
