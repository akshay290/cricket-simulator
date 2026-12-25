# Creasecraft production design

The core career loop is **pick a club → prepare the squad and match orders → play the fixture → review results and finances → prepare for the next matchweek**. Login protects the people, clubs and decisions in that loop. The simulation must make a selection or tactical change matter for cricket reasons the manager can see.

The current project has the competitions, live fixtures and auctions needed to exercise that loop. React/Vite hosts the existing screens, Fastify exposes the game API, PostgreSQL stores whole online snapshots, and solo careers have an IndexedDB store. Shared clubs use invite and club recovery keys. The TypeScript engine already accounts for format, intent, fatigue, form and ball age, using four broad skills and named pitch presets. The design below specifies the production accounts, tables, economic rules and next simulation model on those foundations.

## 1. Manager journey

| Moment | What the manager sees and does | System behavior |
| --- | --- | --- |
| First visit | **Play a practice match**, **Start a solo career**, or **Join an online league**. An invite opens directly to that league. | Solo play works without an account. An invite preview can show the league name, available clubs, matchweek duration and next kickoff. Sign-in is required for an online club claim. |
| Join or create | Choose an available club. Compare squad strengths, facilities, opening funds and fixtures. The creator sets the calendar and timezone. | Verify the account and claim exactly one eligible club in a transaction. A vacant club keeps its players, finances and history. An already locked fixture uses the orders it inherited. |
| First session | **My Club** points to the next action. Review the assistant XI, keeper, captain and format-specific defaults. Play a short practice match if the first competitive fixture is later. | A valid starting XI and orders are ready for a new club. Validate lineup, eligibility and bowling availability before saving. The practice result stays outside competitive records. |
| Before kickoff | Check pitch, form, fatigue, injury and opposition. Save the XI and plans for batting approach, bowling rotation and field presets. | Publish order lock, kickoff and expected settlement in the manager’s local time, with the league timezone visible. Accept revisions until lock, then record the final orders and conditions snapshot. |
| Matchday | Watch live, intervene when permitted, or return later for the scorecard. See who is batting and bowling, required rate, relevant matchup and tactical controls. | The server advances scheduled matches using saved orders when managers are away. In head-to-head play, each manager controls their own side. The same instructions exercise the same engine path whether someone watches or leaves. |
| After the match | See the result, table or cup position, player workload and a concise finance update. Train, recover, scout or bid before the next deadline. | Finalize once and post the relevant stats, fatigue, gate receipts, any prize and notifications. Missing a deadline falls back to the most recent valid orders, then assistant selection for vacancies. |
| Offseason | Review the season, contract renewals, retirement, youth intake, facility investment and promotion or relegation. | Archive standings and scorecards, settle awards, process renewals and schedule the next season. Apply economy or simulation upgrades at a published boundary. |

Every competitive fixture follows `OPEN → ORDERS_LOCKED → LIVE/AUTOPLAY → FINAL → SETTLED`. The scheduler owns the clock. Persist the seed, engine and rule versions, starting conditions and accepted commands. Reconnecting, retrying or restarting a worker must resume the same fixture. Reschedule unfinished fixtures through an audited calendar action and preserve finalized results. An online matchweek deadline and an in-match Test day are separate clocks.

### Login and club permissions

