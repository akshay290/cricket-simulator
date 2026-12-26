"""Extract pre-delivery IPL rows for the clean-legal next-ball model.

The match population is shared with build-t20-situation-benchmark.py. Every
recorded delivery advances the pre-delivery state, even when its outcome is
reserved for the existing simulator. The early-wicket windows count legal
balls since the most recent team wicket (the following ball has age zero).

The clean outcome classes describe bat runs on legal standard deliveries and
single scoreless bowler-credited wickets. Wides, no-balls, legal extras, free
hits, scoring or multiple-wicket deliveries, run-outs, other atypical
dismissals, and rarer running outcomes stay with the cricket rules. Batting positions
proxy the order each player is first observed at the crease, assigning the
striker first if two new names first appear on the same delivery.
"""

import argparse
import csv
import gzip
import hashlib
import json
import runpy
from collections import Counter, deque
from pathlib import Path
from zipfile import ZipFile


DEVELOPMENT_SEASONS = tuple(range(2020, 2026))
HOLDOUT_SEASONS = (2026,)
OUTCOMES = ("0", "1", "2", "3", "4", "6", "W")
BOWLER_WICKETS = {"caught", "caught and bowled", "bowled", "lbw", "stumped"}
FIELDS = (
    "rowId", "matchId", "season", "split", "inningsIndex", "deliveryIndex",
    "phase", "balls", "runs", "wickets", "ballsRemaining", "target",
    "strikerBalls", "nonStrikerBalls", "partnershipBalls", "partnershipRuns",
    "ballsSinceWicket", "recentWickets6", "recentWickets12", "outcome",
    "recentWicketWeight", "strikerPosition", "nonStrikerPosition",
)
COUNTS = (
    "matches", "innings", "deliveries", "legalDeliveries", "legalWickets",
    "cleanLegalDeliveries", "excludedLegalDeliveries",
)
REFERENCE = runpy.run_path(str(Path(__file__).with_name("build-t20-situation-benchmark.py")))
comparable_innings = REFERENCE["comparable_innings"]
deliveries = REFERENCE["deliveries"]
is_legal = REFERENCE["is_legal"]
wickets_lost = REFERENCE["wickets_lost"]
MATCH_BALLS = REFERENCE["MATCH_BALLS"]
POWERPLAY_BALLS = REFERENCE["POWERPLAY_BALLS"]
DEATH_START = REFERENCE["DEATH_START"]


def innings_phase(balls):
    if balls < POWERPLAY_BALLS:
        return "powerplay"
    return "middle" if balls < DEATH_START else "death"


def clean_outcome(ball, legal, free_hit):
    runs = ball["runs"]
    extras = ball.get("extras", {})
    if not legal:
        return None, "wide" if extras.get("wides") else "noBall"
    if free_hit:
        return None, "freeHit"
    if runs["total"] != runs["batter"] or runs.get("extras", 0) or any(extras.values()):
        return None, "legalExtras"
    dismissals = ball.get("wickets", [])
    if dismissals:
        if len(dismissals) != 1 or runs["total"]:
            return None, "compoundWicket"
        if dismissals[0]["kind"] == "run out":
            return None, "runOut"
        if dismissals[0]["kind"] not in BOWLER_WICKETS:
            return None, "otherDismissal"
        return "W", None
    if str(runs["batter"]) not in OUTCOMES[:-1] or (runs["batter"] in (4, 6) and runs.get("non_boundary")):
        return None, "otherBatRuns"
    return str(runs["batter"]), None


def new_counts():
    return {
        **dict.fromkeys(COUNTS, 0),
        "outcomes": dict.fromkeys(OUTCOMES, 0),
        "exclusions": Counter(),
    }


def innings_rows(frame, match_id, season, split, innings_index, counts):
    """Yield clean examples while advancing state over the full innings."""
    target = frame["target"]["runs"] if innings_index == 1 else None
    runs = frame.get("penalty_runs", {}).get("pre", 0)
    balls = wickets = partnership_balls = 0
    partnership_runs = runs
    active_pair = None
    last_wicket_at = None
    recent = deque()
    faced = Counter()
    positions = {}
    free_hit = False
    counts["innings"] += 1

    for delivery_index, ball in enumerate(deliveries(frame), start=1):
        batter, non_striker = ball["batter"], ball["non_striker"]
        for player in (batter, non_striker):
            if player not in positions:
                positions[player] = len(positions)
        pair = frozenset((batter, non_striker))
        if pair != active_pair:
            active_pair = pair
            partnership_balls, partnership_runs = balls, runs
        while recent and balls - recent[0][0] >= 12:
            recent.popleft()

        legal = is_legal(ball)
        lost = wickets_lost(ball)
        counts["deliveries"] += 1
        counts["legalDeliveries"] += legal
        counts["legalWickets"] += lost if legal else 0
        outcome, reason = clean_outcome(ball, legal, free_hit)
        if outcome is not None and (balls >= MATCH_BALLS or wickets >= 10 or target is not None and runs >= target):
            outcome, reason = None, "outsideInnings"
        if outcome is not None:
            counts["cleanLegalDeliveries"] += 1
            counts["outcomes"][outcome] += 1
            yield {
                "rowId": f"{match_id}:{innings_index}:{delivery_index}",
                "matchId": match_id, "season": season, "split": split,
                "inningsIndex": innings_index, "deliveryIndex": delivery_index,
                "phase": innings_phase(balls), "balls": balls, "runs": runs, "wickets": wickets,
                "ballsRemaining": MATCH_BALLS - balls, "target": target,
                "strikerBalls": faced[batter], "nonStrikerBalls": faced[non_striker],
                "partnershipBalls": balls - partnership_balls, "partnershipRuns": runs - partnership_runs,
                "ballsSinceWicket": None if last_wicket_at is None else balls - last_wicket_at,
                "recentWickets6": sum(count for at, count in recent if balls - at < 6),
                "recentWickets12": sum(count for _, count in recent),
                "outcome": outcome,
                "recentWicketWeight": sum(count * (1 - (balls - at) / 12) for at, count in recent),
                "strikerPosition": positions[batter], "nonStrikerPosition": positions[non_striker],
            }
        else:
            counts["exclusions"][reason] += 1
            counts["excludedLegalDeliveries"] += legal

        balls += legal
        runs += ball["runs"]["total"]
        if legal or (ball.get("extras", {}).get("noballs") and ball["runs"]["batter"] > 0):
            faced[batter] += 1
        if legal:
            free_hit = False
        elif ball.get("extras", {}).get("noballs"):
            free_hit = True
        if lost:
            wickets += lost
            last_wicket_at = balls
            recent.append((balls, lost))
            # A completed partnership stops at a wicket even if the innings
            # ends or an unusual scorecard next reports the same two names.
            active_pair = None


