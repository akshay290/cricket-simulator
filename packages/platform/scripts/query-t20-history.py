"""Read the historical T20 SQLite dataset from the command line."""

import argparse
import csv
import json
import re
import sqlite3
import sys
from contextlib import closing
from pathlib import Path


DELIVERIES = {"batter", "bowler", "fielding", "recovery", "deliveries"}
PRESETS = ("coverage", "team", "powerplay-win", "batter", "bowler", "fielding", "recovery", "chase", "deliveries", "innings")
CONDITIONS = (
    "balls_before", "balls_remaining", "runs_before", "wickets_before", "target_runs", "required_rate",
    "batter_balls_before", "batter_position", "bowler_balls_before", "partnership_runs_before",
    "partnership_balls_before", "balls_since_wicket", "recent_wickets_6",
    "non_striker_balls_before", "batter_runs_before", "bowler_runs_before", "bowler_wickets_before",
    "recent_wickets_12", "recent_runs_6", "free_hit",
)
GROUPS = (
    "match_year", "innings_no", "phase", "batting_team", "bowling_team", "batter_id", "bowler_id", "batter_position",
    "wickets_before", "recent_wickets_6", "is_super_over",
)
DELIVERY_GROUPS = {"phase", "batter_id", "bowler_id", "batter_position", "wickets_before", "recent_wickets_6"}
DELIVERY_METRICS = """
    COUNT(DISTINCT v.match_id) AS n_matches,
    COUNT(*) AS n_attempted_deliveries,
    SUM(v.legal) AS n_legal_balls
"""
RUN_RATE = """
    SUM(v.total_runs) AS runs, SUM(v.wickets_lost) AS wickets_lost,
    ROUND(6.0 * SUM(v.total_runs) / NULLIF(SUM(v.legal), 0), 3) AS runs_per_over
"""
METRICS = {
    "coverage": """
        COUNT(*) AS n_matches,
        SUM(v.comparable_20) AS n_comparable_matches,
        SUM(CASE WHEN i.match_id IS NULL THEN 1 ELSE 0 END) AS n_matches_without_innings,
        COALESCE(SUM(i.n_innings), 0) AS n_innings,
        COALESCE(SUM(i.n_super_overs), 0) AS n_super_over_innings,
        COALESCE(SUM(i.n_legal_balls), 0) AS n_legal_balls
    """,
    "team": """
        COUNT(DISTINCT v.match_id) AS n_matches, COUNT(*) AS n_innings,
        ROUND(AVG(v.total_runs), 3) AS average_score, ROUND(AVG(v.wickets), 3) AS average_wickets,
        SUM(CASE WHEN v.wickets >= 8 THEN 1 ELSE 0 END) AS innings_losing_8_plus,
        SUM(CASE WHEN v.wickets = 10 THEN 1 ELSE 0 END) AS all_outs
    """,
    "powerplay-win": """
        COUNT(*) AS n_matches,
        SUM(CASE WHEN v.total_runs != chase.total_runs THEN 1 ELSE 0 END) AS n_decided_matches,
        SUM(CASE WHEN v.total_runs = chase.total_runs THEN 1 ELSE 0 END) AS n_regulation_ties,
        SUM(CASE WHEN v.total_runs > chase.total_runs THEN 1 ELSE 0 END) AS batting_first_wins,
        ROUND(100.0 * SUM(CASE WHEN v.total_runs > chase.total_runs THEN 1 ELSE 0 END)
            / NULLIF(SUM(CASE WHEN v.total_runs != chase.total_runs THEN 1 ELSE 0 END), 0), 3) AS batting_first_win_pct
    """,
    "batter": DELIVERY_METRICS + "," + """
        SUM(CASE WHEN v.legal = 1 OR v.bat_runs > 0 THEN 1 ELSE 0 END) AS n_balls_faced,
        SUM(v.bat_runs) AS bat_runs, SUM(CASE WHEN v.legal = 1 THEN v.boundary ELSE 0 END) AS legal_boundaries,
        ROUND(100.0 * SUM(v.bat_runs) / NULLIF(SUM(CASE WHEN v.legal = 1 OR v.bat_runs > 0 THEN 1 ELSE 0 END), 0), 3)
            AS batting_strike_rate,
        ROUND(100.0 * SUM(CASE WHEN v.legal = 1 THEN v.boundary ELSE 0 END) / NULLIF(SUM(v.legal), 0), 3)
            AS boundary_pct_legal_balls
    """,
    "bowler": DELIVERY_METRICS + "," + """
        SUM(CASE WHEN v.legal = 1 AND v.bowler_balls_before < 6 THEN 1 ELSE 0 END) AS legal_balls_from_new_bowler,
        SUM(CASE WHEN v.legal = 1 THEN COALESCE(d.bowler_wickets, 0) ELSE 0 END) AS bowler_wickets_on_legal_balls,
        SUM(CASE WHEN v.wides > 0 THEN 1 ELSE 0 END) AS wides,
        SUM(CASE WHEN v.no_balls > 0 THEN 1 ELSE 0 END) AS no_balls,
        ROUND(100.0 * SUM(CASE WHEN v.legal = 1 AND v.bowler_balls_before < 6 THEN 1 ELSE 0 END)
            / NULLIF(SUM(v.legal), 0), 3) AS new_bowler_pct_legal_balls,
        ROUND(100.0 * SUM(CASE WHEN v.legal = 1 THEN COALESCE(d.bowler_wickets, 0) ELSE 0 END)
            / NULLIF(SUM(v.legal), 0), 3) AS wickets_per_100_legal_balls
    """,
    "fielding": DELIVERY_METRICS + "," + """
        SUM(v.wickets_lost) AS n_dismissals,
        SUM(COALESCE(d.catches, 0)) AS catches, SUM(COALESCE(d.run_outs, 0)) AS run_outs,
        SUM(COALESCE(d.stumpings, 0)) AS stumpings, SUM(v.byes) AS byes, SUM(v.leg_byes) AS leg_byes,
        ROUND(100.0 * SUM(COALESCE(d.catches, 0)) / NULLIF(SUM(v.wickets_lost), 0), 3) AS caught_pct_of_dismissals,
        ROUND(100.0 * SUM(COALESCE(d.run_outs, 0)) / COUNT(*), 3) AS run_outs_per_100_attempts,
        ROUND(100.0 * SUM(COALESCE(d.stumpings, 0)) / COUNT(*), 3) AS stumpings_per_100_attempts
    """,
    "recovery": DELIVERY_METRICS + "," + RUN_RATE,
    "chase": """
        COUNT(DISTINCT v.match_id) AS n_matches,
        COUNT(v.winner) AS n_with_recorded_winner,
        SUM(CASE WHEN v.total_runs >= v.target_runs THEN 1 ELSE 0 END) AS targets_reached,
        SUM(CASE WHEN v.winner = v.batting_team THEN 1 ELSE 0 END) AS recorded_chase_wins,
        ROUND(100.0 * SUM(CASE WHEN v.winner = v.batting_team THEN 1 ELSE 0 END) / NULLIF(COUNT(v.winner), 0), 3)
            AS chase_win_pct_when_winner_recorded
    """,
}
DISMISSAL_JOIN = """
    LEFT JOIN (
        SELECT delivery_id,
            SUM(bowler_credited) AS bowler_wickets,
            SUM(CASE WHEN dismissal_kind IN ('caught','caught and bowled') THEN 1 ELSE 0 END) AS catches,
            SUM(CASE WHEN dismissal_kind = 'run out' THEN 1 ELSE 0 END) AS run_outs,
            SUM(CASE WHEN dismissal_kind = 'stumped' THEN 1 ELSE 0 END) AS stumpings
        FROM dismissals WHERE counts_as_wicket = 1 GROUP BY delivery_id
    ) AS d ON d.delivery_id = v.id
"""
POWERPLAY_JOIN = """
    JOIN (
        SELECT d.innings_id,
            CASE WHEN SUM(d.total_runs) < 40 THEN 'under 40' WHEN SUM(d.total_runs) < 50 THEN '40-49'
                WHEN SUM(d.total_runs) < 60 THEN '50-59' ELSE '60+' END AS powerplay_runs,
            CASE WHEN SUM(d.wickets_lost) = 0 THEN '0' WHEN SUM(d.wickets_lost) = 1 THEN '1' ELSE '2+' END
                AS powerplay_wickets
        FROM deliveries AS d
        JOIN innings AS i ON i.id = d.innings_id AND i.innings_no = 1 AND i.is_super_over = 0
        WHERE d.balls_before < 36 GROUP BY d.innings_id HAVING SUM(d.legal) = 36
    ) AS pp ON pp.innings_id = v.id
    JOIN innings AS chase ON chase.match_id = v.match_id AND chase.innings_no = 2 AND chase.is_super_over = 0
"""


