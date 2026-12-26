#!/usr/bin/env python3
"""Repack every recorded 2020–26 IPL JSON match from a local Cricsheet ZIP."""

import argparse
from collections import Counter, defaultdict
from datetime import date
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


FIRST_SEASON = 2020
LAST_SEASON = 2026
COMPETITION = "Indian Premier League"
OUTPUT_STEM = "ipl-2020-2026-cricsheet"
SOURCE_URL = "https://cricsheet.org/downloads/ipl_json.zip"
FORMAT_URL = "https://cricsheet.org/format/json/"
LICENSE_URL = "https://opendatacommons.org/licenses/by/1-0/"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def add_member(archive, name, data):
    member = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    member.create_system = 3
    member.external_attr = 0o100644 << 16
    archive.writestr(member, data, compress_type=ZIP_DEFLATED, compresslevel=9)


def write_atomic(path, data):
    temporary = NamedTemporaryFile(dir=path.parent, delete=False)
    staging = Path(temporary.name)
    try:
        with temporary:
            temporary.write(data)
        os.replace(staging, path)
    finally:
        staging.unlink(missing_ok=True)


def date_range(dates):
    return {"firstDate": min(dates).isoformat(), "lastDate": max(dates).isoformat()}


def build_corpus(source):
    records = []
    by_season = defaultdict(list)
    with ZipFile(BytesIO(source)) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise ValueError("The source archive contains duplicate member names.")
        damaged = archive.testzip()
        if damaged is not None:
            raise ValueError(f"The source archive member {damaged} is damaged.")
        licence = archive.read("LICENSE.txt")
        if b"ODC Attribution License (ODC-By)" not in licence:
            raise ValueError("The source archive does not identify the expected Cricsheet licence.")
        match_names = sorted(name for name in names if re.fullmatch(r"[0-9]+\.json", name))
        if len(match_names) != sum(name.endswith(".json") for name in names):
            raise ValueError("The source archive contains an unexpected JSON member name.")
        for name in match_names:
            raw = archive.read(name)
            match = json.loads(raw)
            info = match["info"]
            label = str(info["season"])
            season = int(label.split("/", 1)[0])
            if not FIRST_SEASON <= season <= LAST_SEASON:
                continue
            if info["event"]["name"] != COMPETITION or info["match_type"] != "T20":
                raise ValueError(f"Unexpected competition or format in {name}.")
            dates = [date.fromisoformat(value) for value in info["dates"]]
            if not dates or min(dates).year != season:
                raise ValueError(f"Match dates do not match season {label} in {name}.")
            outcome = info["outcome"]
            result = outcome.get("result", "winner" if "winner" in outcome else "unclassified")
            method = outcome.get("method")
            by_season[season].append((label, dates, result, method))
            records.append((name, raw, match["meta"]["data_version"]))

    required = set(range(FIRST_SEASON, LAST_SEASON + 1))
    if set(by_season) != required:
        raise ValueError(f"The source archive is missing seasons {sorted(required - set(by_season))}.")

    dates = [day for rows in by_season.values() for _, match_dates, _, _ in rows for day in match_dates]
    notice = (
        f"{COMPETITION} match data, {FIRST_SEASON}–{LAST_SEASON}\n\n"
        f"The source archive comes from Cricsheet ({SOURCE_URL}).\n"
        f"This subset contains {len(records)} match records. Each original JSON member is unchanged.\n"
        "Selection is by IPL season only, including any shortened matches, ties and no-results recorded in the source.\n"
        f"Cricsheet documents the JSON format at {FORMAT_URL}\n\n"
        f"Cricsheet publishes its database under the Open Data Commons Attribution License (ODC-By), {LICENSE_URL}.\n"
        "See LICENSE.txt for the licence provided with the original archive.\n"
    ).encode("utf-8")

    content_digest = hashlib.sha256()
    target = BytesIO()
    with ZipFile(target, "w") as archive:
        add_member(archive, "README.txt", notice)
        add_member(archive, "LICENSE.txt", licence)
        for name, raw, _ in records:
            add_member(archive, name, raw)
            content_digest.update(name.encode("ascii") + b"\0" + hashlib.sha256(raw).digest())
    corpus = target.getvalue()

    season_manifest = {}
    for season, rows in sorted(by_season.items()):
        season_manifest[str(season)] = {
            "sourceSeasonLabels": sorted({label for label, _, _, _ in rows}),
            "matches": len(rows),
            **date_range([day for _, match_dates, _, _ in rows for day in match_dates]),
            "outcomes": dict(sorted(Counter(result for _, _, result, _ in rows).items())),
            "outcomeMethods": dict(sorted(Counter(method for _, _, _, method in rows if method).items())),
        }
    manifest = {
        "schemaVersion": 1,
        "competition": COMPETITION,
        "format": "Cricsheet JSON",
        "coverage": "Every recorded IPL match in the pinned source archive for these seasons. No outcome or play-length filter.",
        "source": {
            "attribution": "Cricsheet",
            "archiveUrl": SOURCE_URL,
            "formatUrl": FORMAT_URL,
            "archiveBytes": len(source),
            "archiveSha256": sha256(source),
            "recordedMatchesInArchive": len(match_names),
            "licenseName": "Open Data Commons Attribution License (ODC-By)",
            "licenseUrl": LICENSE_URL,
            "licenseMember": "LICENSE.txt",
            "licenseSha256": sha256(licence),
        },
        "corpus": {
            "filename": f"{OUTPUT_STEM}.zip",
            "matches": len(records),
            **date_range(dates),
            "bytes": len(corpus),
            "sha256": sha256(corpus),
            "matchContentSha256": content_digest.hexdigest(),
            "matchContentHashDefinition": "SHA-256 of the concatenation, in lexicographic member-name order, of the ASCII member filename, a NUL byte, and the raw SHA-256 digest of the original JSON bytes.",
            "dataVersions": dict(sorted(Counter(version for _, _, version in records).items())),
        },
        "seasons": season_manifest,
    }
    return corpus, manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Original local Cricsheet IPL JSON ZIP")
    parser.add_argument("--output-dir", type=Path, default=Path(__file__).resolve().parents[1] / "data")
    args = parser.parse_args()
    target = args.output_dir / f"{OUTPUT_STEM}.zip"
    manifest_path = args.output_dir / f"{OUTPUT_STEM}.manifest.json"
    if args.archive.resolve() in {target.resolve(), manifest_path.resolve()}:
        parser.error("The source archive and generated files must have distinct paths.")
    corpus, manifest = build_corpus(args.archive.read_bytes())
    args.output_dir.mkdir(parents=True, exist_ok=True)
    write_atomic(target, corpus)
    write_atomic(manifest_path, (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    print(f"Wrote {manifest['corpus']['matches']} recorded IPL matches to {target}.")
    print(f"Wrote the manifest to {manifest_path}.")


if __name__ == "__main__":
    main()
