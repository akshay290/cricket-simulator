# Creasecraft platform

This package runs the React/Vite game shell, club dashboard, squad workspace, matchweek and account screens. The match console and other established screens share the career and match logic through the compatibility layer. Fastify serves the build and multiplayer API. PostgreSQL stores online snapshots, accounts and sessions.

## Start an isolated instance

Use Node.js 22.12 or newer and an empty PostgreSQL database for staging. From this directory, set `DATABASE_URL` to that database's connection string, then run:

```sh
npm ci
npm run build
npm test
npm start
```

The platform listens on [127.0.0.1:8788](http://127.0.0.1:8788/) by default. `npm run dev` starts Vite and proxies API calls to port 8788. For a hosted instance, keep the existing HTTPS origin and set `CREASECRAFT_SECURE_COOKIES=1` behind the HTTPS proxy. `CREASECRAFT_HOST` and `CREASECRAFT_PORT` select the listener.

## Enable account sign-in

Register a confidential OpenID Connect client for authorization code flow with S256 PKCE. Set its exact redirect URI to the site's public HTTPS origin followed by `/api/auth/callback`. Configure the server environment:

| Setting | Value |
| --- | --- |
| `CREASECRAFT_ORIGIN` | The site's public HTTPS origin, with no path |
| `CREASECRAFT_SECURE_COOKIES` | `1`, with the HTTPS proxy preserving the public Host header |
| `CREASECRAFT_OIDC_ISSUER` | The provider's HTTPS issuer URL for discovery |
| `CREASECRAFT_OIDC_CLIENT_ID` | The registered client ID |
| `CREASECRAFT_OIDC_CLIENT_SECRET` | The client secret, supplied through the service environment |
| `CREASECRAFT_OIDC_TOKEN_AUTH_METHOD` | `client_secret_basic` by default. Use `client_secret_post` if required by the provider. |

The provider must return a verified email in the ID token or UserInfo. Passkey and account recovery settings live at the identity provider. The platform stores its account identity and revocable 12-hour sessions in PostgreSQL. Solo careers can be played without signing in. The test suite uses an isolated signed mock provider, so it requires no identity credentials.

### Test Founding sign-in locally

Build the game and start the loopback demo from this directory.

```sh
npm run build
npm run demo:founding
```

In a second terminal, run `npm run demo:founding:open`. It opens [the demo](https://127.0.0.1:8790/#league) in a separate Chrome or Edge profile pinned to the generated local certificate.

Choose **Sign in to register a club**, then select one of eight demo managers. Register a club name and open **Squad & XI**. Sign out under **Account** before switching managers. The same manager always resumes their own club. The demo stores its accounts and league in a separate local database and uses OpenSSL to generate its certificate.

### Advance the demo calendar

After enrolling eight managers, copy an order lock or kickoff time from the Founding calendar. With the demo running, pass that date and time in UTC to the demo command.

```sh
npm run demo:founding -- --advance-to 2027-01-02T18:00:00Z
```

The demo clock holds at the supplied time and moves forward only. `npm run demo:founding -- --resume-clock` resumes one-to-one ticking from that saved game time. The scheduler reads it on the next sweep, even after all browsers close. The demo saves the clock across restarts and keeps its sign-in sessions on the real clock. `game-audit.jsonl` in the demo data directory records committed locks and match results alongside the count of league HTTP requests.

With accounts configured, creating or joining an online league requires a signed-in account. An existing manager seat with a legacy cookie or recovery key remains available until its manager links it to a verified account. A linked club then uses the account session for access, preserving the same team and career history. Keep the account database together with the league database when backing up or rolling back a server with linked clubs. File export preserves the league snapshots, and linked managers need the account-enabled platform to access their clubs.

For browser API integration, `GET /api/account` returns session status and a CSRF token when signed in. Share the token as `x-csrf-token` on authenticated JSON league mutations and logout. To link an existing club, call `POST /api/leagues/<code>/claim` with either an empty object and the old club cookie, or the club ID and its recovery key.

## Run the Founding T20 pilot

1. Enable account sign-in, then have each of eight managers open **Online Career → Founding T20 League** and register a club. The server assigns an unclaimed club slot. New INR leagues give each account a 16-player starter squad, a recommended T20 XI, and ₹15,00,000. The starter squads share role counts and rating totals while individual player ratings and identities vary.
2. While seats fill, each manager can open **Squad & XI** to set T20 orders. The eighth registration publishes the calendar. The first Saturday kickoff leaves at least 24 hours for managers to prepare before the first order lock.
3. League rounds kick off at **18:00 UTC on Saturdays** for seven weeks. The cup plays its quarter-finals, semi-finals, and final at **18:00 UTC on Wednesdays** in weeks 2, 4, and 6. Orders lock two hours before each kickoff, and the server finishes the fixture from the saved orders.
4. Return to **Fixtures** for scorecards and **League office** for the season board. The eighth week closes the founding season. The top four clubs seed Division 1 and the next four seed Division 2.

The next calendar publishes 24 hours after the scheduled season closure, even when all managers are offline. If your club finishes early, Match Centre shows the remaining league and cup dates and the next season handover. New managers join the lowest division when their next season is published, subject to available places. From Season 2 onward, the Division 2 winner and the bottom club in Division 1 swap divisions at rollover. Clubs keep their squads and funds, and **Fixtures**, **League tables**, and **Cups** retain previous seasons.

The server saves registration, orders, scores, and club finances together in the league snapshot. On restart it picks up overdue fixtures in calendar order. The clock above the league page shows the current UTC game time and links to the calendar.

At kickoff, scheduled matches publish one delivery every five seconds, with a 45-second innings break. Open **Watch live** from the calendar or Match centre for commentary. The 1× through 50× controls change how quickly released deliveries play on your screen. League standings and finance postings update after the round finishes. New completed broadcasts are available under **Replay**, including after season rollover. Earlier scorecards retain the information saved when those matches were played.

### Five-tier Founding seasons

A scheduled five-tier plan takes effect at the next season rollover. The published season runs on its existing calendar first. The selected club starts in Tier 4, and the opening strength targets are based on its T20 XI. The other existing clubs are placed in Tiers 4 and 5 using the completed tables. Computer-managed clubs fill the remaining places so each tier starts with eight teams. New managers enter Tier 5 at rollover, with room for up to twelve clubs in that tier.

If the selected club's XI lacks six bowling options and its squad has the right cover, its first Tier 4 lineup uses one wicketkeeper, two all-rounders and four specialist bowlers. The manager can change the XI before orders lock.

The final league table decides movement. First place in Tiers 2 through 5 moves up one tier, and last place in Tiers 1 through 4 moves down one. Everyone else stays in their current tier. Points and net run rate determine the T20 standings. Once all five tiers are playing, their champions and the runners-up in the top three tiers qualify for the following season’s eight-team cup.

### Situation-aware T20 trial

The recalibrated trial rules ID is `t20-situational-v2`. On a disposable weighted-engine career, call `CricketCareer.setT20RulesVersion(career, 't20-situational-v2')` before orders lock. Fixture creation pins the selected rules to the match. A career without an explicit selection uses the existing default. The setting applies to scheduled regulation T20 league and cup innings.

From the project root, build the engine and compare the trial against the current rules and the bundled IPL ball-by-ball benchmark.

```powershell
npm --prefix packages/match-engine run build
node packages/platform/scripts/compare-t20-situations.mjs --engine packages/match-engine/dist/engine.js --legacy t20-situational-v1 --candidate t20-situational-v2 --worlds 12 --repetitions 2
```

The standing T20 scenario benchmark uses comparable regulation IPL matches from 2020–26. Start with the full-period reference, then check both scoring eras (2020–22 and 2023–26) and individual years. Match summaries and scenarios give the observed sample size and the simulation-minus-IPL difference. Scenario rates use legal-ball denominators, and win rates exclude regulation ties. The older 2020–25 development and 2026 validation blocks still describe the chronological training split. The pooled reference is a descriptive comparison.

The source corpus is `data/ipl-2020-2026-cricsheet.zip`. It retains every scorecard in the archived years. `scripts/build-t20-situation-benchmark.py` records which matches qualify for regulation T20 comparisons. Use `--group` to select scenarios and repeat it to include related windows. The comparison runs in memory. [Cricsheet IPL match data](https://cricsheet.org/downloads/)

```powershell
python packages/platform/scripts/build-t20-situation-benchmark.py packages/platform/data/ipl-2020-2026-cricsheet.zip packages/platform/src/t20-situation-benchmark.json
node packages/platform/scripts/compare-t20-situations.mjs --legacy t20-learned-v2.1 --candidate t20-learned-v2.2 --matchups tier4-matchups.json --repetitions 24 --group first.death.set-striker --group first.powerplay.first-wicket-window
```

### Learned next-ball T20 trial

On a disposable weighted-engine career, select `t20-learned-v1` with `CricketCareer.setT20RulesVersion` before orders lock. This opts future league and cup fixtures in. Each learned match saves its coefficient fingerprint with its rules. The standard fixture profile remains the default.

The model adjusts the situation-aware engine’s odds for ordinary legal deliveries. It learns from the state before each ball, including time remaining, recent wickets, how long the batters have been in and chase pressure. Player skills, pitches, field placement and tactics still affect the engine’s starting odds. Extras, free hits and compound dismissals use the existing match rules. Historical data provides no simulated player ratings or pitch attributes, so the reference probabilities use standardised lineups.

From the project root, use an archived IPL JSON ZIP from Cricsheet and Python with NumPy to reproduce the fit. The trainer selects regularisation on rolling pre-2026 seasons, refits on 2020–25 and reports 2026 as a held-out season. [Cricsheet downloads](https://cricsheet.org/downloads/)

```powershell
npm --prefix packages/match-engine run build
python packages/platform/scripts/t20_training_rows.py ipl_json.zip training.csv.gz --manifest training-manifest.json
node packages/platform/scripts/build-t20-next-ball-offsets.mjs --rows training.csv.gz --output offsets.csv --samples 32
python packages/platform/scripts/train-t20-next-ball.py training.csv.gz offsets.csv model.json validation.json --manifest training-manifest.json --runtime-model model.ts
```

For a season rehearsal, export the copied division’s matchups and pass them to the simulator with `--matchups <file> --legacy t20-situational-v2 --candidate t20-learned-v1`. Keep the exported lineups and training files outside the game’s save store.

The v1 fit used 91,357 eligible deliveries from 404 matches. On 15,944 eligible deliveries from 71 IPL 2026 matches, log loss fell from 1.5454 to 1.5007. Across 672 paired Tier 4 rehearsals, mean first-innings runs fell from 184.3 to 166.0 and the all-out rate rose from 9.5% to 13.2%. The learned profile remains experimental pending a match-level calibration check.

Use `--archive-report` on either trainer for all-period next-ball scenario scores with year and era breakdowns. The v2 evaluator offers `--split archive` for one frozen calibration compatible with the cached situation-v2 offsets. Run match simulations separately for profiles that change the contact or recovery rules.

### Learned T20 v2 match calibration

`t20-learned-v2` keeps the v1 situation model and gives more weight to scoring shots, with a separate dismissal correction once seven wickets are down. Selection used complete-innings score and wicket targets from IPL 2023–25 and checked how much next-ball prediction accuracy each candidate retained. IPL 2026 was used after the v2 calibration was pinned. The v2 fingerprint covers its calibration and the underlying v1 model fingerprint. Use the same disposable career opt-in before orders lock.

On 15,944 eligible IPL 2026 deliveries, v2 log loss was 1.5002, compared with 1.5007 for v1. In 1,344 paired Tier 4 matches using independent seeds, v2 raised the first-innings average from 167.7 to 187.1 and reduced first-innings all-outs from 13.2% to 7.4%. IPL 2026 averaged 195.8 and 9.9%. The copy also finished chases all out 12.0% of the time, below the IPL sample’s 18.3%.

Run the next-ball validation with the frozen v2 parameters exported from `packages/match-engine/src/t20-learned-v2-calibration.ts` as JSON. Use the extracted rows, offsets and canonical v1 coefficient JSON from the training steps above.

```powershell
python packages/platform/scripts/evaluate-t20-learned-v2.py training.csv.gz offsets.csv model.json v2-parameters.json v2-validation.json --split holdout
node packages/platform/scripts/compare-t20-situations.mjs --engine packages/match-engine/dist/engine.js --legacy t20-learned-v1 --candidate t20-learned-v2 --matchups tier4-matchups.json --repetitions 24 --seed-base 22619145
```

`t20-learned-v2.1` adds a correction for the final wicket in a chase. It uses v2's rules for the first innings and for the chase up to the fall of the ninth wicket. The `+0.25` log adjustment was selected using IPL 2023–25 and a separate Tier 4 simulation before evaluating IPL 2026. A match keeps the fingerprint of the rules chosen when it was created.

Across two 1,344-match paired tests, chase all-outs rose from 383 to 410 (14.25% to 15.25%). IPL 2026 recorded 13 in 71 matches (18.31%). Every first innings and chase delivery through the ninth wicket matched v2 exactly. Held-out next-ball log loss moved from 1.50016 to 1.50008.

To check the chase revision, supply its frozen parameter JSON to the evaluator above and use the paired match comparison below. The verification option compares the entire first innings and the chase delivery log through the fall of the ninth wicket.

```powershell
node packages/platform/scripts/compare-t20-situations.mjs --engine packages/match-engine/dist/engine.js --legacy t20-learned-v2 --candidate t20-learned-v2.1 --matchups tier4-matchups.json --repetitions 24 --seed-base 22619145 --verify-chase-tail-only
```

`t20-learned-v2.2` blends the middle- and death-over distributions from 82 to 96 legal balls. It also gradually reduces four and six odds for set batters as the death-overs weights come in. After exactly one powerplay wicket, the revision gives more weight to singles and less to dots while the fresh partnership settles. The profile pins its own fingerprint and is opt-in before orders lock. Its settings were selected using the IPL 2023–25 comparison and copied Tier 4 matches, with IPL 2026 reported separately.

### Era-aware T20 trial and domestic benchmark

`t20-era-aware-v1` fits one set of situational effects across 404 IPL matches from 2020–25, plus a scoring adjustment for the 2023–25 era. The engine pins the coefficient fingerprint and era weight when it creates the match. A disposable career can opt in through `CricketCareer.setT20RulesVersion` before orders lock. It uses weight zero by default. A match created directly with weight one tests the full modern IPL adjustment. The weight models a scoring environment. The competition’s substitution rules remain separate.

Use the extracted IPL rows, offsets and manifest from the next-ball training steps. The Syed Mushtaq Ali Trophy archive is an independent full-match benchmark. The script reports 2026/27 separately from earlier domestic seasons and keeps Elite and Plate samples visible. [Cricsheet downloads](https://cricsheet.org/downloads/) · [Cricsheet coverage](https://cricsheet.org/coverage/)

```powershell
python packages/platform/scripts/train-t20-era-aware.py training.csv.gz offsets.csv era-model.json era-development.json --manifest training-manifest.json --runtime-model era-model.ts --holdout-report era-2026.json
python packages/platform/scripts/build-t20-smat-benchmark.py sma_json.zip smat.json --from-season 2020/21 --holdout-season 2026/27
node packages/platform/scripts/compare-t20-situations.mjs --engine packages/match-engine/dist/engine.js --benchmark smat.json --legacy t20-learned-v2.1 --candidate t20-era-aware-v1 --candidate-era-weight 0 --matchups tier4-matchups.json --repetitions 24 --seed-base 22619145
```

The 1,344 paired Tier 4 matches averaged 160.0 first-innings runs at weight zero and 174.2 at weight one. The 130 SMAT 2026/27 matches averaged 176.2. Batting-first all-outs were 14.3% and 13.1% in the trial, compared with 22.3% in SMAT. The Plate sample contains 12 matches. The trial remains opt-in.

## Play and settle a matchweek

1. Open **Squad & XI**. Sort and filter the roster, expand a player to compare their weighted batting, bowling, fielding and keeping attributes, and set the playing XI. Select the batting approach, bowler priorities, keeper, field preset and home pitch.
2. Open **Matchweek** and lock the orders. This stores the starting XI, bowling priorities and pitch profile with the fixture. Solo managers can unlock before kickoff. Resume from **Matchweek** after a reload.
3. Start the fixture and play a ball, over or session as available, or simulate to the result. **Complete round** settles the other fixtures, updates tables and player records, and posts finance transactions. In a new shared league, the server locks orders at 75% of the matchweek and starts remaining fixtures at 80%. Managers can play earlier when both teams are ready. At the deadline the server finishes unfinished matches using their persisted state.
4. Review the matchweek result, ledger and forecast. Wages, sponsorship, league distributions and upkeep post once in each paying matchweek, including byes. Played home matches post gate receipts and operating costs. Away matches post travel, and cup prizes post at settlement.

Future matches on the platform use the versioned weighted engine. It resolves batting technique by bowling style, stamina and fatigue, seam or turn, wear, stages of ball age, tactical intent, and the actual fielder or keeper. The numerical weights are starting values for calibration. Existing matches retain their saved engine version. Existing careers adopt weighted future fixtures, then start the new scheduled economy at their next season boundary. Their saved balance and previous transactions carry forward.

New weighted T20 league and cup matches save the versioned IPL calibration when the match is created. The second profile shifts some dismissal risk from the top order to the lower order, particularly during chases. Fixture calendars and completed scorecards are kept as published. Prepared and live matches use the settings saved with their match state. The [Cricsheet IPL and international T20 datasets](https://cricsheet.org/downloads/) provide separate benchmarks for league validation.

### INR club economy

New production careers and leagues save the `inr-club-v1` economy profile. Existing saves retain their own balances, wages and finance rules. Clubs entering later use the profile of the league they join.

- Each starter club receives ₹15,00,000. Senior wages depend on player skill and role. Newly promoted youth players start on ₹4,000 per paying week.
- A paying week brings ₹30,000 in league distributions and ₹80,000 in sponsorship. Division 1 sponsorship is ₹92,000. Payroll and staff costs are due on byes. A Founding cup-only round brings match income and costs, with payroll and sponsorship posted on league weeks.
- Adult T20 admission is modelled at ₹120, with ₹100 for ODI and ₹90 for first-class. Cup tickets add ₹30. Paid attendance depends on stadium level, division and the fixture. The finances forecast uses the same gate and operating costs as settlement and excludes contingent prizes.
- In careers with an auction, squad quality, potential and wages set suggested reserves. The reserve range is ₹25,000 to ₹3,00,000 and bids advance in ₹2,500 steps. The Founding pilot keeps its existing transfer rules.

These are simulation settings for local clubs. Reported Mumbai club appearance fees and Mumbai T20 ticket prices informed the scale, while the franchise auction figures provide an upper reference. [Club appearance fees](https://www.cricbuzz.com/cricket-news/81889/kanga-league-the-romance-and-relevance-of-mumbais-toughest), [Mumbai T20 admission](https://sports.ndtv.com/cricket/t20-mumbai-league-2025-tickets-go-live-starting-at-rs-100-8508640), [Mumbai T20 auction](https://www.wisden.com/cricket-news/t20-mumbai-league-2025-auction-live-updates-list-of-players-bought-top-bids-and-completed-squads).

For a staging build alongside a running service, use `npm run build -- --outDir <staging-directory>` and point the isolated test instance at that output. The existing Windows service uses the frozen release recorded by its cutover.

## Move an existing server

1. Verify the build against a staging database and a copy of `online-data`.
2. At the production migration window, stop the file-based writer and download or copy `online-data` as a backup. Use a fresh production database.
3. Point `DATABASE_URL` at production and run `npm run import:online -- <path-to-online-data>`. The import commits as one transaction and refuses to replace a snapshot with different contents. The source stays available for rollback.
4. Start the platform on the existing public origin. Check a room, a league, and a manager session before reopening the league to participants.

For a game-data export after PostgreSQL accepted writes, stop the platform and run `npm run export:online -- <new-directory>`. The export creates a fresh directory and refuses to overwrite. If the database contains only legacy cookie-authenticated seats, start the file-backed server with `CREASECRAFT_DATA` set to that directory to roll back. Keep a PostgreSQL backup and use the account-enabled platform for linked clubs.

Use a separate database for staging and production. Each database has one active Creasecraft writer. A single server orders updates and waits for the database commit before returning success.

## Local career saves

On the same browser origin, the platform imports the existing career into IndexedDB and mirrors subsequent player actions to the original save key for compatibility. To move a career across browser origins or from an `index.html` file, use **Club Office → Download career**, then **Club Office → Import career** in the destination. The export includes domestic career progress and any in-progress matches.

On first import, the browser also saves the original career under `creasecraft-career-v1:before-indexeddb` in the `careerSaves` store. Later saves and browser tabs leave that backup record intact.

The integration test migrates synthetic file-backed leagues and rooms, verifies existing cookies, races two commands, and reloads the database state. It uses temporary PostgreSQL via PGlite by default. Set `CREASECRAFT_TEST_DATABASE_URL` to an empty, dedicated database to run the same test against PostgreSQL over TCP.

## Windows local service

`scripts/local-platform.ps1` provisions a dedicated PostgreSQL 18 cluster in `%LOCALAPPDATA%\Creasecraft` and binds it to loopback. It protects the database credentials with Windows user encryption and sets `DATABASE_URL` for the Creasecraft process at launch. The existing Windows PostgreSQL service is separate.

The successful live switch records its frozen release and verified backup location in `%LOCALAPPDATA%\Creasecraft\cutover.json`. To restart that release from the project root, use:

```powershell
$cutover = Get-Content "$env:LOCALAPPDATA\Creasecraft\cutover.json" -Raw | ConvertFrom-Json
& './packages/platform/scripts/local-platform.ps1' -Action Start -ReleaseRoot $cutover.release -Port $cutover.port
```