def condition(text):
    match = re.fullmatch(r"\s*([a-z_0-9]+)\s*(<=|>=|!=|=|<|>)\s*(-?\d+(?:\.\d+)?)\s*", text)
    if not match or match[1] not in CONDITIONS:
        raise argparse.ArgumentTypeError("use a supported expression, for example 'required_rate>=12'")
    field, operator, value = match.groups()
    return field, operator, float(value) if "." in value else int(value)


def create_parser():
    parser = argparse.ArgumentParser(description=__doc__, epilog="Pre-delivery condition fields: " + ", ".join(CONDITIONS))
    parser.add_argument("database", type=Path)
    parser.add_argument("preset", choices=PRESETS)
    parser.add_argument("--cohort", action="append", choices=("IPL", "MT20I", "WT20I"), help="Repeat to select multiple groups")
    parser.add_argument("--from-year", type=int, default=2015)
    parser.add_argument("--to-year", type=int, default=2026)
    parser.add_argument("--scope", choices=("comparable", "regulation", "all"), default="comparable",
                        help="Comparable 20-over regulation is the default. All also includes Super Overs.")
    parser.add_argument("--side", choices=("first", "chase"))
    parser.add_argument("--phase", choices=("powerplay", "middle", "death"))
    parser.add_argument("--batting-team")
    parser.add_argument("--bowling-team")
    parser.add_argument("--batter-id")
    parser.add_argument("--bowler-id")
    parser.add_argument("--condition", action="append", type=condition, default=[], help="Repeat to combine filters with AND")
    parser.add_argument("--group-by", action="append", choices=GROUPS, help="Repeat to group summary rows. Cohort is always included.")
    parser.add_argument("--limit", type=int, help="Limit returned rows (raw presets default to 100)")
    parser.add_argument("--format", choices=("csv", "json"), default="csv")
    return parser


