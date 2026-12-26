(function (root) {
  "use strict";

  const leagueNames = { T20: "Twenty20 League", ODI: "One Day League", FC: "First-Class League" };
  const columns = {
    matches: "Matches", innings: "Inns", runs: "Runs", average: "Avg", strikeRate: "SR",
    fours: "4s", sixes: "6s", balls: "Balls", notOuts: "NO", hundreds: "100s", fifties: "50s", nineties: "90s",
    score: "Runs", opponent: "Opponent", venue: "Venue", date: "Date", overs: "Overs",
    bowlingBalls: "Balls", wickets: "Wkts", bowlingAverage: "Avg", bowlingRuns: "Runs",
    fourWicketHauls: "4-Fers", fiveWicketHauls: "5-Fers", economy: "Econ", bowlingStrikeRate: "SR",
  };
  const batting = [
    ["Most Runs", "runs", "matches innings runs average strikeRate fours sixes"],
    ["Highest Scores", "score", "score balls fours sixes strikeRate opponent venue date", "battingScores"],
    ["Best Batting Average", "average", "matches innings runs notOuts average strikeRate"],
    ["Best Batting Strike Rate", "strikeRate", "matches innings runs balls strikeRate fours sixes"],
    ["Most Hundreds", "hundreds", "matches innings runs hundreds fifties"],
    ["Most Fifties", "fifties", "matches innings runs fifties hundreds"],
    ["Most Fours", "fours", "matches innings runs fours sixes strikeRate"],
    ["Most Sixes", "sixes", "matches innings runs sixes fours strikeRate"],
    ["Most Nineties", "nineties", "matches innings runs nineties"],
  ];
  const bowling = [
    ["Most Wickets", "wickets", "matches overs bowlingBalls wickets bowlingAverage bowlingRuns fourWicketHauls fiveWicketHauls"],
    ["Best Bowling Average", "bowlingAverage", "matches overs bowlingBalls wickets bowlingAverage bowlingRuns", "players", 1],
    ["Best Bowling", "wickets", "overs bowlingRuns wickets economy opponent venue date", "bowlingFigures"],
    ["Most 5 Wickets Haul", "fiveWicketHauls", "matches overs bowlingBalls wickets fourWicketHauls fiveWicketHauls"],
    ["Best Economy", "economy", "matches overs bowlingBalls bowlingRuns wickets economy", "players", 1],
    ["Best Bowling Strike Rate", "bowlingStrikeRate", "matches overs bowlingBalls wickets bowlingStrikeRate bowlingAverage", "players", 1],
  ];
  const metrics = [...batting, ...bowling];
  const rateColumns = new Set(["average", "strikeRate", "bowlingAverage", "economy", "bowlingStrikeRate"]);
  const rate = (total, count) => count > 0 ? total / count : null;
  const array = value => Array.isArray(value) ? value : [];
  const competitionKey = fixture => `${fixture.format}:${fixture.division ?? ""}`;
  const overs = balls => `${Math.floor(balls / 6)}.${balls % 6}`;
  const text = value => String(value ?? "").replace(/[&<>"']/g, character =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

  function collect(career, requestedSeason, requestedCompetition, clubId = career.managedClubId) {
    const archives = array(career.archives);
    const seasons = [career.season, ...archives.map(archive => archive.season)].sort((a, b) => b - a);
    const season = seasons.find(value => String(value) === String(requestedSeason)) ?? career.season;
    const fixtures = (season === career.season ? array(career.fixtures) : array(archives.find(archive => archive.season === season)?.fixtures))
      .filter(fixture => (fixture.kind === "league" || fixture.kind == null) && Object.hasOwn(leagueNames, fixture.format));
    const leagues = new Map();
    const tieredFormats = new Set(fixtures.filter(fixture => Number(fixture.division) > 1).map(fixture => fixture.format));
    for (const fixture of fixtures) {
      const key = competitionKey(fixture);
      const division = Number(fixture.division);
      const divisionLabel = tieredFormats.has(fixture.format);
      leagues.set(key, [key, leagueNames[fixture.format] + (division > 0 && divisionLabel ? ` · ${career.production ? "Tier" : "Division"} ${division}` : "")]);
    }
    const competitions = [...leagues.values()];
    const favorite = fixtures.find(fixture => fixture.format === "T20" && [fixture.homeId, fixture.awayId].includes(clubId));
    const competition = leagues.has(requestedCompetition) ? requestedCompetition : favorite ? competitionKey(favorite) : competitions[0]?.[0] ?? "";
    const teams = new Map(array(career.teams).map(team => [team.id, team]));
    const names = new Map(array(career.players).map(player => [player.id, player.name]));
    const all = new Map();
    const battingScores = [], bowlingFigures = [];
    let completed = 0;

    for (const fixture of fixtures) {
      if (!fixture.result?.innings?.length || competitionKey(fixture) !== competition) continue;
      completed++;
      const participants = new Set();
      const player = (id, club, name) => {
        const key = `${club}:${id}`;
        let row = all.get(key);
        if (!row) {
          row = { player: name ?? names.get(id) ?? "Unknown player", team: teams.get(club)?.name ?? "—",
            matches: 0, innings: 0, runs: 0, notOuts: 0, balls: 0, fours: 0, sixes: 0, hundreds: 0, fifties: 0, nineties: 0,
            bowlingBalls: 0, bowlingRuns: 0, wickets: 0, fourWicketHauls: 0, fiveWicketHauls: 0 };
          all.set(key, row);
        } else if (row.player === "Unknown player" && name) row.player = name;
        participants.add(row);
        return row;
      };
      for (const id of [fixture.homeId, fixture.awayId]) {
        for (const entry of array(fixture.result.lineups?.[id])) player(entry, id);
      }
      const context = club => ({
        opponent: teams.get(club === fixture.homeId ? fixture.awayId : fixture.homeId)?.name ?? "—",
        venue: teams.get(fixture.homeId)?.ground ?? "—",
        date: Number.isFinite(fixture.kickoffAt) ? new Date(fixture.kickoffAt).toISOString().slice(0, 10) : "—",
      });
      for (const innings of fixture.result.innings) {
        const battingTeam = innings.teamId;
        const bowlingTeam = innings.bowlingTeamId ?? (battingTeam === fixture.homeId ? fixture.awayId : fixture.homeId);
        for (const score of array(innings.batting)) {
          const row = player(score.id, battingTeam, score.name);
          if (!(score.started ?? Boolean(score.balls || score.runs || score.dismissal))) continue;
          const runs = score.runs ?? 0, balls = score.balls ?? 0, fours = score.fours ?? 0, sixes = score.sixes ?? 0;
          const notOut = !score.dismissal || /^not out$/i.test(score.dismissal);
          row.innings++;
          row.runs += runs;
          row.balls += balls;
          row.fours += fours;
          row.sixes += sixes;
          row.notOuts += Number(notOut);
          row.hundreds += Number(runs >= 100);
          row.fifties += Number(runs >= 50 && runs < 100);
          row.nineties += Number(runs >= 90 && runs < 100);
          battingScores.push({ player: row.player, team: row.team, score: runs, balls, fours, sixes,
            strikeRate: rate(100 * runs, balls), notOut, ...context(battingTeam) });
        }
        for (const figures of array(innings.bowling)) {
          const row = player(figures.id, bowlingTeam, figures.name);
          const balls = figures.balls ?? 0, runs = figures.runs ?? 0, wickets = figures.wickets ?? 0;
          if (!(balls || runs || wickets)) continue;
          row.bowlingBalls += balls;
          row.bowlingRuns += runs;
          row.wickets += wickets;
          row.fourWicketHauls += Number(wickets === 4);
          row.fiveWicketHauls += Number(wickets >= 5);
          if (wickets) bowlingFigures.push({ player: row.player, team: row.team, overs: overs(balls), wickets,
            bowlingRuns: runs, economy: rate(6 * runs, balls), ...context(bowlingTeam) });
        }
      }
      for (const row of participants) row.matches++;
    }

    const players = [...all.values()].map(row => ({ ...row,
      average: rate(row.runs, row.innings - row.notOuts), strikeRate: rate(row.runs * 100, row.balls),
      overs: overs(row.bowlingBalls), bowlingAverage: rate(row.bowlingRuns, row.wickets),
      economy: rate(row.bowlingRuns * 6, row.bowlingBalls), bowlingStrikeRate: rate(row.bowlingBalls, row.wickets),
    }));
    return { season, seasons, competition, competitions, completed, players, battingScores, bowlingFigures };
  }

  function leaderboard(data, index = 0) {
    const [label, key, layout, source = "players", direction = -1] = metrics[index] ?? batting[0];
    const entries = array(data[source]).filter(row => Number.isFinite(row[key]) &&
      (rateColumns.has(key) || row[key] > 0));
    entries.sort((a, b) => direction * (a[key] - b[key]) ||
      (source === "bowlingFigures" ? a.bowlingRuns - b.bowlingRuns : source === "battingScores" ? a.balls - b.balls : 0) ||
      ((b.runs ?? 0) - (a.runs ?? 0)) || a.player.localeCompare(b.player) || a.team.localeCompare(b.team));
    return { label, keys: ["player", "team", ...layout.split(" ")], entries };
  }

  function options(choices, selected) {
    return choices.map(([value, label]) => `<option value="${text(value)}"${String(value) === String(selected) ? " selected" : ""}>${text(label)}</option>`).join("");
  }

  function statisticButtons(label, group, offset, selected) {
    const buttons = group.map(([title], index) => {
      const value = offset + index;
      return `<button type="button" data-season-statistic="${value}" aria-pressed="${value === selected}">${text(title)}</button>`;
    }).join("");
    return `<div><p class="metric-label">${text(label)}</p><div class="segmented" role="group" aria-label="${text(label)} statistics">${buttons}</div></div>`;
  }

  function render(data, metric, clubName, teamOnly) {
    const { label, keys, entries } = leaderboard(data, metric);
    const mine = Boolean(clubName && teamOnly);
    const rows = mine ? entries.filter(row => row.team === clubName) : entries;
    const scope = clubName ? `<div class="segmented" role="group" aria-label="Teams in the table">
      <button type="button" data-season-stats-team="all" aria-pressed="${!mine}">All teams</button>
      <button type="button" data-season-stats-team="mine" aria-pressed="${mine}">My team</button>
    </div>` : "";
    const filters = `<div class="form-grid">
      <label class="field"><span>Season</span><select name="season">${options(data.seasons.map(season => [season, `Season ${season}`]), data.season)}</select></label>
      <label class="field"><span>League</span><select name="competition"${data.competitions.length ? "" : " disabled"}>${options(data.competitions, data.competition)}</select></label>
    </div>`;
    const cell = (row, key) => {
      const value = row[key];
      if (value == null) return "—";
      if (rateColumns.has(key)) return value.toFixed(2);
      return text(key === "score" && row.notOut ? `${value}*` : value);
    };
    const summary = data.completed ? `${data.completed} completed league ${data.completed === 1 ? "match" : "matches"}` : "";
    return `<section class="card"><div class="section-header"><h2>Season statistics</h2>${summary ? `<small>${text(summary)}</small>` : ""}</div>${filters}${scope}
        ${statisticButtons("Batting", batting, 0, metric)}${statisticButtons("Bowling", bowling, batting.length, metric)}</section>
      <section class="card"><div class="section-header"><h2>${text(label)}</h2></div>
        ${rows.length ? `<div class="table-wrap" tabindex="0"><table aria-label="${text(label)}"><thead><tr>${keys.map(key => `<th scope="col">${text(columns[key] ?? (key === "player" ? "Player" : "Team"))}</th>`).join("")}</tr></thead>
          <tbody>${rows.map(row => `<tr${row.team === clubName ? ' class="highlight-row"' : ""}>${keys.map(key => key === "player" ? `<th scope="row">${cell(row, key)}</th>` : `<td>${cell(row, key)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
          : `<p class="empty-state">${data.completed ? (mine ? "Your team has no qualifying figures in this table yet." : "No qualifying figures for this statistic yet.") : "Stats will appear when a league match finishes."}</p>`}
      </section>`;
  }

  function mount(host, state, load, revision, clubName) {
    if (!host) return;
    state.metric ??= 0;
    const paint = () => { host.innerHTML = render(state.data, state.metric, clubName, state.teamOnly); };
    function update(focus) {
      const { season, competition } = state;
      const query = JSON.stringify([revision, season, competition]);
      if (revision != null && state.query === query && state.data) { paint(); return; }
      if (state.request?.query !== query) {
        state.request = { query, result: Promise.resolve().then(() => load(season, competition)) };
      }
      const request = state.request;
      if (!host.innerHTML) {
        if (state.data) paint();
        else host.innerHTML = '<p class="empty-state" role="status">Loading season statistics…</p>';
      }
      request.result.then(data => {
        if (state.request !== request || !host.isConnected) return;
        const restoreFocus = focus && host.contains(globalThis.document?.activeElement);
        Object.assign(state, { data, query, request: null });
        paint();
        if (restoreFocus) host.querySelector('[name="' + focus + '"]')?.focus();
      }).catch(error => {
        if (state.request !== request || !host.isConnected) return;
        state.request = null;
        host.innerHTML = `<p class="empty-state" role="alert">${text(error.message || "Statistics are unavailable.")}</p>`;
      });
    }
    host.onclick = event => {
      const button = event.target.closest("button[data-season-statistic], button[data-season-stats-team]");
      if (!button || !host.contains(button)) return;
      const { seasonStatistic, seasonStatsTeam } = button.dataset;
      let selector;
      if (seasonStatistic !== undefined) {
        state.metric = Number(seasonStatistic);
        selector = `[data-season-statistic="${state.metric}"]`;
      } else {
        state.teamOnly = seasonStatsTeam === "mine";
        selector = `[data-season-stats-team="${state.teamOnly ? "mine" : "all"}"]`;
      }
      paint();
      host.querySelector(selector)?.focus();
    };
    host.onchange = event => {
      const control = event.target;
      if (control.name === "season" || control.name === "competition") {
        state[control.name] = control.value;
        update(control.name);
      }
    };
    update();
  }

  const api = { collect, leaderboard, mount };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CricketCompetitionStats = api;
})(globalThis);
