# Creasecraft

Creasecraft is an original cricket manager with offline careers, five-day Test series, private online leagues, and one-match rooms.

## Play locally

Open `index.html` in Chrome or Edge for domestic careers and Test series. Progress saves in the browser. You can also run the server below if your browser blocks file-based storage. Open the same file or server address in the same browser profile to resume that save.

1. Choose one of eight fictional clubs in **Club Office** before the opening match.
2. Open **Squad & XI** to set the batting order, wicketkeeper, bowling priorities, batting intent, toss preference and home pitch for each domestic format.
3. Open **Match Centre** to play ball by ball, advance an over or session, or simulate to the finish. Use **Complete round** to settle the match and simulate the other fixtures. When your club has a bye, advance the other fixtures from **Overview**.
4. Develop and rest players in **Training**, scout and sign free agents in **Recruitment**, and upgrade your ground, academy and training centre in **Club Office**.
5. Follow scorecards in **Fixtures**, divisional standings in **League Tables**, brackets in **Cups**, and player figures and champions in **Records**. Start the next season from **Overview**.

### Domestic competitions

A new season schedules 86 fixtures across 24 rounds. The First-Class Championship, Twenty20 League and 50-over One Day League each have two divisions of four clubs. Clubs play every divisional opponent home and away in each format. The First-Class Championship awards 16 points for a win, eight for a tie and five for a draw. Wins and the runs-per-wicket quotient break ties on points. The Division Two champion replaces the bottom Division One club across all domestic leagues next season. Existing careers keep their current fixtures and add first-class and cup rounds before adopting the new calendar.

All eight clubs enter the Twenty20 Cup and One Day Cup at the quarter-finals. A tied match goes to a Super Over, with a bowl-out fallback if three Super Overs also tie. Winners advance through the bracket. Each champion earns £45,000 and each runner-up earns £15,000.

### First-class and Test cricket

First-class fixtures run for up to four days. Open **Test Cricket** to choose two national sides with fictional rosters, decide which side to manage, select your XI, and play a series of one, two, three or five five-day Tests. Each side can bat twice. The simulation allocates 90 six-ball overs per day across three sessions and counts legal deliveries toward the match clock. It supports declarations, a follow-on with a first-innings lead of at least 150 runs in first-class cricket or 200 runs in Tests, and a new ball after 80 overs. The match can finish with a win, draw or tie.

### Player auctions

In **Player Auctions**, choose **Open auction** before starting your club match. Review the lots and place a bid at or above the displayed minimum, or pass. Rival clubs can bid and counteroffer. Sell an eligible squad player by selecting a reserve price and choosing **Add to auction**. The transfer settles through club budgets, the ledger and the squads. Finish the lots or select **Pass remaining lots** before advancing the round. Auctions belong to the offline domestic career.

## Run the online game

The [React/Vite and PostgreSQL platform guide](packages/platform/README.md) covers staging, importing online leagues, and transferring local career saves.

With Node.js 20 or newer installed, run this command from the project folder.