Use a managed OpenID Connect provider with a passkey option and verified recovery contact. Start the authorization code flow through a maintained server library. After sign-in, issue an opaque, revocable server session in an HTTPS, `HttpOnly` cookie with an appropriate `SameSite` policy. Apply CSRF and same-origin checks to mutations, rate-limit sign-in and claim attempts, and let users view and revoke other sessions. Store identities by `(issuer, subject)` so a changed email does not create a second account. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html), [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP CSRF protection](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

The first account screens are **Sign in**, **Confirm club claim**, **Profile and sessions**, and **Sign out**. A sign-in initiated from an invite returns to that invitation after validation. The web app can load the signed-in account and current memberships from `GET /api/me`, then send the confirmed club claim as a separate authenticated command.

An invite permits a signed-in account to request an available seat. A commissioner manages league membership, published schedules and competition settings. Club managers control their own clubs’ lineups, tactics, scouting, spending and bids. Spectators can see published results if allowed by league settings. Enforce membership scope on every read and write, including scorecard visibility and hidden scouting fields. Keep host changes auditable. [OWASP authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

**Seat migration.** A signed-in manager can prove possession of a valid existing session or club key once. Bind the account to the existing seat in one transaction, keep the roster, ledger and fixture history, and revoke the legacy claim credentials for that seat. Preserve identifiers and existing engine versions. Keep browser save import/export for changing origins, such as moving from `file://` to the new site. Back up and reconcile a copy of the old data before cutover.

## 2. Screens, tables and records

Lead with a club dashboard that shows the next match, pending decisions and affordable spending. Keep order lock and auction cutoff visible. Use one primary action such as **Set XI** or **Open Match Centre**, with an inbox for injuries, contract deadlines and financial notices.

| Workspace | Default columns and detail | Actions and filters |
| --- | --- | --- |
| Squad and XI | Player, role and handedness, availability, form, fatigue, format-relevant skills, XI position, wage and contract expiry. A player page shows trends, role-specific ratings and career splits. | Filter by role, availability, format and contract. Compare players. Select XI, keeper and captain. Support drag reorder and keyboard up/down actions. |
| Fixtures and Match Centre | Competition, round or stage, home/away, opponent, venue, order lock, kickoff, status and result. Live view shows striker, bowler, target, resources, pitch evolution and commentary. | Filter by club, format, competition and status. Open orders, live match or archived scorecard from each fixture. |
| Standings and cups | P/W/L/T/D as relevant, points, limited-overs NRR or red-ball tiebreak metric. Bracket shows source fixtures, advance rule and winner. | Select division, competition, season and stage. Explain tie-break and promotion rules near the table. |
| Recruitment and auctions | Player, role, age, known grades, scout confidence, wage demand, projected total commitment, current/minimum bid and close time. | Shortlist, scout, compare, bid or list. Show reserved cash and squad space before confirming. Avoid revealing opponents’ private tactical or scout data. |
| Finances | Cash now, committed spend, forecast low point and wage bill. Journal rows show time, source, category, amount and running balance. | Filter by week and category. Drill into each fixture, sale, sponsorship or invoice. Compare operating forecast and cash with optional spending. |
| Development | Training focus, workload, readiness, progress and injuries. Staff or facilities show cost and the benefit they affect. | Assign drills or rest, compare progress, manage academy and recovery. |

Use native React-rendered HTML tables with captions, sortable header buttons and `aria-sort`. Keep identity and selection visible, provide stable multi-sort with an ID tiebreaker, save useful column presets, and use compact columns plus expandable details on phones. Server-side sort, filtering and cursor pagination serve long histories. Preserve focus after a live update. Every essential status has a text label. [W3C sortable table example](https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/).

### Operational data

| Group | Primary records and constraints |
| --- | --- |
| Account and ownership | `users`, `identities`, `sessions`, `league_invites`, `league_memberships`, `club_assignments`. Enforce one active assignment per club and one managed club per user per league. |
| Calendar and venue | `seasons`, `competitions`, `rounds`, `fixtures`, `competition_rule_versions`, `venues`, `pitch_profiles`. The fixture pins rules, dates and conditions. |
| Player and club | `players`, `player_attribute_versions`, `clubs`, `registrations`, `contracts`, `training_assignments`, `scout_reports`. A player has at most one active ownership registration in a league, with optional temporary loan rules added explicitly. |
| Match and history | `lineup_orders`, `match_commands`, `delivery_events`, `match_checkpoints`, `scorecard_views`. Match revision and ordered event numbers prevent duplicate or out-of-order updates. |
| Market and finances | `auction_lots`, `bids`, `reservations`, `journal_entries`, `journal_lines`. Settle a sale, funds and registration in one transaction. Use integer pence, with each posting keyed by its triggering event. |
| Manager attention | `notifications`, `watchlists`, `audit_events`. Published standings and stats are queryable projections from completed fixtures. |

Scope league-owned records and foreign keys to their league. Migrate from whole snapshots incrementally with preserved IDs and reconciliation checks. Use database uniqueness and transactions for claims and transfers, and per-fixture and per-lot revisions so unrelated actions can proceed concurrently. [PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html).

## 3. Club economy

The economy should force worthwhile choices between a stronger XI, better development facilities and enough cash to survive poor crowds. Use a forecast the player can understand. Charge payroll on a predictable schedule even on byes. Pay gates for played home fixtures and awards after settlement. The fixture calendar should determine how income varies across matchweeks.

| Event | Income or expense | Posting rule |
| --- | --- | --- |
| Matchweek settlement | League distributions and guaranteed sponsorship income. Player and staff wages, facility upkeep and fixed overhead. | Once per club per matchweek, including a bye. Weekly costs follow active contracts and facility levels. |
| Played home match | Tickets, with merchandise and concessions as optional later income. Stewarding, matchday staffing and operations. | Gate uses paid attendance and ticket price. Record the receipts and costs once for the finalized home fixture. Cancellations and refunds need explicit entries. |
| Played away match | Travel and accommodation. | Once per played away fixture. |
| Transfer or auction | Buyer fee and wages after registration, seller transfer receipts. | Reserve cash and a roster slot when leading. Release the reserve on outbid. On settlement, replace the hold with the actual journal charge once and atomically transfer the player. |
| Club decision | Academy intake, scouting trips, signing fees, coaching, ground improvements and maintenance. | Distinguish recurring contracts from one-time capital spend. Show the cash and ongoing cost before confirmation. |
| Milestones | Cup payouts, performance bonuses and optional commercial renewals. | Post when earned. Baseline wages should fit ordinary revenue without relying on prizes or player sales. |

A later attendance model can calculate `paid = min(capacity, round(fanBase × competitionInterest × formInterest × opponentDraw × weatherFactor × priceFactor))`, with all factors bounded. Let `priceFactor = exp(-elasticity × (price / referencePrice − 1))` and `gate = paid × ticketPrice`. This makes ticket pricing a decision and stadium size an upside limit. Facilities influence development, recovery and the attendance they support. Delivery odds use players, conditions and tactics.

### Illustrative 24-matchweek budget

Assume £250,000 starting cash, nine guaranteed home league fixtures, nine away and six weeks with no guaranteed league gate. Cup money and transfers sit outside this baseline.

| Item | Calculation | Season |
| --- | --- | ---: |
| Distributions and sponsorship | £26,000 × 24 | £624,000 |
| Home gates | 4,000 paid × £12 × 9 | £432,000 |
| Player payroll | £25,000 × 24 | −£600,000 |
| Staff, facilities and overhead | £8,000 × 24 | −£192,000 |
| Home operations | £7,000 × 9 | −£63,000 |
| Away travel | £4,000 × 9 | −£36,000 |
| **Operating surplus** | **£1,056,000 income less £891,000 costs** | **£165,000** |

This club earns £34,000 in a baseline home week, loses £11,000 away and costs £7,000 on a bye. A 30% fall in ticket receipts reduces the season surplus to **£35,400**. Display cash on hand, committed bids and spend, and the forecast balance. Flag a low reserve of roughly two weeks’ core costs (£66,000 in this example). When validating purchases and bids, cover reserved cash and the next unavoidable liabilities. Exclude uncertain forecast prizes or gates from spendable cash. If a club falls short, keep posting its obligations and flag the shortfall before approving new discretionary commitments. Use the same rules for AI and human clubs. Introduce the new economy between seasons and carry forward the previous closing balance once.

## 4. Player, pitch and conditions

### Player attributes

Store skills on a 1–100 scale with a dated version. Development and permanent decline change the base. Form, fitness and fatigue are separate. The scouting UI shows a grade or range and confidence for unknown attributes. Playing role is a label derived from a player’s skills. An all-rounder uses both batting and bowling profiles independently.

| Profile | Attributes | Match effect |
| --- | --- | --- |
| Batter | Defence, timing, shot judgement, placement, power, technique against pace, finger spin and wrist spin, running speed and running judgement, handedness | Defence and relevant technique suppress chances. Timing, placement and power weight scoring shots. Running changes rotation, twos and run-out decisions. |
| Pace bowler | Line/length accuracy, front-foot discipline, release speed, seam skill, swing skill, bounce and deception/variation, stamina, bowling arm | Movement and accuracy challenge defence. Discipline affects extras. Stamina affects late-spell effectiveness. |
| Spin bowler | Line/length accuracy, front-foot discipline, turn, drift, dip/flight, changes of pace and deception/variation, stamina, finger/wrist type and bowling arm | Turn, flight and variation challenge the relevant technique. Rough, wear, dew and stamina change that threat through the match. |
| Fielder | Catching, ground fielding/range, throwing and anticipation, preferred positions | The selected fielder converts reachable catches, saves runs or completes a run-out. Field settings trade boundary coverage for singles or catching opportunities. |
| Wicketkeeper | Takes against pace, takes against spin, reactions, stumping and standing-up skill | Changes edges held, stumping conversion and byes. Its contribution depends on the bowling style and position. |
| Readiness and growth | Form, fatigue, fitness, injury availability, consistency, potential, age and development history | Form has a small bounded influence. Consistency affects performance variability. Fatigue responds to workload and recovery. Potential governs development. Injury eligibility is resolved before selection. |

### Pitch and ground attributes

| Dimension | Model representation and behavior |
| --- | --- |
| Seam, turn, carry and bounce variation | Store separate surface grades with a forecast range. Movement helps a bowler who can exploit the surface. Variable bounce reduces predictability. Consistent carry can aid particular shots or bowling plans. |
| Rough, wear, moisture and hardness | Each pitch has a starting condition and a wear rate. Update from total legal deliveries and simulated drying or weather. Snapshot the prepared surface at lock. Rough can favor a spinner who can land the ball there. |
| Air, dew and light | Keep forecast and observed conditions separate. Air movement influences swing and drift. Dew can affect grip, fielding and the outfield. Weather and light also drive interruptions when rules permit. Seed condition transitions and record them in the match timeline. |
| Ball condition | Track age, type and applicable ball selection or replacement. A new ball changes the ball state. The worn surface stays worn. |
| Outfield and boundaries | Store outfield speed, surface wetness and boundary distance by direction. These change stopping a shot and the chance a well-struck ball reaches the rope. |

Ground preparation is a decision made before lock within a venue’s physical limits. Match Centre shows a public pitch report such as **new-ball movement likely** or **turn increasing through the afternoon**. Publish the report from the same condition state used by the simulation. The distinction between seam, turn, bounce, carry and outfield is grounded in cricket pitch assessment criteria. [ICC pitch and outfield assessment](https://images.icc-cricket.com/image/upload/prd/tv0xsnwchd1l8zgp0aba.pdf#page=4).

## 5. Match-engine specification

Use a seeded probability kernel to **propose** a delivery outcome and a versioned rules reducer to **adjudicate** it. The same code runs scheduled simulations, live play, offline mode and replay for a given engine version. Preset names such as *Green* or *Dry* expand into measurable grades. The score comes from adjudicated ball events, including extras.

### Inputs and derived values

- Skills and centered conditions use `z(x) = clamp((x − 50) / 50, −1, 1)`. Fatigue is `0…1`. In the initial model `rEffective = clamp(rBase + 4 × form + (1 − consistency/100) × matchShock, 1, 100)`. `form` is signed `−1…1`. Draw `matchShock` once per player per match from a seeded `−6…+6` range. Use effective ratings for active skills. Fatigue enters the contest as its own input. Initial in-match workload per six balls is `.030` for pace bowling, `.018` for spin bowling and `.016` for facing deliveries, multiplied by `1 − .35 z(stamina)` and added to fatigue. Apply per ball. A day’s end retains 65% of that in-match fatigue. Track longer-term fatigue separately across fixtures, with rest and medical decisions visible to managers.
- `vsStyle` is the batter’s appropriate technique skill. For pace, build `weapon = .35 speed + .30 seam + .20 swing + .15 bounce`. For spin, use `.40 turn + .25 drift + .20 dip + .15 flight`. Use normalized skills throughout.
- With the updated surface and ball state, set `Mpace = clamp(.50 effectiveSeam + .20 irregularBounce + .30 swingAvailability, −1, 1)`. Set `Mspin = clamp(.55 effectiveTurn + .25 rough + .20 irregularBounce − .35 dew, −1, 1)`. Center starting surface grades at zero. Use rough and dew as `0…1` additions. For an initial condition profile, `wear = clamp(legalDeliveries / 2160 × venueWearRate, 0, 1)` and `newness = clamp(1 − ballAgeInOvers / 25, 0, 1)`. For example, use `effectiveSeam = clamp(.70 surfaceSeam + .25 newness − .30 wear, −1, 1)`, `effectiveTurn = clamp(.75 surfaceGrip + .40 wear, −1, 1)` and `rough = clamp(startingRough + .45 wear, 0, 1)`. `swingAvailability` is the signed match condition for the current ball and air.
- `A` is the effective batting intent, signed `−1…1`. A manual setting supplies it directly. An adaptive plan uses `A = clamp(planIntent + .35 chaseUrgency − .15 protectTail, −1, 1)`. In a limited-overs chase, one default is `chaseUrgency = clamp((requiredRate − phaseReferenceRate) / max(1, phaseReferenceRate), −1, 1)`. Elsewhere its default is zero. Red-ball policies can supply fourth-innings urgency under an explicit draw strategy. `protectTail` is `1` only when that order is enabled and the non-striker or next batter is a marked tailender. Both AI and human plans use these inputs.
- `C` is field coverage for the chosen shot region, signed `−1…1` relative to a balanced preset. `shortRope = clamp((70 − boundaryMetres) / 20, −1, 1)` is a modeling baseline. `outfieldSpeed` is the centered effective outfield grade.

```text
B = .45 vsStyle + .35 defence + .20 judgement
E = .45 accuracy + .35 weapon + .20 deception
D = clamp(E − B + .30 M × (.65 + .35 weapon)
         + .15 batterFatigue − .20 bowlerFatigue, −1.25, 1.25)

S = .45 placement + .35 power + .20 timing
R = .55 runningSpeed + .45 runningJudgement
G = .35 outfieldSpeed + .35 shortRope − .30 C
```

`D` is the bowler’s edge on this delivery. The same turn helps a high-skill spinner more, and a batter’s spin technique offsets that advantage. Pitch variation, weak defence and fatigue affect the contest before a run is recorded.

### Delivery sequence

1. **Resolve the plan.** Take the striker, partner, bowler, keeper, field positions, match phase, ball age, readiness, pitch and attack intent from current state. Choose a line/length target, direction and shot region by the bowling and batting plans. Use risk inputs `0…1` for attacking the line and attempting a variation. Version the distributions behind presets.
2. **Choose legality.** Use a three-way softmax with base rates `pLegality[format, phase]` for ordinary legal ball, wide and no-ball. An illustrative T20 middle-over row is `[.976, .020, .004]`. Add `0`, `−.80 accuracy + .40 bowlerFatigue + .35 lineRisk + .25 gripLoss`, and `−.35 frontFootDiscipline + .45 bowlerFatigue + .25 variationRisk` to the three log-probabilities, respectively. This yields one classification. Grip loss is `0…1`. The laws reducer adjudicates conflicting infractions, including the precedence of a no-ball over a wide. A wide can have additional extras and relevant dismissals. A no-ball can still produce bat runs and permitted dismissals.
3. **Choose contact.** For an ordinary legal delivery, use the following logits over bat-run buckets and a wicket **chance**. A no-ball uses a contact branch with its run and dismissal rules. `softmax(log(p0[k]) + Δ[k])` means multiply each positive baseline by `exp(Δ[k])`, then divide by the sum. All seven probabilities then sum to one.

| Contact outcome | Starter T20 middle-overs `p0` | Adjustment to the log probability |
| --- | ---: | --- |
| Dot | .30 | `+.55D − .35A − .25S` |
| 1 | .35 | `−.05D − .15A + .25R + .15C` |
| 2 | .08 | `−.10D + .15A + .30R − .10C` |
| 3 | .01 | `−.10D + .10A + .50R − .10C` |
| 4 | .13 | `−.55D + .55A + .45S + .55G` |
| 6 | .06 | `−.75D + .85A + .65S + .40G` |
| Wicket chance | .07 | `+1.15D + .60A` |

4. **Resolve the chance or fielding play.** A wicket chance selects a candidate type from the delivered ball and shot region. Starter weights for direct wickets, outfield catches, keeper edges and stumping are `[.36, .48, .16, 0]` against pace and `[.30, .46, .18, .06]` against spin, subject to eligibility such as the keeper’s position and the batter leaving the crease. For an eligible direct wicket, apply the adjudicated outcome. For a potential catch or stumping, resolve the conversion with the starter curves below. A missed chance has a conditional scoring row, for example `.60/.30/.10` for dot/one/two on a dropped catch. When a free hit disallows the selected dismissal, apply the contact fallback. A fielding intervention changes the proposed result once, and the event records the actual outcome.
5. **Apply the rules and update state.** Save a typed event with delivered/valid-ball flags, bat runs, each extras type, completed runs for strike rotation, dismissed player and dismissal type, credited bowler/fielder, free-hit and ball-age state. Keep legal deliveries, batter balls faced, bowler concessions and innings time separate. The reducer uses competition rules for limits, wicket validity, overs, ball changes, bowler quotas, follow-on, declarations, Super Overs, targets and draws. It stops a successful chase at the proper winning delivery. It rolls workload, established partnerships, wear, ball age and time forward. Store accepted delivery events separately from readable commentary. [MCC Laws](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf), [ICC playing conditions by competition](https://www.icc-cricket.com/about/cricket/rules-and-regulations/playing-conditions).

For a conditional fielding action, use `P = sigmoid(logit(pBase) + adjustment)`, where `sigmoid(x) = 1 / (1 + exp(−x))` and `logit(p) = ln(p / (1 − p))`. Pick the actual fielder from the contact zone. Position fit is signed `−1…1`. Difficulty, deviation and added run risk are `0…1`. The grades in the adjustments are normalized.

| Action | Initial `pBase` | Adjustment |
| --- | ---: | --- |
| Hold a reachable outfield catch | .62 | `+1.00 catching + .45 positionFit − .85 difficulty` |
| Keeper holds an edge | .72 | `+.85 takesVsStyle + .35 reactions + .30 positionFit − .90 difficulty` |
| Keeper completes an eligible stumping | .68 | `+.85 stumping + .45 standingUp + .25 reactions − .70 difficulty` |
| Stop a reachable candidate ground boundary | .20 | `+.65 range + .40 groundFielding + .40 anticipation + .45 positionFit − .55 outfieldSpeed` |
| Let a qualifying untouched ball through for byes | .04 | `−.85 takesVsStyle − .35 reactions + .65 deviation` |
| Complete a run-out on an attempted run | .005 | `+.65 throwing + .35 groundFielding − .55 runningJudgement − .35 runningSpeed + .30 extraRunRisk` |

A reachable ground save starts with an initial 80/20 split between two and three runs. For a run-out, credit runs already completed and adjudicate the attempted run and dismissed batter individually. A missed stop uses the proposed boundary. Keeper takes, pad contact and wides have distinct extras paths.

### What those weights change

Hold all other inputs at neutral, use the T20 middle-over row, and assume 75% of wicket chances convert, with zero runs on missed chances in this calculation. This comparison uses the **contact kernel per legal delivery** with extras, boundary saves and separate run-outs left out of the arithmetic.

| Matchup | Bowler edge `D` | Batting intent `A` | Expected bat runs per legal ball | Dismissal probability |
| --- | ---: | ---: | ---: | ---: |
| Balanced matchup | 0.00 | 0.00 | 1.420 | 5.25% |
| Bowler better suited to conditions | +0.30 | 0.00 | 1.206 | 7.11% |
| Batter attacks that same matchup | +0.30 | +0.75 | 1.581 | 10.67% |

A strong dry-pitch spinner can suppress run rate and force more chances. An aggressive batter can regain scoring at higher wicket risk. A better spin technician can reduce `D` with no change in aggression. Those are tactical tradeoffs with visible effects. The figures are starting design values for the isolated example.

### Format, calibration and acceptance

- **T20 and One Day.** Set separate phase priors, competition field restrictions and bowling limits. T20 needs powerplay, middle and death profiles. One Day needs its own phase profiles, more value on middle-over rotation and correct ball handling for its rules version. Chase intent depends on required rate and wickets available.
- **First-class and Tests.** Use multiple innings, sessions and a match clock. Distinguish new and old ball, pitch wear, set batters, workload, declarations, follow-on and late draw/target incentives. Track the match clock separately from counted deliveries when adding interruptions. Pin each competition’s dataset and rule version. A weather-affected format needs a validated target method and a defined no-result policy.
- **Fit the baselines.** Use licensed Cricsheet JSON to estimate legality, runs, extras and dismissal frequencies by format, phase and conditions available in the data. Keep chronological whole-match holdouts and de-duplicate matches. Compare 10th/50th/90th percentile scores, wicket timing, boundary rates, extras, chase completion, draw rates and innings duration. Pool sparse competition groups toward format baselines. Fit against finalized events from the whole pipeline so fielding effects are not counted again against already adjudicated real runs. Ball-by-ball score data records outcomes. Measuring missed chances, seam, field positions or dew separately needs independently tagged data or retained design priors. [Cricsheet JSON fields](https://cricsheet.org/format/json/), [Data coverage and unavailable fields](https://cricsheet.org/contact/), [Cricsheet licensing](https://cricsheet.org/licensing/).
- **Release gates.** Every committed event reconciles the innings, player stats and legal-ball count. Test resume/replay at no-balls, free hits, session breaks, innings changes and competition endings. Run paired simulations with the same scenario inputs and seeds. Higher keeper skill should reduce keeper errors, spin technique should reduce spin dismissals, grip should help matched spin attacks, and attack should raise scoring and wicket risk when conditions are held fixed. Compare distributions across seeds and reject unexplained changes in format balance.
- **Version upgrades.** Store `engineVersion`, `balanceVersion`, `rulesVersion`, `ratingsVersion`, forecast seeds and accepted commands on the fixture. Migrate legacy aggregate skills into correlated role profiles with a seeded, reviewed mapping that preserves broad rank and role. Existing live fixtures finish under their original version. Roll out the calibrated model at an announced competition or season boundary.

## 6. Build order and additional features

| Release | Deliver | Check before widening access |
| --- | --- | --- |
| Accounts and a complete first week | Verified login and seat migration, practice path, dashboard, lineup and match views, schedule and notifications. | Two accounts claiming one seat gives one winner. A late join inherits the correct orders. A new manager can claim a club and reach a completed fixture without manual support. |
| Engine v2 and match centre | Attribute versions, pitch/ball/field interaction, event reducer, calibrated baselines and model diagnostics. | Reconcile every scorecard. Match reloads reproduce events. Weight changes meet the directional tests and holdout thresholds. |
| Economy, contracts and recruitment | Periodic wages, finance journal and forecast, stadium gates, contract renewals, scout confidence, bidding reservations and seasonal transition. | A bye charges one payroll. Sale and cash movements post once after retries. Stress-test AI club budgets, auction prices and promotions over several seasons. |
| Player life and tactical depth | Recovery and injuries, aging and retirement, academy graduates, staff specialties, per-format captains, field presets and bowling plans. | New prospects replace retirees at a sustainable rate. Conditions and development keep different player types valuable in different leagues and formats. |
| Longer-term improvements | Opposition analysis and board objectives, match/replay and season exports, commissioner audit tools, women’s and youth competitions, expanded tournament options, then qualified weather/DRS and richer match presentation. | Measure onboarding completion, table usability, long-running league retention, competitive balance and scheduler recovery before increasing complexity. |

The first playable production slice is a manager with an account taking an existing club through one complete matchweek. The detailed player and pitch model should be built and calibrated in parallel so that the initial choices already have meaningful cricket consequences.