def query(args, parser):
    is_delivery = args.preset in DELIVERIES
    is_raw = args.preset in {"deliveries", "innings"}
    if args.from_year > args.to_year:
        parser.error("--from-year must be at most --to-year")
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    if not is_delivery and (args.phase or args.batter_id or args.bowler_id):
        parser.error("--phase, --batter-id and --bowler-id require a delivery-based preset")
    if not is_delivery and any(field != "target_runs" for field, _, _ in args.condition):
        parser.error("only target_runs conditions apply to innings-based presets")
    if args.preset == "chase" and args.side == "first":
        parser.error("the chase preset requires the chasing innings")
    if args.preset == "powerplay-win" and (args.side == "chase" or args.scope != "comparable" or args.condition):
        parser.error("powerplay-win uses the first six completed overs of the first innings in comparable matches")
    if args.preset == "coverage" and (
        args.side or args.batting_team or args.bowling_team or args.condition or set(args.group_by or ()) - {"match_year"}
    ):
        parser.error("coverage accepts cohort, year, scope, and match_year grouping; use team or delivery presets for other filters")
    if is_raw and args.group_by:
        parser.error("--group-by applies to summary presets")
    groups = args.group_by
    if groups is None:
        groups = {"team": ["innings_no"], "coverage": ["match_year"], "chase": [], "innings": [], "deliveries": []}.get(
            args.preset, ["innings_no", "phase"])
        if args.preset == "powerplay-win":
            groups = []
    if not is_delivery and DELIVERY_GROUPS.intersection(groups):
        parser.error("delivery-field grouping requires a delivery-based preset")
    groups = ["v." + field for field in dict.fromkeys(["cohort", *groups])]
    if args.preset == "powerplay-win":
        groups += ["pp.powerplay_runs", "pp.powerplay_wickets"]

    filters = ["v.match_year BETWEEN ? AND ?"]
    values = [args.from_year, args.to_year]
    if args.cohort:
        filters.append("v.cohort IN (" + ",".join("?" for _ in args.cohort) + ")")
        values.extend(args.cohort)
    if args.scope != "all" and args.preset != "coverage":
        filters.append("v.is_super_over = 0")
    if args.scope == "comparable":
        filters.append("v.comparable_20 = 1")
    if args.preset == "chase":
        filters.extend(["v.innings_no = 2", "v.is_super_over = 0", "v.target_runs IS NOT NULL"])
    elif args.preset == "powerplay-win":
        filters.append("v.innings_no = 1")
    elif args.side:
        filters.extend(["v.innings_no = ?", "v.is_super_over = 0"])
        values.append(1 if args.side == "first" else 2)
    for field in ("phase", "batting_team", "bowling_team", "batter_id", "bowler_id"):
        value = getattr(args, field)
        if value is not None:
            filters.append("v." + field + " = ?")
            values.append(value)
    for field, operator, value in args.condition:
        filters.append(f"v.{field} {operator} ?")
        values.append(value)

    table = "v_delivery_situations" if is_delivery else "v_innings_situations"
    columns = "v.*" if is_raw else ", ".join(groups) + ", " + METRICS[args.preset]
    join = DISMISSAL_JOIN if args.preset in {"bowler", "fielding"} else ""
    if args.preset == "powerplay-win":
        join = POWERPLAY_JOIN
    if args.preset == "coverage":
        table = "matches"
        join = """
            LEFT JOIN (
                SELECT match_id, COUNT(*) AS n_innings, SUM(is_super_over) AS n_super_overs,
                    SUM(legal_balls) AS n_legal_balls
                FROM v_innings_situations
        """ + ("WHERE is_super_over = 0" if args.scope != "all" else "") + """
                GROUP BY match_id
            ) AS i ON i.match_id = v.id
        """
    sql = f"SELECT {columns} FROM {table} AS v {join} WHERE " + " AND ".join(filters)
    if is_raw:
        sql += " ORDER BY v.match_year, v.match_id, v.innings_no, v.id"
    else:
        group_by = ", ".join(groups)
        sql += f" GROUP BY {group_by} ORDER BY {group_by}"
    limit = args.limit if args.limit is not None else 100 if is_raw else None
    if limit is not None:
        sql += " LIMIT ?"
        values.append(limit)
    return sql, values


def main():
    parser = create_parser()
    args = parser.parse_args()
    sql, values = query(args, parser)
    if not args.database.is_file():
        parser.error("SQLite dataset file does not exist: " + str(args.database))
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        with closing(sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True)) as database:
            cursor = database.execute(sql, values)
            fields = [column[0] for column in cursor.description]
            if args.format == "json":
                json.dump([dict(zip(fields, row)) for row in cursor], sys.stdout, ensure_ascii=True, indent=2)
                print()
            else:
                writer = csv.writer(sys.stdout, lineterminator="\n")
                writer.writerow(fields)
                writer.writerows(cursor)
    except sqlite3.Error as exc:
        parser.exit(1, f"Dataset query failed: {exc}\n")


if __name__ == "__main__":
    main()