```sh
node server.js
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). To test two managers on one machine, use separate browser profiles or different browsers.

For remote play, both players use the same reachable HTTPS address. Put a TLS-terminating reverse proxy in front of Node, preserve the original `Host` header and set `CREASECRAFT_SECURE_COOKIES=1` for the Node process. Leave Node bound to loopback when the proxy runs on the same machine.

### Online career with friends

1. In **Online Career**, create a named league, choose a club and a matchweek length, then share the league invite with your friends. Up to eight managers can claim different clubs. The game runs unclaimed clubs.
2. Save your private club access key when you claim a club. The browser keeps you signed in. Use the key to resume from another browser or replace it in league settings. Signing in through an access key replaces that club's previous browser session.
3. The host starts the season. Once a fixture opens, set your XI and tactics and mark your team ready. When two friends meet, both must be ready. The fielding manager advances play and the batting manager controls batting intent. Fixtures against unclaimed clubs also support quick simulation.
4. The server completes unfinished matches at the displayed deadline and opens the next matchweek. The host can advance early once managers' fixtures are complete and active lots have settled. Follow both divisions, cup brackets, completed scorecards and promotion in the same career. The host can start the next season from the offseason screen.
5. In the league's **Auctions** tab, open the market to bid on free agents or list an eligible squad player. Friends can outbid each other. A leading bid reserves funds and a squad place until that lot closes. The highest accepted bid settles automatically into both clubs' rosters and financial ledgers. Late bids can extend a lot without passing the matchweek deadline.

League schedules, matches and auctions are saved server-side under `online-data/leagues/`. They survive restart, and the server checks overdue rounds after startup. Back up this directory with the server stopped and use one server process per data directory.

### Quick online match

In **Quick Online Match**, create a room in T20, One Day, First-Class or Test and share its invite. Choose separate teams, then select **Ready to play** in both browsers. The server keeps score, tactics and commentary synchronized. Single-match rooms save under `online-data/` alongside the shared career data.

## Research and feature coverage

| Reference | Publicly documented workflows | Current coverage and open features |
| --- | --- | --- |
| Battrick | Scheduled multiplayer fixtures, team orders, leagues and cups, finances, training, youth and auctions. [Official rules](https://www.battrick.org/ol/rules.asp?item=0) | Private multiplayer careers support scheduled fixtures, cups, club management and competitive auctions. |
| From the Pavilion | Assistant selection, saved format orders, fixture conditions, individual training, fatigue, transfer auctions and youth competitions. [Official manual](https://www.fromthepavilion.org/rules.htm) | Assistant selection, format orders, pitch, training, fatigue, online leagues and live auctions are playable. Youth fixtures remain open. |
| Stumped | Scheduled play, market, staff, grounds, finances, orders and live ball events. [Original game listing](https://www.pbm.com/~lindahl/pbm_list/descriptions/1398346413.9466.html) | The transfer market, grounds, finances, match orders and commentary are playable. Staff hiring and detailed delivery and shot modeling remain open. |
| Cricket Coach 2014 | Format preferences, saved XIs, assistant selection, match tactics, career stats and editable competitions. [Official game page](https://cricketcoachgame.com/g_cc2014.php) | Format XIs, assistant selection, tactics and career stats are playable. World editing and match visualization remain open. |
| Cricket Captain | Match highlights, coaching, contracts and records, plus standalone competitions and online play. [Official manual](https://www.childishthings.com/files/CC2013_PC_Manual.pdf), [Cricket Captain 2026](https://store.steampowered.com/app/4756480/Cricket_Captain_2026/) | Multi-innings cricket, standalone Test series, live play, fast simulation and head-to-head matches are playable. International careers and 3D highlights remain open. |
| Wicket Cricket Manager | Offline T20 career, divisions, board goals, live tactics, player recruitment, academy and commercial management. [Publisher listing](https://play.google.com/store/apps/details?id=com.playt20manager) | Offline careers, promotion, cups, live batting and bowling choices, recruitment and club finances are playable. Contract negotiations, field positions, DRS and commercial deals remain open. |

Public manuals and publisher descriptions established observable workflows. Creasecraft uses original fictional clubs, players, interface and simulation. The MIT-licensed [cricket_manager prototype](https://github.com/jotter91/cricket_manager) and [IPL Auction Simulator](https://github.com/Sanjeev2007/IPL-Auction-Simulator) were reviewed as reference projects. Creasecraft ships its own JavaScript.

## Rules and simulation

MCC laws informed innings, declarations and the follow-on. ICC playing conditions informed the five-day Test format and cup Super Overs. ECB's County Championship is a reference for tiered first-class competition. Creasecraft uses its own domestic points, movement and knockout rules. [MCC Laws 13–15](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf#page=22), [ICC Test playing conditions](https://images.icc-cricket.com/image/upload/prd/a8114zro5tkioifz0jqg.pdf#page=22), [ICC Super Over procedure](https://images.icc-cricket.com/image/upload/prd/igqt8cceiusrtat0ru5u.pdf#page=100), [ECB division format](https://www.ecb.co.uk/news/4368677/rothesay-county-championship-format-to-be-retained-following-pccs-vote).

- `engine.js` resolves deliveries from player skills, form, fatigue, pitch, batting intent, innings phase and chase pressure. Its seeded random state lets you resume a match mid-over.
- `career.js` handles domestic scheduling, tables, brackets, club management and player records.
- `international.js` runs local Test series. `auction.js` runs the domestic transfer auction.
- `server.js` owns online credentials and persisted updates. `league.js` and `league-auction.js` run shared careers, their matchweek deadlines and auctions. `online.js` and `league-ui.js` connect the browser to those systems.
- `app.js` renders the interface and saves local play.

The match probabilities are hand-tuned. A professional calibration pass should compare held-out match data by format, phase and conditions, including scoring distributions, wicket rates, extras, boundary rates and the share of multi-day games ending in draws. The multi-day clock uses fixed daily overs and omits weather interruptions and lost-time adjustments. [Cricsheet data and licensing](https://cricsheet.org/licensing/).