def season_of(info):
    label = str(info["season"])
    return int(info["dates"][0][:4] if "/" in label else label)


def iter_rows(archive_path, manifest=None):
    """Stream examples. If supplied, manifest is populated during iteration."""
    archive_path = Path(archive_path)
    manifest = manifest if manifest is not None else {}
    split_by_season = {
        **dict.fromkeys(DEVELOPMENT_SEASONS, "development"),
        **dict.fromkeys(HOLDOUT_SEASONS, "holdout"),
    }
    counts = {split: new_counts() for split in ("development", "holdout")}
    matches = Counter()
    manifest.update({
        "version": 1,
        "source": "Cricsheet Indian Premier League JSON data",
        "sourceUrl": "https://cricsheet.org/downloads/ipl_json.zip",
        "license": "Open Data Commons Attribution License v1.0",
        "licenseUrl": "https://cricsheet.org/licensing/",
        "archiveSha256": hashlib.sha256(archive_path.read_bytes()).hexdigest(),
        "developmentSeasons": DEVELOPMENT_SEASONS,
        "holdoutSeasons": HOLDOUT_SEASONS,
        "fields": FIELDS,
        "outcomes": OUTCOMES,
        "splits": counts,
        "matchesPerSeason": matches,
    })
    seen = set()
    with ZipFile(archive_path) as archive:
        for member in sorted(archive.namelist()):
            if not member.endswith(".json"):
                continue
            match = json.loads(archive.read(member))
            season = season_of(match["info"])
            if season not in split_by_season:
                continue
            frames = comparable_innings(match)
            if frames is None:
                continue
            match_id = Path(member).stem
            if match_id in seen:
                raise ValueError("Duplicate match ID: " + match_id)
            seen.add(match_id)
            split = split_by_season[season]
            matches[season] += 1
            counts[split]["matches"] += 1
            for index, frame in enumerate(frames):
                yield from innings_rows(frame, match_id, season, split, index, counts[split])

    missing = sorted(set(split_by_season) - set(matches))
    if missing:
        raise ValueError("Archive has no comparable IPL matches for: " + ", ".join(map(str, missing)))
    for total in counts.values():
        assert total["cleanLegalDeliveries"] == sum(total["outcomes"].values())
        assert total["legalDeliveries"] == total["cleanLegalDeliveries"] + total["excludedLegalDeliveries"]
        assert total["deliveries"] == total["cleanLegalDeliveries"] + sum(total["exclusions"].values())


def extract_rows(archive_path):
    """Return (rows, manifest) for in-memory training or fixture checks."""
    manifest = {}
    return list(iter_rows(archive_path, manifest)), manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Cricsheet IPL JSON ZIP")
    parser.add_argument("output", type=Path, help="Training .csv or .jsonl, with optional .gz compression")
    parser.add_argument("--manifest", type=Path, help="Write counts and provenance to a separate JSON file")
    args = parser.parse_args()
    manifest = {}
    compressed = args.output.suffix.lower() == ".gz"
    name = args.output.stem if compressed else args.output.name
    output_format = Path(name).suffix.lower()
    if output_format not in (".csv", ".jsonl"):
        parser.error("Output must end in .csv or .jsonl, optionally followed by .gz.")
    open_output = gzip.open if compressed else open
    with open_output(args.output, "wt", encoding="utf-8", newline="") as output:
        rows = iter_rows(args.archive, manifest)
        if output_format == ".csv":
            writer = csv.DictWriter(output, fieldnames=FIELDS, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        else:
            for row in rows:
                output.write(json.dumps(row, separators=(",", ":")) + "\n")
    summary = json.dumps(manifest, indent=2) + "\n"
    if args.manifest:
        args.manifest.write_text(summary, encoding="utf-8")
    else:
        print(summary, end="")


if __name__ == "__main__":
    main()
