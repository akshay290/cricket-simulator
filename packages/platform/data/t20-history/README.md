# Creasecraft T20 scenario dataset

The SQLite dataset contains all IPL, men's T20I, and women's T20I records available in the archived Cricsheet JSON downloads with a first match date from 2015 through 2026. The adjacent manifest records the source hashes, observed date ranges, fixture counts, and exclusions. The three cohorts are independently queryable. Use cohort and year filters when scoring environments or playing standards differ.

Source data by [Cricsheet](https://cricsheet.org/downloads/) under the [Open Data Commons Attribution License 1.0](https://cricsheet.org/licensing/). Each source ZIP includes its original licence. The source has coverage gaps and withholds Afghanistan-related games. The cohort end dates in the manifest describe the available snapshot.

## Run queries from the workspace root

These PowerShell commands use Python's built-in SQLite support.

```powershell
$db = 'packages/platform/data/t20-history/t20-history-2015-2026.sqlite3'
$query = 'packages/platform/scripts/query-t20-history.py'

# Coverage, including source match records without completed innings
python $query $db coverage --scope all

# Set batters in the death overs of the first innings, by IPL season
python $query $db batter --cohort IPL --side first --phase death --condition 'batter_balls_before>=15' --group-by match_year

# How completed first-innings powerplay scores relate to batting-first wins
python $query $db powerplay-win
python $query $db powerplay-win --cohort IPL --from-year 2020

# First-innings powerplay recovery after a wicket
python $query $db recovery --side first --phase powerplay --condition 'wickets_before=1' --condition 'balls_since_wicket<6'

# Compare bowlers delivering their first six legal balls to returning bowlers
python $query $db bowler --side first --phase powerplay --condition 'bowler_balls_before<6'
python $query $db bowler --side first --phase powerplay --condition 'bowler_balls_before>=6'

# Recorded catches, run-outs and stumpings by phase
python $query $db fielding

# Chases with a target of 180–199
python $query $db chase --condition 'target_runs>=180' --condition 'target_runs<=199'

# Inspect the actual deliveries behind a narrow sample
python $query $db deliveries --cohort MT20I --side chase --phase death --condition 'balls_remaining<=12' --condition 'required_rate>=12' --limit 25 --format json
```

Summary presets report their event or innings denominator and distinct match count. A single match can contribute many delivery observations. The default scope, `comparable`, matches the existing full-length IPL benchmark's rules. It uses the two regulation innings in standard 20-over fixtures with a regulation chase and a completed first innings, and excludes no-results and adjusted-method fixtures. Use `--scope regulation` to include shortened and incomplete regulation innings, or `--scope all` to include Super Overs. The chase preset is limited to regulation chase innings. Its recorded win rate counts games with a winner, including tie-break winners. The powerplay-win preset uses the score and wickets at six completed overs, calculates batting-first win rate over decided regulation games, and reports regulation ties separately. The raw presets default to 100 rows. Use `--help` to see all available dimensions and pre-delivery conditions.

## SQL tables and views

Open the database in any SQLite client. `v_innings_situations` has one row per innings. `v_delivery_situations` has one row per delivery event, including wides and no-balls, and joins the match, team, and innings context onto the event.

| Data | Query fields and definitions |
| --- | --- |
| Fixture | `matches` gives source ID, date, cohort, competition, venue, teams, toss, result, method, and comparison status. `innings_no` starts at 1. `is_super_over` distinguishes tie-break innings. |
| Team state | `balls_before`, `runs_before`, `wickets_before`, `balls_remaining`, `target_runs`, and `required_rate` describe the time immediately before the recorded event. Required rate is runs needed per over. Unknown quotas and targets are null. |
| Batting | Batter and non-striker IDs, balls faced, and batting position inferred from first appearance at the crease. Positions start at 1. The opening striker is listed first. The balls-faced convention counts legal balls and no-balls scored from the bat, as in the existing training dataset. |
| Bowling | Bowler ID and pre-event legal balls, charged runs, and credited wickets in the innings. Bye, leg-bye, and penalty extras are excluded from charged runs. |
| Partnership and recovery | Pre-event partnership runs and legal balls since the pair came together, balls since the latest wicket, wickets in the latest six and twelve legal-ball windows, and runs in the latest six-ball window. The delivery after a wicket has wicket age zero. |
| Phase | Mandatory powerplay intervals come from Cricsheet where supplied. Standard 20-over phases otherwise use six powerplay overs and five death overs. `phase_source` distinguishes recorded powerplay from standard bins. Phases outside a recorded powerplay can be null for shortened innings. |
| Bowling and fielding outcomes | `dismissals` links each recorded dismissal or retirement to its delivery and marks team wickets and bowler credit. `dismissal_fielders` links named fielders, including the bowler for caught and bowled. This data supports dismissal and rate comparisons. Dropped chances, field placements, bowling style, and pitch ratings are outside the source coverage. |
| Delivery outcome | Separate columns retain bat and extra runs, legal-ball flag, boundary flag excluding run fours and sixes, team wickets, and a free-hit flag inferred from preceding no-balls. The free-hit flag approximates historical rules and treats all no-balls as free-hit triggers. |
| People | `players` uses Cricsheet's register IDs where available. `match_players` preserves match-level name and team and identifies those listed in the supplied lineup. IDs prefixed `unregistered:` are match-local. |

Use `match_id`, `innings_no`, and `delivery_no` as the source-relative delivery key. Integer database IDs identify rows within this snapshot. Preserve whole matches when splitting data for training and validation.

## Rebuild from the pinned sources

The SQLite database and input ZIPs are generated local data. The build checks integrity and reconciles each innings and dismissal total before replacing the dataset.

```powershell
$data = 'packages/platform/data/t20-history'
python packages/platform/scripts/build-t20-history.py --ipl "$data/ipl_json.zip" --t20i "$data/t20s_json.zip"
```

For a refreshed snapshot, use the [IPL JSON ZIP](https://cricsheet.org/downloads/ipl_json.zip) and [combined T20I JSON ZIP](https://cricsheet.org/downloads/t20s_json.zip) as inputs. The build writes a new manifest alongside the database.
