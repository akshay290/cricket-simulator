"use strict";

const engine = globalThis.CricketEngine;
const model = globalThis.CricketCareer;
const international = globalThis.CricketInternational;
const auction = globalThis.CricketAuction;
const online = globalThis.CricketOnline;
const leagueUI = globalThis.CricketLeagueUI;
const production = globalThis.CreasecraftProduction;
const saveKey = "creasecraft-career-v1";
const intents = ["Defensive", "Cautious", "Balanced", "Positive", "Aggressive"];
const pitches = ["Balanced", "Green", "Dry", "Flat"];
const fieldPresets = ["balanced", "attacking", "boundary"];
const routes = ["overview", "squad", "match", "fixtures", "tables", "cups", "records", "training", "recruitment", "auction", "office", "international", "online", "league", ...(production ? ["matchweek", "account"] : []), ...(production?.renderLab ? ["delivery-lab"] : [])];
const formatName = { T20: "Twenty20", ODI: "One Day", FC: "First-Class", TEST: "Test" };
const domesticFormats = ["T20", "ODI", "FC"];
const moneyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const view = document.querySelector("#view");
const toast = document.querySelector("#toast");
const leagueScheduleBar = document.createElement("section");
leagueScheduleBar.className = "league-schedule-bar";
leagueScheduleBar.setAttribute("aria-label", "League clock and calendar");
leagueScheduleBar.hidden = true;
view.before(leagueScheduleBar);
const leagueDateOptions = { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const leagueScheduleFormat = new Intl.DateTimeFormat("en-GB", leagueDateOptions);
const leagueClockFormat = new Intl.DateTimeFormat("en-GB", { ...leagueDateOptions, year: "numeric", second: "2-digit" });
let displayedLeagueClock = null;
let leagueScheduleMarkup = "";
const demoClockSpeeds = [1, 2, 3, 5, 10, 20, 50, 100, 1000];
let changingDemoClock = false;
let demoClockChange = 0;

let saveAvailable = true;
let messageTimer;
let state = loadGame();
let squadFormat = nextFixture()?.format || "T20";
let listFormat = "All";
let leagueFormat = nextFixture()?.format || "T20";
let leagueDivision = null;
let cupId = "t20-cup";
let auctionListId = "";
let competitionFilter = "All";
let testSetup = { home: "eng", away: "aus", control: "home", tests: "3", intent: "Cautious", pitch: "home", toss: "auto" };
let onlineSetup = { format: "T20", team: "", pitch: "Balanced", hostName: "", joinName: "", code: "" };
let onlineCatalog;
let onlineRoom;
let onlineBusy = false;
let onlinePolling = false;
let onlineOffline = false;
let onlineCheckedCode;
const leagueClient = {
  catalog: null, lobby: null, snapshot: null, accessKey: null, account: null, squadFormat: null,
  founding: null, foundingCheckedAt: 0, foundingClockAt: 0, snapshotClockAt: 0,
  error: "", busy: false, polling: false, unavailable: false
};
let onlyClub = true;

function loadGame() {
  try {
    const raw = globalThis.CreasecraftSaveStore
      ? globalThis.CreasecraftSaveStore.load()
      : localStorage.getItem(saveKey);
    const data = JSON.parse(raw);
    if (data?.career && data?.plans) {
      model.hydrateCareer(data.career);
      if (production) model.enableProduction(data.career);
      return data;
    }
  } catch {
    saveAvailable = false;
  }
  const career = model.createCareer(undefined, { production: Boolean(production) });
  model.selectClub(career, career.teams[0].id);
  return { career, plans: {}, match: null };
}

function saveGame() {
  try {
    const raw = JSON.stringify(state);
    if (globalThis.CreasecraftSaveStore) saveAvailable = globalThis.CreasecraftSaveStore.save(raw);
    else {
      localStorage.setItem(saveKey, raw);
      saveAvailable = true;
    }
  } catch {
    saveAvailable = false;
  }
}

function exportCareer() {
  const file = new Blob([JSON.stringify({ kind: "creasecraft-career", version: 1, save: state })], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "creasecraft-career.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importCareer(file) {
  if (!file) return false;
  if (file.size > 16 * 1024 * 1024) throw new Error("This career file is too large.");
  let incoming;
  try {
    const data = JSON.parse(await file.text());
    incoming = data?.kind === "creasecraft-career" && data.version === 1 ? data.save : null;
    const career = incoming?.career;
    if (!incoming?.plans || !Array.isArray(career?.teams) || !Array.isArray(career?.players) || !Array.isArray(career?.fixtures)
      || !Number.isSafeInteger(career.season) || !Number.isSafeInteger(career.round)
      || !career.teams.some(team => team.id === career.managedClubId)) {
      throw new Error("Invalid career.");
    }
    model.hydrateCareer(career);
    if (production) model.enableProduction(career);
  } catch {
    throw new Error("Choose a valid Creasecraft career export.");
  }
  if (!window.confirm("Replace the local career in this browser with the imported career?")) return false;
  const previous = { state, squadFormat, leagueFormat };
  try {
    state = incoming;
    squadFormat = nextFixture()?.format || "T20";
    leagueFormat = squadFormat;
    render();
  } catch {
    ({ state, squadFormat, leagueFormat } = previous);
    throw new Error("This career could not be loaded.");
  }
  showMessage("Career loaded.");
  return true;
}

function showMessage(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function money(value) {
  return moneyFormat.format(value ?? 0);
}

function auctionResultText(value) {
  return value.replace(/( for |'s )£(\d[\d,]*)(?=(?: reserve)?\.$)/,
    (_, prefix, amount) => prefix + money(Number(amount.replaceAll(",", ""))));
}

function club(id = state.career.managedClubId) {
  return model.getClub(state.career, id);
}

function nextFixture() {
  return model.getNextFixture(state.career);
}

function seasonFinished() {
  return model.isSeasonComplete(state.career);
}

function managedDivision() {
  return model.getDivision(state.career, club().id);
}

function currentPlan(format = squadFormat, id = state.career.managedClubId) {
  const key = `${id}-${format}`;
  return { intent: "Balanced", toss: "auto", pitch: "Balanced", keeperId: "", bowlers: [], fieldPreset: "balanced", ...state.plans[key] };
}

function updatePlan(change) {
  ensureOrdersEditable(squadFormat);
  state.plans[`${club().id}-${squadFormat}`] = { ...currentPlan(), ...change };
}

function ownFixture(fixture) {
  return fixture.homeId === club().id || fixture.awayId === club().id;
}

function opposition(fixture) {
  return club(fixture.homeId === club().id ? fixture.awayId : fixture.homeId);
}

function teamName(id) {
  return club(id)?.name ?? international.nations.find(nation => nation.id === id)?.name ?? "—";
}

function sideInfo(id) {
  return club(id) ?? international.nations.find(nation => nation.id === id);
}

function initials(team) {
  return team?.shortName ?? team?.name?.split(" ").map(word => word[0]).join("").slice(0, 3) ?? "CC";
}

function crest(team) {
  const color = /^#[0-9a-f]{6}$/i.test(team?.color) ? team.color : "#315b46";
  return `<span class="club-crest" style="--club-color:${color}" aria-hidden="true">${esc(initials(team))}</span>`;
}

function badge(label, tone = "") {
  return `<span class="badge ${tone}">${esc(label)}</span>`;
}

function action(label, name, classes = "secondary", value = "", disabled = false, accessibleLabel = "") {
  return `<button type="button" class="button ${classes}" data-action="${esc(name)}" data-value="${esc(value)}"${disabled ? " disabled" : ""}${accessibleLabel ? ` aria-label="${esc(accessibleLabel)}"` : ""}>${esc(label)}</button>`;
}

function link(label, to, classes = "secondary") {
  return `<a href="#${to}" class="button ${classes}">${esc(label)}</a>`;
}

function heading(kicker, title, description = "", actions = "") {
  return `<div class="page-header"><div><p class="eyebrow">${esc(kicker)}</p><h1>${esc(title)}</h1>${description ? `<p class="page-description">${esc(description)}</p>` : ""}</div>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`;
}

function section(title, detail = "") {
  return `<div class="section-header"><h2>${esc(title)}</h2>${detail}</div>`;
}

function metric(label, value, detail = "") {
  return `<article class="metric"><p class="metric-label">${esc(label)}</p><strong class="metric-value">${esc(value)}</strong>${detail ? `<small>${esc(detail)}</small>` : ""}</article>`;
}

function select(key, options, selected, label) {
  return `<select data-input="${esc(key)}" aria-label="${esc(label)}">${options.map(option => {
    const [value, text] = Array.isArray(option) ? option : [option, option];
    return `<option value="${esc(value)}"${String(value) === String(selected) ? " selected" : ""}>${esc(text)}</option>`;
  }).join("")}</select>`;
}

function table(headers, rows, label) {
  return `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(label)}"><table><thead><tr>${headers.map(head => `<th scope="col">${esc(head)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

function empty(text) {
  return `<p class="empty-state">${esc(text)}</p>`;
}

function resultText(fixture) {
  const text = fixture.result?.text ?? "Scheduled";
  const tieBreak = fixture.result?.tieBreak;
  if (!tieBreak || !fixture.result.advanceId) return text;
  const method = tieBreak.type === "super-over" ? "Super Over" : tieBreak.type === "bowl-out" ? "bowl-out" : typeof tieBreak === "string" ? tieBreak : "";
  return `${text} · ${teamName(fixture.result.advanceId)} ${fixture.stage === "final" ? "win the cup" : "advance"}${method ? ` (${method})` : ""}`;
}

function formatTabs(input, selected, allowAll = false) {
  const options = domesticFormats.map(format => [format, formatName[format]]);
  if (allowAll) options.unshift(["All", "All formats"]);
  return `<div class="tabs" aria-label="Competition format">${options.map(([value, title]) => `<button type="button" data-action="${input}" data-value="${value}" aria-pressed="${selected === value}" class="${selected === value ? "active" : ""}">${title}</button>`).join("")}</div>`;
}

function overviewData() {
  const career = state.career;
  const team = club();
  const fixture = nextFixture();
  const activeFormat = fixture?.format ?? model.currentFormat(career) ?? "T20";
  const standings = model.standings(career, activeFormat);
  const rank = standings.findIndex(row => row.teamId === team.id);
  const past = career.fixtures.filter(item => item.result && ownFixture(item)).slice(-5).reverse();
  const squad = model.getSquad(career);
  const recent = career.inbox.filter(entry => !entry.clubId || entry.clubId === team.id).slice(0, 3);

  const button = (label, target, tone = "secondary", command = false) => ({ label, target, tone, command });
  const hero = fixture ? {
    label: `${state.match ? "Match centre" : "Next fixture"} · Round ${fixture.round}`,
    title: team.name,
    opponent: opposition(fixture).name,
    detail: `${formatName[fixture.format]} · ${fixture.homeId === team.id ? "Home" : "Away"} · ${club(fixture.homeId).ground ?? club(fixture.homeId).city}`,
    buttons: [button(state.match ? "Resume match →" : production ? "Prepare matchweek →" : "Open match centre →",
      production && !state.match ? "matchweek" : "match", "primary"), button("Set your XI", "squad")],
  } : seasonFinished() ? {
    label: `Season ${career.season}`,
    title: "Season complete",
    detail: "Review the final tables, then start the next campaign.",
    buttons: [button("Start next season →", "new-season", "primary", true), button("Final tables", "tables")],
  } : {
    label: `Round ${career.round}`,
    title: "Free matchweek",
    detail: "Your club has no fixture in this round.",
    buttons: [button("Advance round →", "skip-round", "primary", true), button("View cup brackets", "cups")],
  };
  const form = past.map(item => {
    const winner = item.result.winnerId ?? item.result.result?.winnerId;
    return {
      id: item.id,
      label: winner == null ? (item.result.type === "draw" ? "D" : "T") : winner === team.id ? "W" : "L",
      tone: winner === team.id ? "good" : winner == null ? "" : "bad",
    };
  });
  return {
    club: team.name,
    description: `${team.ground ?? team.city} · Division ${managedDivision()} · Season ${career.season}`,
    buttons: [
      ...(career.season === 1 && career.round === 1 && !state.match ? [button("Choose club", "office", "ghost")] : []),
      button("View fixtures", "fixtures"),
    ],
    hero,
    metrics: [
      [`${formatName[activeFormat]} Standing`, standings[rank]?.played ? `#${rank + 1}` : "—", `${standings[rank]?.points ?? 0} pts · ${standings[rank]?.played ?? 0} played`],
      ["Club Balance", money(team.budget), "Available funds"],
      ["Senior Squad", squad.length, `${model.getLineup(career, team.id, activeFormat).length} selected for ${activeFormat}`],
    ],
    form,
    results: past.map(item => ({ id: item.id, round: item.round, format: item.format, opponent: opposition(item).name, result: resultText(item) })),
    inbox: recent.map(item => String(item.message ?? item.text ?? item.title ?? item)),
  };
}

function overview() {
  const { club, description, buttons, hero, metrics, form, results, inbox } = overviewData();
  const controls = list => list.map(({ label, target, tone, command }) =>
    command ? action(label, target, tone) : link(label, target, tone)).join("");
  return `${heading("Club Overview", club, description, controls(buttons))}
    <section class="hero matchday-hero"><div class="hero-content">
      <p class="eyebrow hero-eyebrow">${hero.opponent ? '<span class="status-dot"></span> ' : ""}${esc(hero.label)}</p>
      <h2>${esc(hero.title)}${hero.opponent ? `<br><span>vs ${esc(hero.opponent)}</span>` : ""}</h2>
      <p class="hero-meta">${esc(hero.detail)}</p><div class="actions">${controls(hero.buttons)}</div>
    </div></section>
    <div class="metric-grid">
      ${metrics.map(values => metric(...values)).join("")}
      <article class="metric"><p class="metric-label">Recent Form</p><div class="form-badges">${form.length ? form.map(item => badge(item.label, item.tone)).join(" ") : badge("Season opener")}</div><small>${form.length ? "Most recent first" : "Awaiting first result"}</small></article>
    </div>
    <div class="dashboard-grid">
      <section class="card">${section("Recent results", link("Fixtures →", "fixtures", "ghost"))}
        ${results.length ? table(["Round", "Opponent", "Result"], results.map(item => `<tr><td>${item.round} <small>${esc(item.format)}</small></td><td>${esc(item.opponent)}</td><td>${esc(item.result)}</td></tr>`), "Recent results") : empty("Your scorecards will appear here after the opening round.")}
      </section>
      <section class="card">${section("Club inbox", link("Club office →", "office", "ghost"))}
        ${inbox.length ? `<ul class="activity-list">${inbox.map(item => `<li>${esc(item)}</li>`).join("")}</ul>` : empty("Club updates will appear here as the season progresses.")}
      </section>
    </div>`;
}

function squadView() {
  const career = state.career;
  const team = club();
  const squad = model.getSquad(career);
  const xi = model.getLineup(career, team.id, squadFormat);
  const ids = xi.map(player => player.id);
  const plan = currentPlan();
  const row = player => {
    const index = ids.indexOf(player.id);
    return `<tr><td>${index >= 0 ? index + 1 : "—"}</td><td><a class="player-link" href="#player/${esc(player.id)}"><strong>${esc(player.name)}</strong></a></td><td>${esc(player.role)}</td>
      <td>${player.batting}</td><td>${player.bowling}</td><td>${player.fielding}</td><td>${player.keeping}</td><td>${Math.round(player.fatigue)}%</td>
      <td><div class="actions compact-actions">${index < 0 ? action("Select", "xi-add", "secondary", player.id, ids.length >= 11) : [
        action("↑", "xi-up", "ghost", player.id, index === 0, `Move ${player.name} up the batting order`),
        action("↓", "xi-down", "ghost", player.id, index === ids.length - 1, `Move ${player.name} down the batting order`),
        action("Remove", "xi-remove", "ghost", player.id)
      ].join("")}</div></td></tr>`;
  };
  const bowlerOptions = [["", "Automatic"], ...xi.map(player => [player.id, `${player.name} · ${player.bowling}`])];
  const field = (label, control) => `<label class="field"><span>${esc(label)}</span>${control}</label>`;

  return `${heading("Team Selection", "Squad & playing XI", "Set your batting order and match plan for each format.", link("Match centre →", "match"))}
    ${formatTabs("squad-format", squadFormat)}
    <section class="card">${section("Batting order", `<div class="actions">${badge(`${xi.length} / 11 selected`)}${action("Assistant selection", "auto-xi")}</div>`)}
      ${table(["Order", "Player", "Role", "BAT", "BWL", "FLD", "WK", "Fatigue", "Selection"], [...xi, ...squad.filter(player => !ids.includes(player.id))].map(row), "Playing XI and reserves")}
    </section>
    <section class="card">${section("Match orders")}
      <div class="form-grid">
        ${field("Batting intent", select("plan-intent", intents, plan.intent, "Batting intent"))}
        ${field("If you win the toss", select("plan-toss", [["auto", "Read conditions"], ["bat", "Bat first"], ["bowl", "Bowl first"]], plan.toss, "Toss preference"))}
        ${field("Home pitch", select("plan-pitch", pitches, plan.pitch, "Home pitch"))}
        ${field("Wicketkeeper", select("plan-keeper", [["", "Best available"], ...xi.map(player => [player.id, `${player.name} · ${player.keeping}`])], plan.keeperId, "Wicketkeeper"))}
        ${Array.from({ length: 5 }, (_, index) => field(`Bowling priority ${index + 1}`, select(`plan-bowler-${index}`, bowlerOptions, plan.bowlers[index] ?? "", `Bowling priority ${index + 1}`))).join("")}
      </div>
    </section>`;
}

function competitionName(fixture) {
  return model.getCompetitions(state.career).find(item => item.id === fixture.competitionId)?.name ?? formatName[fixture.format];
}

function fixturesView() {
  const competitions = model.getCompetitions(state.career);
  const fixtures = state.career.fixtures.filter(fixture => (listFormat === "All" || fixture.format === listFormat)
    && (competitionFilter === "All" || fixture.competitionId === competitionFilter) && (!onlyClub || ownFixture(fixture)));
  return `${heading("Season Schedule", "Fixtures & results", `Season ${state.career.season}`)}
    <div class="filter-bar">${formatTabs("fixture-format", listFormat, true)}<div class="actions">${select("fixture-competition", [["All", "All competitions"], ...competitions.map(item => [item.id, item.name])], competitionFilter, "Filter by competition")}<label class="checkbox"><input type="checkbox" data-input="only-club" ${onlyClub ? "checked" : ""}> My club only</label></div></div>
    <section class="card">${section("Season fixtures")}
      ${fixtures.length ? table(["Round", "Competition", "Home", "Away", "Result"], fixtures.map(fixture => `<tr${fixture.id === nextFixture()?.id ? ` class="highlight-row"` : ""}><td>${fixture.round}</td><td>${esc(competitionName(fixture))}${fixture.division ? ` · D${fixture.division}` : ""}</td><td>${esc(fixture.homeId ? teamName(fixture.homeId) : "To be decided")}</td><td>${esc(fixture.awayId ? teamName(fixture.awayId) : "To be decided")}</td><td>${fixture.result ? `${esc(resultText(fixture))} ${action("Scorecard", "review", "ghost", fixture.id)}` : fixture.id === nextFixture()?.id ? link("Match centre", "match", "ghost") : "Scheduled"}</td></tr>`), "Season fixtures") : empty("No fixtures match these filters.")}
    </section>`;
}

function tablesView() {
  const divisions = model.leagueDivisions(state.career, leagueFormat);
  const division = divisions.includes(leagueDivision) && leagueDivision ? leagueDivision : divisions.includes(managedDivision()) ? managedDivision() : divisions[0];
  const rows = model.standings(state.career, leagueFormat, division);
  const firstClass = leagueFormat === "FC";
  const description = firstClass ? "16 points for a win, 8 for a tie, 5 for a draw." : "2 points for a win, 1 for a tie.";
  return `${heading("Competition", "League tables", `Season ${state.career.season} · ${description}`)}
    ${formatTabs("table-format", leagueFormat)}
    <section class="card">${section(`${formatName[leagueFormat]} standings`, divisions.length > 1 ? select("league-division", divisions.map(item => [item, `Division ${item}`]), division, "League division") : "")}
      ${firstClass ? `<p class="form-hint">Division 2's winner goes up and Division 1's bottom club goes down at season rollover.</p>` : ""}
      ${table(["Pos", "Club", "P", "W", "L", "T", ...(firstClass ? ["D", "Quotient"] : ["NRR"]), "Pts"], rows.map((entry, index) => `<tr${entry.teamId === club().id ? ` class="highlight-row"` : ""}><td>${index + 1}</td><td><div class="team-cell">${crest(entry.team ?? club(entry.teamId))}<strong>${esc(entry.team?.name ?? teamName(entry.teamId))}</strong>${firstClass && division === 2 && index === 0 && entry.played ? badge("Promotion", "good") : ""}${firstClass && division === 1 && index === rows.length - 1 && entry.played ? badge("Relegation", "bad") : ""}</div></td><td>${entry.played}</td><td>${entry.won}</td><td>${entry.lost}</td><td>${entry.tied}</td>${firstClass ? `<td>${entry.drawn}</td><td>${Number(entry.quotient ?? 0).toFixed(3)}</td>` : `<td>${entry.nrr > 0 ? "+" : ""}${entry.nrr.toFixed(3)}</td>`}<td><strong>${entry.points}</strong></td></tr>`), "League standings")}
    </section>`;
}

function cupsView() {
  const cups = model.getCompetitions(state.career).filter(item => item.kind === "cup");
  const stages = model.cupBracket(state.career, cupId);
  return `${heading("Knockout Competitions", "Domestic cups", "Eight clubs compete in each cup. Win to advance.")}
    <div class="tabs" aria-label="Cup selection">${cups.map(cup => `<button type="button" data-action="choose-cup" data-value="${esc(cup.id)}" aria-pressed="${cup.id === cupId}" class="${cup.id === cupId ? "active" : ""}">${esc(cup.name)}</button>`).join("")}</div>
    <div class="bracket-grid">${stages.map(stage => `<section class="card bracket-stage">${section(stage.name)}
      ${stage.fixtures.map(fixture => `<article class="bracket-fixture">
        ${[fixture.homeId, fixture.awayId].map(side => `<div class="bracket-side">${side ? `${crest(club(side))}<strong>${esc(teamName(side))}</strong>${fixture.result?.advanceId === side ? badge(stage.id === "final" ? "Champion" : "Advanced", "good") : ""}` : `<span>Winner to be decided</span>`}</div>`).join("")}
        <small>${esc(resultText(fixture))}</small>
        ${fixture.result ? action("Scorecard", "review", "ghost", fixture.id) : fixture.id === nextFixture()?.id ? link("Match centre", "match", "ghost") : ""}
      </article>`).join("")}
    </section>`).join("")}</div>`;
}
function reviewFixture() {
  const fixtureId = location.hash.split("/")[1];
  return state.career.fixtures.find(fixture => fixture.id === fixtureId && fixture.result);
}

function scoreboard(innings, format, match) {
  const limit = { T20: 20, ODI: 50 }[format];
  const active = match?.innings[match.inningsIndex];
  return `<div class="scoreboard">
    ${innings.map((card, index) => `<div class="score-line${match?.status === "live" && match.inningsIndex === index ? " score-live" : ""}">
      <div class="team-cell">${crest(sideInfo(card.teamId))}<div><strong>${esc(teamName(card.teamId))}</strong><small>${limit ? (index === 0 ? "First innings" : "Second innings") : card.number === 2 ? "Second innings" : "First innings"}${card.endReason === "declared" ? " · Declared" : ""}</small></div></div>
      <div><strong class="score-value">${card.runs}<span>/${card.wickets}</span></strong><small>${engine.formatOvers(card.balls)}${limit ? ` / ${limit}` : ""} overs</small></div>
    </div>`).join("")}
    ${match?.status === "live" && match.target && active ? `<p class="chase-line">${esc(teamName(active.teamId))} need <strong>${Math.max(0, match.target - active.runs)} runs</strong> from ${limit ? limit * 6 - active.balls : match.clock.remainingBalls} balls.</p>` : ""}
  </div>`;
}

function average(dividend, divisor) {
  return divisor ? (dividend / divisor).toFixed(2) : "—";
}

function scorecard(innings, open = false) {
  return `<details class="card scorecard"${open ? " open" : ""}>
    <summary>${esc(teamName(innings.teamId))} ${innings.number === 2 ? "second innings" : innings.number === 1 ? "first innings" : "innings"} <strong>${innings.runs}/${innings.wickets}${innings.endReason === "declared" ? "d" : ""} · ${engine.formatOvers(innings.balls)} ov</strong></summary>
    ${table(["Batter", "Dismissal", "R", "B", "4s", "6s", "SR"], innings.batting.map(row =>
      `<tr><td><strong>${esc(row.name)}</strong></td><td>${esc(row.dismissal ?? (row.started ? "not out" : "did not bat"))}</td><td>${row.runs}</td><td>${row.balls}</td><td>${row.fours}</td><td>${row.sixes}</td><td>${average(row.runs * 100, row.balls)}</td></tr>`
    ), "Batting scorecard")}
    <p class="extras-line">Extras ${innings.extras.total ?? ((innings.extras.wides ?? 0) + (innings.extras.noBalls ?? 0) + (innings.extras.byes ?? 0) + (innings.extras.legByes ?? 0))} · ${innings.extras.wides} wides · ${innings.extras.noBalls} no-balls${innings.extras.byes !== undefined ? ` · ${innings.extras.byes} byes · ${innings.extras.legByes} leg byes` : ""}</p>
    ${table(["Bowler", "O", "M", "R", "W", "Econ"], innings.bowling.filter(row => row.balls || row.runs).map(row =>
      `<tr><td><strong>${esc(row.name)}</strong></td><td>${engine.formatOvers(row.balls)}</td><td>${row.maidens}</td><td>${row.runs}</td><td>${row.wickets}</td><td>${average(row.runs * 6, row.balls)}</td></tr>`
    ), "Bowling scorecard")}
  </details>`;
}

function matchView() {
  const fixture = nextFixture();
  const match = state.match;
  if (!fixture) {
    return seasonFinished()
      ? `${heading("Matchday", "Match centre")}${empty("The current season is complete.")}${action("Start next season", "new-season", "primary")}`
      : `${heading("Matchday", "Match centre")}${empty("Your club has no match in this round.")}${action("Advance round", "skip-round", "primary")}`;
  }
  const title = `${teamName(fixture.homeId)} vs ${teamName(fixture.awayId)}`;
  const subtitle = `${competitionName(fixture)} · Round ${fixture.round} · ${club(fixture.homeId).ground ?? club(fixture.homeId).city}`;
  if (!match) {
    const xi = model.getLineup(state.career, club().id, fixture.format);
    const plan = currentPlan(fixture.format);
    const pitch = fixture.homeId === club().id ? plan.pitch : (club(fixture.homeId).pitch ?? "Balanced");
    return `${heading("Match Centre", title, subtitle, link("Edit playing XI", "squad"))}
      <section class="card match-console">
        ${section("Pre-match briefing", badge(fixture.format))}
        <div class="scoreboard">
          ${[fixture.homeId, fixture.awayId].map((id, index) => `<div class="score-line"><div class="team-cell">${crest(club(id))}<div><strong>${esc(teamName(id))}</strong><small>${index === 0 ? "Home" : "Away"}</small></div></div></div>`).join("")}
        </div>
        <div class="metric-grid match-metrics">
          ${metric("Pitch", pitch, fixture.homeId === club().id ? "Home preparation" : "Away conditions")}
          ${metric("Playing XI", `${xi.length} / 11`, "Selected players")}
          ${metric("Batting Intent", plan.intent, "Can change at the crease")}
        </div>
        <div class="actions">${action("Go to toss →", "start-match", "primary", "", xi.length !== 11 || auction.isOpen(state.career))}${action("Quick play round", "quick-round", "secondary", "", xi.length !== 11 || auction.isOpen(state.career))}</div>
        ${xi.length !== 11 ? `<p class="form-hint">Choose eleven players in your playing XI before starting.</p>` : ""}
        ${auction.isOpen(state.career) ? `<p class="form-hint">Finish the open auction before starting this match. ${link("Return to auction", "auction", "ghost")}</p>` : ""}
      </section>`;
  }

  return `${heading("Match Centre", title, subtitle)}${matchBody(match, club().id)}`;
}

function longMatchInfo(match) {
  if (!match.clock) return "";
  const { day, days, session, ballAge, remainingBalls } = match.clock;
  const other = match.home.id === match.innings[match.inningsIndex].teamId ? match.away : match.home;
  const battingTeam = match.innings[match.inningsIndex].teamId === match.home.id ? match.home : match.away;
  const runs = id => match.innings.filter(card => card.teamId === id).reduce((sum, card) => sum + card.runs, 0);
  const difference = runs(battingTeam.id) - runs(other.id);
  const aggregate = match.innings.length >= 2
    ? `<p class="match-aggregate">${difference === 0 ? "Aggregate scores level" : `${esc(difference > 0 ? battingTeam.name : other.name)} lead by ${Math.abs(difference)} runs`}</p>` : "";
  return `<div class="session-line">${badge(`Day ${day} of ${days}`, "good")}${badge(session)}${badge(`Ball age ${engine.formatOvers(ballAge)} ov`)}${badge(`${engine.formatOvers(remainingBalls)} ov remaining`)}</div>${aggregate}`;
}

function localCommentaryRow(match, event) {
  const innings = match.innings[event.inningsIndex];
  const presentation = innings && engine.describeMatchDelivery?.(match, innings, event);
  const contact = engine.deliveryContact?.(presentation);
  return `<li class="${event.kind === "wicket" ? "wicket-event" : ""}">
    <strong>${esc(event.over)}</strong>
    <span class="delivery-commentary-copy">${esc(presentation?.text ?? event.text)}
      ${contact ? `<small class="delivery-commentary-detail">${esc(contact)}</small>` : ""}
      ${presentation?.note ? `<strong class="delivery-commentary-note">${esc(presentation.note)}</strong>` : ""}
    </span>
    <small>${event.score}/${event.wickets}</small>
  </li>`;
}

function matchBody(match, teamId, mode = "career") {
  const live = match.status === "live";
  const active = match.innings[match.inningsIndex];
  const isBatting = active.teamId === teamId;
  const selectedIntent = intents.find(option => option.toLowerCase() === active.battingIntent) ?? "Balanced";
  const isOnline = mode === "online" || mode === "league";
  const humanOpponent = mode === "online" || mode === "league" && match.humanTeamIds?.length > 1;
  const prefix = mode === "career" ? "" : `${mode}-`;
  const followOnPending = live && match.followOn?.eligible && match.followOn.decision == null;
  const decideFollowOn = followOnPending && match.followOn.teamId === teamId;
  const allowPlay = !followOnPending && (!humanOpponent || !isBatting);
  const eligible = live && !isBatting && !followOnPending ? engine.eligibleBowlers(match) : [];
  const availableBowling = eligible.map(row => [row.id, `${row.name} · ${engine.formatOvers(row.balls)} ov`]);
  const allEvents = match.innings.flatMap(card => card.events);
  const eventCount = match.innings.reduce((total, card) => total + (card.eventCount ?? card.events.length), 0);
  const commentary = allEvents.slice(-16).reverse();
  const toss = `${match.toss.teamName} won the toss and chose to ${match.toss.decision}.`;
  const actions = [
    allowPlay ? action("Next ball", `${prefix}ball`) + action("Next over", `${prefix}over`, "primary") : "",
    allowPlay && match.clock && !humanOpponent ? action("Next session", `${prefix}session`) : "",
    allowPlay && !humanOpponent ? action("Sim to result", `${prefix}simulate`) : "",
    decideFollowOn ? action("Enforce follow-on", `${prefix}follow-on`, "primary", "yes") + action("Bat again", `${prefix}follow-on`, "secondary", "no") : "",
    !followOnPending && isBatting && engine.canDeclare?.(match) ? action("Declare innings", `${prefix}declare`) : "",
    !followOnPending && !isBatting && engine.canTakeNewBall?.(match) ? action("Take new ball", `${prefix}new-ball`) : "",
  ].join("");
  const control = live ? `
    ${actions ? `<div class="actions match-actions">${actions}</div>` : ""}
    ${followOnPending ? `<p class="form-hint">${decideFollowOn ? "Your captain can require the opposition to bat again." : `Waiting for ${esc(teamName(match.followOn.teamId))} to decide on the follow-on.`}</p>` : ""}
    ${humanOpponent && isBatting && !followOnPending ? `<p class="form-hint">The fielding side advances play. You can change your batting intent.</p>` : ""}
    ${isBatting && !followOnPending ? `<div class="form-grid"><label class="field"><span>Live batting intent</span>${select(`${prefix}live-intent`, intents, selectedIntent, "Live batting intent")}</label></div>` : ""}
    ${eligible.length ? `<div class="form-grid"><label class="field"><span>Bowler for next over</span>${select(`${prefix}live-bowler`, [["", "Use bowling plan"], ...availableBowling], active.nextBowlerId ?? "", "Bowler for next over")}</label></div>` : ""}
    ` : `<p class="match-result"><strong>${esc(match.result.text)}</strong></p>${isOnline ? "" : `<div class="actions">${action(mode === "test" ? "Record Test result →" : "Complete round →", `${prefix}record-match`, "primary")}</div>`}`;

  return `<div class="match-layout">
      <section class="card match-console">${section(live ? "Match live" : "Full time", badge(live ? "Live" : "Complete", "good"))}
        <p class="toss-line">${esc(toss)} ${esc(match.pitch)} pitch.</p>
        ${match.engineVersion === "v2" && match.pitchProfile ? `<div class="session-line">${badge("Weighted engine", "good")}${badge(`Seam ${match.pitchProfile.seam}`)}${badge(`Grip ${match.pitchProfile.grip}`)}${badge(`Boundary ${match.pitchProfile.boundaryMetres} m`)}</div>` : ""}
        ${longMatchInfo(match)}${scoreboard(match.innings, match.format, match)}${control}
      </section>
      <section class="card commentary">${section("Ball-by-ball", badge(`${eventCount} deliveries`))}
        ${commentary.length ? `<p class="form-hint commentary-source">Shot details and carry estimates are simulated.</p><ol class="commentary-feed" aria-label="Recent deliveries">${commentary.map(event => localCommentaryRow(match, event)).join("")}</ol>` : empty("Play the first ball to start commentary.")}
      </section>
    </div>
    ${match.innings.map((card, index) => scorecard(card, (!live && index === 0) || (index === match.inningsIndex && live))).join("")}`;
}

function reviewView() {
  const fixture = reviewFixture();
  if (!fixture?.result?.innings) return fixturesView();
  return `${heading("Result", `${teamName(fixture.homeId)} vs ${teamName(fixture.awayId)}`, `${competitionName(fixture)} · Round ${fixture.round}`, link("All fixtures", "fixtures"))}
    <section class="card match-console">${section(resultText(fixture))}${scoreboard(fixture.result.innings, fixture.format)}</section>
    ${fixture.result.innings.filter(card => card.batting && card.bowling).map(card => scorecard(card, true)).join("")}`;
}

function field(label, control) {
  return `<label class="field"><span>${esc(label)}</span>${control}</label>`;
}

function internationalView() {
  const series = state.international;
  const nations = international.nations.map(nation => [nation.id, nation.name]);
  const history = state.testHistory ?? [];
  if (!series) {
    return `${heading("International Cricket", "Test series", "Manage a national side through five-day Tests with fictional player squads.")}
      <section class="card">${section("Schedule a series")}
        <div class="form-grid">
          ${field("Home side", select("test-home", nations, testSetup.home, "Home side"))}
          ${field("Away side", select("test-away", nations, testSetup.away, "Away side"))}
          ${field("Manage", select("test-control", [["home", "Home side"], ["away", "Away side"]], testSetup.control, "Managed side"))}
          ${field("Number of Tests", select("test-tests", ["1", "2", "3", "5"], testSetup.tests, "Number of Tests"))}
        </div>
        <div class="actions spaced-actions">${action("Create Test series", "test-create", "primary", "", testSetup.home === testSetup.away)}</div>
      </section>
      ${history.length ? `<section class="card">${section("Completed series")}
        ${table(["Home", "Away", "Score", "Draws", "Ties"], history.slice().reverse().map(entry => `<tr><td>${esc(teamName(entry.home))}</td><td>${esc(teamName(entry.away))}</td><td>${entry.tally[entry.home]}–${entry.tally[entry.away]}</td><td>${entry.tally.draws}</td><td>${entry.tally.ties}</td></tr>`), "Completed Test series")}
      </section>` : ""}`;
  }
  const side = international.managedSide(series);
  const tally = international.tally(series);
  const complete = series.results.length === series.tests;
  const title = `${series.home.name} vs ${series.away.name}`;
  const description = `${series.tests}-Test series · Managing ${side.name}`;
  const header = heading("International Cricket", title, description);
  const seriesSummary = `<div class="metric-grid">
    ${metric(series.home.name, tally[series.home.id], "Tests won")}
    ${metric(series.away.name, tally[series.away.id], "Tests won")}
    ${metric("Draws", tally.draws, tally.ties ? `${tally.ties} tied` : "")}
    ${metric("Completed", `${series.results.length} / ${series.tests}`, "Tests")}
  </div>`;
  if (series.match) return `${header}${seriesSummary}${matchBody(series.match, series.managedId, "test")}`;
  const results = series.results.map((result, index) =>
    `<details class="card scorecard"><summary>Test ${index + 1} <strong>${esc(result.text)}</strong></summary>${scoreboard(result.innings, "TEST")}${result.innings.map(card => scorecard(card)).join("")}</details>`).join("");
  if (complete) {
    const winsHome = tally[series.home.id];
    const winsAway = tally[series.away.id];
    const seriesResult = winsHome === winsAway ? "Series drawn" : `${winsHome > winsAway ? series.home.name : series.away.name} win the series`;
    return `${header}${seriesSummary}<section class="card">${section(seriesResult, action("New Test series", "test-new", "primary"))}</section>${results}`;
  }
  const players = side.roster.map(player => [player.id, `${player.name} · ${player.role}`]);
  return `${header}${seriesSummary}
    <section class="card">${section(`Test ${series.results.length + 1} · ${series.home.ground}`, action("Go to toss →", "test-start", "primary"))}
      <div class="form-grid">
        ${field("Batting intent", select("test-intent", intents, testSetup.intent, "Test batting intent"))}
        ${field("Toss preference", select("test-toss", [["auto", "Automatic"], ["bat", "Bat first"], ["bowl", "Bowl first"]], testSetup.toss, "Test toss preference"))}
        ${series.managedId === series.home.id ? field("Pitch", select("test-pitch", [["home", `Ground default · ${series.home.pitch}`], ...pitches], testSetup.pitch, "Test pitch")) : ""}
      </div>
      ${table(["Order", "Player", "BAT", "BWL", "WK"], side.lineup.map((id, index) => {
        const player = side.roster.find(candidate => candidate.id === id);
        return `<tr><td>${index + 1}</td><td>${select(`test-player-${index}`, players, id, `Test batting order ${index + 1}`)}</td><td>${player.batting}</td><td>${player.bowling}</td><td>${player.keeping}</td></tr>`;
      }), "Test playing XI")}
    </section>${results}`;
}

function onlineCodeFromRoute() {
  return online.normalizeCode(location.hash.split("/")[1]);
}

function leagueCodeFromRoute() {
  return online.normalizeCode(location.hash.split("/")[1]);
}

function visibleLeagueCode() {
  return leagueCodeFromRoute() ?? leagueClient.snapshot?.code;
}

function leagueClockTime(sample) {
  const elapsed = Math.max(0, performance.now() - sample.observedAt);
  const projected = sample.now + (sample.running ? elapsed * (sample.speed ?? 1) : 0);
  return Math.min(projected, sample.pauseAt ?? Infinity);
}

function tickLeagueClock() {
  if (leagueScheduleBar.hidden || !displayedLeagueClock) return;
  const timestamp = leagueClockTime(displayedLeagueClock);
  const current = new Date(timestamp);
  const clock = leagueScheduleBar.querySelector("[data-league-clock]");
  clock.dateTime = current.toISOString();
  clock.textContent = `${leagueClockFormat.format(current)} UTC`;
  const status = leagueScheduleBar.querySelector("[data-league-clock-status]");
  const paused = !displayedLeagueClock.running || timestamp === displayedLeagueClock.pauseAt;
  status.hidden = !paused;
}

function renderLeagueScheduleBar(league, summary) {
  const schedule = league?.founding ?? summary;
  leagueScheduleBar.hidden = !schedule;
  if (!schedule) return;

  const gameTime = league?.gameTime ?? summary?.gameTime;
  displayedLeagueClock = Number.isFinite(gameTime?.now) ? {
    ...gameTime, observedAt: league ? leagueClient.snapshotClockAt : leagueClient.foundingClockAt,
  } : null;
  const now = displayedLeagueClock ? leagueClockTime(displayedLeagueClock) : null;
  const code = league?.code ?? summary?.code;
  const upcoming = (league?.schedule ?? league?.fixtures ?? [])
    .filter(row => !row.result && Number.isFinite(row.kickoffAt) && (now === null || row.kickoffAt > now))
    .sort((first, second) => first.kickoffAt - second.kickoffAt);
  const next = upcoming.find(row => row.homeId === league?.clubId || row.awayId === league?.clubId);
  const nextLock = next && (now === null || next.orderLockAt > now) ? next.orderLockAt : null;
  const pauseAt = displayedLeagueClock?.pauseAt;
  const target = league?.demoClockTarget;
  const clockRun = target && Object.hasOwn(displayedLeagueClock ?? {}, "pauseAt") ? {
    target,
    reason: target.reason ?? (now !== null && target.pauseAt <= now ? "The clock is already at this event." : ""),
    active: Boolean(displayedLeagueClock.running && pauseAt != null && now < pauseAt),
  } : null;
  const speeds = league?.accountLinked && Number.isFinite(displayedLeagueClock?.speed)
    ? renderDemoClockSpeeds(displayedLeagueClock.speed, clockRun) : "";
  const date = timestamp => `<time datetime="${new Date(timestamp).toISOString()}">${leagueScheduleFormat.format(timestamp)} UTC</time>`;
  const milestones = [
    next && ["Next club match", next.kickoffAt],
    !next && league && upcoming.length && ["Next competition match", upcoming[0].kickoffAt],
    clockRun?.active && ["Auto-pause", pauseAt],
    next && [nextLock === null ? "Orders locked" : "Orders lock", next.orderLockAt],
    !next && league && ["Next fixtures publish", schedule.transition?.rolloverAt ?? schedule.rolloverAt],
    !next && !league && ["Season starts", schedule.startsAt],
  ].filter(row => row && Number.isFinite(row[1]));
  const markup = `<div class="league-clock-reading"><span>League clock</span>
    ${displayedLeagueClock ? '<time data-league-clock></time><small class="league-clock-status" data-league-clock-status hidden>Paused</small>'
      : '<strong>Unavailable</strong>'}</div>
    ${speeds}
    ${milestones.length ? `<dl class="league-calendar-times">${milestones.map(([label, timestamp]) =>
      `<div><dt>${label}</dt><dd>${date(timestamp)}</dd></div>`).join("")}</dl>` : ""}
    ${code ? `<a class="button secondary league-calendar-link" href="#league/${encodeURIComponent(code)}/calendar"${location.hash.split("/")[2] === "calendar" ? ' aria-current="page"' : ""}>Season calendar</a>` : ""}`;
  if (markup !== leagueScheduleMarkup) {
    leagueScheduleBar.innerHTML = markup;
    leagueScheduleMarkup = markup;
  }
  tickLeagueClock();
}

function renderDemoClockSpeeds(active, clockRun) {
  const speeds = [0, ...demoClockSpeeds];
  const target = clockRun?.target;
  const eventLabel = { "club-match": "next match", "league-match": "next competition match", rollover: "season rollover" }[target?.kind] ?? "next event";
  const hint = clockRun?.reason || (target?.kind === "rollover" ? "Pause when the next season’s fixtures publish." : "Pause two minutes before kickoff.");
  const runButton = clockRun ? `<button type="button" class="league-clock-next" data-demo-clock-event="${encodeURIComponent(target.key ?? "")}"
    title="${esc(hint)}" ${clockRun.active || clockRun.reason || !target.key ? "disabled" : ""}>
    ${clockRun.active ? "Running to " + eventLabel + "…" : "Run to " + eventLabel}</button>` : "";
  return `<div class="league-clock-speeds" role="group" aria-label="Demo clock controls">${speeds.map(speed =>
    `<button type="button" data-demo-clock-speed="${speed}" aria-pressed="${speed === active}">${speed ? `${speed}×` : "Pause"}</button>`).join("")}
    ${runButton}</div>`;
}

leagueScheduleBar.addEventListener("click", async event => {
  const control = event.target.closest("[data-demo-clock-speed], [data-demo-clock-event]");
  const snapshot = leagueClient.snapshot;
  if (!control || control.disabled || changingDemoClock || !snapshot?.accountLinked) return;
  changingDemoClock = true;
  demoClockChange += 1;
  try {
    const gameTime = control.hasAttribute("data-demo-clock-event")
      ? await online.league.runToNextLeagueEvent(decodeURIComponent(control.dataset.demoClockEvent))
      : await online.league.setDemoClockSpeed(Number(control.dataset.demoClockSpeed));
    if (routeName() !== "league" || leagueClient.snapshot?.code !== snapshot.code) return;
    leagueClient.snapshot.gameTime = gameTime;
    leagueClient.snapshotClockAt = performance.now();
    const restoreFocus = document.activeElement === control;
    renderLeagueScheduleBar(leagueClient.snapshot, null);
    if (restoreFocus) leagueScheduleBar.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  } catch (error) {
    showMessage(error.message);
  } finally {
    changingDemoClock = false;
  }
});

function acceptLeague(data) {
  const { accessKey, ...snapshot } = data;
  if (leagueClient.snapshot?.code !== snapshot.code) {
    leagueClient.accessKey = null;
    leagueClient.squadFormat = null;
  }
  if (accessKey) leagueClient.accessKey = accessKey;
  if (snapshot.accountLinked) leagueClient.accessKey = null;
  leagueClient.snapshot = snapshot;
  leagueClient.snapshotClockAt = performance.now();
  leagueClient.lobby = null;
  leagueClient.unavailable = false;
  leagueClient.error = "";
  if (routeName() === "league" && leagueCodeFromRoute() !== snapshot.code) navigate(`league/${snapshot.code}`);
}

async function syncFounding() {
  if (!production || Date.now() - leagueClient.foundingCheckedAt < 10_000) return;
  leagueClient.foundingCheckedAt = Date.now();
  try {
    const summary = await online.league.founding();
    leagueClient.foundingClockAt = performance.now();
    if (JSON.stringify(summary) === JSON.stringify(leagueClient.founding)) return;
    leagueClient.founding = summary;
    if (routeName() === "league" && !visibleLeagueCode()) render();
  } catch {
    // Older servers and temporary failures should still leave private leagues available.
  }
}

async function syncLeague() {
  if (routeName() !== "league" || location.protocol === "file:" || leagueClient.busy || leagueClient.polling || changingDemoClock) return;
  const code = visibleLeagueCode();
  const clockChange = demoClockChange;
  if (code && leagueClient.snapshot && code !== leagueClient.snapshot.code) {
    leagueClient.snapshot = null;
    leagueClient.accessKey = null;
  }
  leagueClient.polling = true;
  try {
    if (!leagueClient.catalog) {
      leagueClient.catalog = await online.league.status();
      if (leagueClient.catalog.accountsRequired) {
        leagueClient.account = (await online.account())?.account ?? null;
      }
      leagueClient.unavailable = false;
      if (routeName() === "league") render();
    }
    if (!code) {
      await syncFounding();
      return;
    }
    if (!leagueClient.snapshot && leagueClient.lobby?.code === code) return;
    const clockRefreshMs = Number.isFinite(leagueClient.snapshot?.gameTime?.speed) ? 5_000 : 20_000;
    const refreshClock = leagueClient.snapshot?.founding &&
      (leagueClient.unavailable || performance.now() - leagueClient.snapshotClockAt >= clockRefreshMs);
    const data = await online.league.view(code, refreshClock ? undefined : leagueClient.snapshot?.revision);
    if (routeName() !== "league" || visibleLeagueCode() !== code || clockChange !== demoClockChange) return;
    const wasUnavailable = leagueClient.unavailable;
    leagueClient.unavailable = false;
    if (data && (!leagueClient.snapshot || data.revision >= leagueClient.snapshot.revision)) acceptLeague(data);
    if (data || wasUnavailable) render();
  } catch (error) {
    if (routeName() !== "league" || visibleLeagueCode() !== code) return;
    if (error.status === 401 && code && leagueClient.catalog) {
      if (leagueClient.snapshot) leagueClient.error = leagueClient.snapshot.accountLinked
        ? "Sign in to return to your club."
        : "Resume your club using its access key.";
      leagueClient.snapshot = null;
      leagueClient.accessKey = null;
      try {
        const lobby = await online.league.lobby(code);
        if (routeName() !== "league" || visibleLeagueCode() !== code) return;
        leagueClient.lobby = lobby;
        leagueClient.unavailable = false;
      } catch (lobbyError) {
        leagueClient.error = lobbyError.message;
        leagueClient.lobby = { code, unavailable: true };
      }
    } else {
      const message = error.message || "The league server is unavailable.";
      if (leagueClient.error === message && leagueClient.unavailable) return;
      leagueClient.error = message;
      leagueClient.unavailable = true;
      if (error.status === 404 && code && leagueClient.catalog) {
        leagueClient.lobby = { code, unavailable: true };
        leagueClient.snapshot = null;
        leagueClient.accessKey = null;
      }
    }
    render();
  } finally {
    leagueClient.polling = false;
  }
}

async function leagueRequest(request, apply = acceptLeague) {
  if (leagueClient.busy) return false;
  leagueClient.busy = true;
  try {
    apply(await request());
    return true;
  } catch (error) {
    leagueClient.error = error.message;
    return false;
  } finally {
    leagueClient.busy = false;
    if (routeName() === "league") render();
  }
}

function updateLeague(name, value, fixtureId) {
  const current = leagueClient.snapshot;
  if (!current) return false;
  return leagueRequest(async () => {
    try {
      return await online.league.act(current.code, current.revision, name, value, fixtureId);
    } catch (error) {
      if (error.status === 409) {
        const latest = await online.league.view(current.code);
        if (latest && leagueClient.snapshot?.code === current.code) acceptLeague(latest);
      }
      throw error;
    }
  });
}

function openLeagueInvite(input) {
  const code = online.normalizeCode(input);
  if (!code) {
    leagueClient.error = "Enter a valid ten-character league code.";
    render();
    return false;
  }
  leagueClient.error = "";
  if (leagueClient.snapshot?.code !== code) {
    leagueClient.lobby = null;
    leagueClient.accessKey = null;
  }
  navigate(`league/${code}`);
  return syncLeague();
}

function leaveLeague() {
  if (leagueClient.busy) return;
  leagueClient.snapshot = null;
  leagueClient.lobby = null;
  leagueClient.accessKey = null;
  leagueClient.squadFormat = null;
  leagueClient.foundingCheckedAt = 0;
  leagueClient.error = "";
  navigate("league");
  render();
}

async function copyLeagueText(value) {
  try {
    await navigator.clipboard.writeText(value);
    showMessage("Copied.");
    return true;
  } catch {
    showMessage("Select the displayed text to copy it.");
    return false;
  }
}

function renderLeague() {
  const { catalog, lobby, accessKey, account, error, busy, unavailable, founding } = leagueClient;
  const inviteCode = leagueCodeFromRoute();
  const requestedLab = leagueDeliveryLabRequested();
  const snapshot = requestedLab && leagueClient.snapshot?.code !== inviteCode ? null : leagueClient.snapshot;
  const viewPath = location.hash.split("/")[2];
  const requestedPage = viewPath === "match" ? "match" : viewPath === "calendar" ? "fixtures" : undefined;
  const signInHref = `/api/auth/login?returnTo=${encodeURIComponent(`${location.pathname}${location.search}${location.hash || "#league"}`)}`;
  leagueUI.render(view, {
    league: snapshot, inviteCode,
    lobby: requestedLab && lobby?.code !== inviteCode ? null : lobby,
    accessKey: requestedLab && !snapshot ? null : accessKey, error, busy,
    reconnecting: unavailable && Boolean(snapshot),
    serverReady: catalog ? true : unavailable || location.protocol === "file:" ? false : null,
    teams: catalog?.teams ?? [], roundHours: catalog?.roundHours ?? [],
    account, accountsRequired: Boolean(catalog?.accountsRequired), signInHref, founding,
    getStats: snapshot ? (season, competition) => online.league.stats(snapshot.code, season, competition) : undefined,
    joinFounding: data => leagueRequest(() => online.league.enrollFounding(data), result => {
      leagueClient.foundingCheckedAt = 0;
      if (result.queued && !result.code) {
        leagueClient.founding = { ...leagueClient.founding, ...result };
        leagueClient.error = "";
        return;
      }
      acceptLeague(result);
    }),
    requestedPage,
    clearRequestedPage: requestedPage && snapshot ? () => navigate(`league/${snapshot.code}`) : undefined,
    openSquad: production && snapshot ? (format) => {
      leagueClient.squadFormat = snapshot.founding ? "T20" : domesticFormats.includes(format) ? format : snapshot.fixture?.format ?? "T20";
      navigate(`league/${snapshot.code}/squad`);
    } : undefined,
    create: data => leagueRequest(() => online.league.create({ ...data, roundHours: Number(data.roundHours ?? 24) })),
    join: (code, data) => leagueRequest(() => online.league.join(code, data)),
    resume: (code, data) => leagueRequest(() => account ? online.league.claim(code, data) : online.league.resume(code, data)),
    claim: () => leagueRequest(() => online.league.claim(snapshot.code)),
    rotateAccessKey: () => leagueRequest(() => online.league.rotateAccessKey(snapshot.code), data => {
      leagueClient.accessKey = data.accessKey;
      leagueClient.error = "";
    }),
    getFixture: id => online.league.fixture(snapshot.code, id),
    openInvite: openLeagueInvite, update: updateLeague, leave: leaveLeague, copy: copyLeagueText,
    matchBody: (match, teamId, fixtureId) => `<div data-league-match-fixture="${esc(fixtureId)}">${matchBody(match, teamId, "league")}</div>`,
  });
}

function onLeagueSquad() {
  return Boolean(production && leagueClient.snapshot && routeName() === "league" && location.hash.split("/")[2] === "squad");
}

function leagueDeliveryLabRequested() {
  return Boolean(production?.renderLab && routeName() === "league" && location.hash.split("/")[2] === "delivery-lab");
}

function currentLeagueSquadFormat() {
  const snapshot = leagueClient.snapshot;
  return snapshot.founding ? "T20" : leagueClient.squadFormat ?? snapshot.fixture?.format ?? "T20";
}

function leagueMatchPlan(orders = {}, groundPitch = "Balanced") {
  return {
    intent: orders.battingIntent ?? "Balanced", toss: orders.toss ?? "auto", pitch: orders.pitch ?? groundPitch,
    keeperId: orders.keeperId ?? "", bowlers: [...(orders.bowlingOrder ?? [])], fieldPreset: orders.fieldPreset ?? "balanced",
  };
}

function leagueSquadData() {
  const league = leagueClient.snapshot;
  const format = currentLeagueSquadFormat();
  const fixture = league.fixture;
  const home = fixture?.homeId === league.clubId;
  const oppositionId = fixture ? (home ? fixture.awayId : fixture.homeId) : null;
  const opponent = league.clubs.find(team => team.id === oppositionId);
  const ground = league.clubs.find(team => team.id === fixture?.homeId);
  const plan = leagueMatchPlan(league.orders[format]);
  const pitchLabel = league.fixturePitch ?? league.match?.pitch ?? ground?.pitch ?? "Balanced";
  const phase = league.matchweek?.phase ?? (league.match ? league.match.status === "complete" ? "FINAL" : "LIVE" : "OPEN");
  const locked = league.ready.includes(league.clubId) && phase === "OPEN" ? "ORDERS_LOCKED" : phase;
  return {
    club: league.club,
    season: league.season,
    round: league.round,
    squadFormat: format,
    ...(league.founding ? { allowedFormats: ["T20"] } : {}),
    squad: league.squad.map(player => ({ ...player, attributes: engine.resolvePlayerAttributes?.(player) ?? player.attributes })),
    lineupIds: league.lineups[format] ?? [],
    fixtureLineupIds: fixture ? league.lineups[fixture.format] : [],
    plan,
    fixture: fixture ? { id: fixture.id, opponent: opponent?.name ?? "Opponent", format: fixture.format, venue: ground?.ground, home } : null,
    match: league.match,
    pitchLabel,
    pitchProfile: league.pitchProfile ?? league.match?.pitchProfile ?? engine.resolvePitchProfile?.(pitchLabel),
    week: { ...league.matchweek, phase: locked },
    finance: league.finances,
    leagueHref: `#league/${league.code}`,
    matchHref: `#league/${league.code}/match`,
  };
}

function labLineupIds(ids, squad) {
  const squadIds = new Set(squad.map(player => player.id));
  return [...new Set(ids ?? [])].filter(id => squadIds.has(id));
}

function leagueDeliveryLabData() {
  const league = leagueClient.snapshot;
  const { code, clubId } = league;
  const { club: team, squad, squadFormat: format, lineupIds, plan, pitchProfile, pitchLabel } = leagueSquadData();
  const t20Plan = leagueMatchPlan(league.orders.T20, team.pitch);
  const currentFixtureIsT20 = league.fixture?.format === "T20";
  const t20PitchLabel = currentFixtureIsT20 ? pitchLabel : t20Plan.pitch;
  const t20PitchProfile = (currentFixtureIsT20 ? pitchProfile
    : model.fixturePitchProfile({ teams: league.clubs }, { homeId: clubId }, t20PitchLabel))
    ?? engine.resolvePitchProfile?.(t20PitchLabel);
  return {
    sourceKey: `league:${code}:${clubId}`,
    clubName: team.name,
    squad, format, lineupIds, plan, pitchProfile, pitchLabel,
    t20LineupIds: labLineupIds(league.lineups.T20, squad),
    t20Plan, t20PitchLabel, t20PitchProfile,
    backHref: `#league/${code}/squad`,
  };
}

async function applyLeagueSquadAction(name, value) {
  const format = currentLeagueSquadFormat();
  if (name === "squad-format") {
    if (domesticFormats.includes(value)) leagueClient.squadFormat = value;
    render();
    return;
  }
  if (name === "auto-xi") {
    if (!await updateLeague("auto-lineup", format)) showMessage(leagueClient.error);
    return;
  }
  const ids = [...(leagueClient.snapshot.lineups[format] ?? [])];
  const index = ids.indexOf(value);
  if (name === "xi-add" && index < 0 && ids.length < 11) ids.push(value);
  else if (name === "xi-remove" && index >= 0) ids.splice(index, 1);
  else if ((name === "xi-up" || name === "xi-down") && index >= 0) {
    const next = index + (name === "xi-up" ? -1 : 1);
    if (next >= 0 && next < ids.length) [ids[index], ids[next]] = [ids[next], ids[index]];
  } else return;
  if (!await updateLeague("lineup", { format, playerIds: ids })) showMessage(leagueClient.error);
}

async function applyLeagueSquadInput(control) {
  const key = control.dataset.input;
  const format = currentLeagueSquadFormat();
  const fields = { "plan-intent": "battingIntent", "plan-toss": "toss", "plan-pitch": "pitch", "plan-keeper": "keeperId", "plan-field": "fieldPreset" };
  let changes;
  if (Object.hasOwn(fields, key)) changes = { [fields[key]]: control.value };
  else if (/^plan-bowler-[0-4]$/.test(key)) {
    const order = [...(leagueClient.snapshot.orders[format]?.bowlingOrder ?? [])];
    order[Number(key.at(-1))] = control.value;
    changes = { bowlingOrder: [...new Set(order.filter(Boolean))] };
  } else return;
  if (!await updateLeague("orders", { format, ...changes })) showMessage(leagueClient.error);
}

function useRoom(room) {
  onlineRoom = room;
  onlineCheckedCode = room.code;
  onlineSetup.code = room.code;
  onlineOffline = false;
  navigate(`online/${room.code}`);
}

async function syncOnline() {
  if (routeName() !== "online" || location.protocol === "file:" || onlineBusy || onlinePolling) return;
  const routeCode = onlineCodeFromRoute();
  if (routeCode && onlineRoom && onlineRoom.code !== routeCode) onlineRoom = null;
  const code = routeCode ?? onlineRoom?.code;
  onlinePolling = true;
  try {
    if (!onlineCatalog) {
      onlineCatalog = (await online.status()).formats;
      onlineOffline = false;
      if (routeName() === "online") render();
    }
    if (!code || (!onlineRoom && onlineCheckedCode === code)) return;
    if (!onlineRoom) onlineSetup.code = code;
    const room = await online.view(code, onlineRoom?.revision);
    if (routeName() !== "online" || (onlineCodeFromRoute() ?? onlineRoom?.code) !== code) return;
    const reconnected = onlineOffline;
    onlineOffline = false;
    if (room && (!onlineRoom || room.code === onlineRoom.code && room.revision >= onlineRoom.revision)) {
      onlineRoom = room;
      onlineCheckedCode = code;
    }
    if ((room || reconnected) && routeName() === "online") render();
  } catch (error) {
    if (error.status === 401 || error.status === 404) {
      if (onlineRoom?.code === code) onlineRoom = null;
      onlineCheckedCode = code;
      if (routeName() === "online") render();
    } else if (!onlineOffline) {
      onlineOffline = true;
      if (routeName() === "online") render();
    }
  } finally {
    onlinePolling = false;
  }
}

async function updateOnline(name, value) {
  if (onlineBusy || !onlineRoom) return;
  onlineBusy = true;
  try {
    onlineRoom = await online.act(onlineRoom.code, onlineRoom.revision, name, value);
    onlineOffline = false;
  } catch (error) {
    if (error.status === 409) {
      const current = await online.view(onlineRoom.code);
      if (current) onlineRoom = current;
      if (name === "ready" && onlineRoom && !onlineRoom.match) {
        onlineRoom = await online.act(onlineRoom.code, onlineRoom.revision, name, value);
        onlineOffline = false;
        return;
      }
      render();
    }
    throw error;
  } finally {
    onlineBusy = false;
  }
}

function onlineView() {
  const room = onlineRoom;
  if (location.protocol === "file:" || !onlineCatalog) {
    return `${heading("Multiplayer", "Online play", "Play a private match with another manager.")}
      <section class="card">${section("Connect to the game server")}
        <p>${location.protocol === "file:" || onlineOffline
          ? "Run <code>node server.js</code> in the project folder, then open the address it prints."
          : "Connecting to the Creasecraft server…"}</p>
        <p>Both players open the same server address. The host creates a room and shares its invitation code.</p>
      </section>`;
  }

  if (!room) {
    const teams = onlineCatalog[onlineSetup.format].map(team => [team.id, team.name]);
    return `${heading("Multiplayer", "Online play", "Create or join a private head-to-head match.")}
      <div class="dashboard-grid room-lobby">
        <section class="card">${section("Create a room")}
          <div class="form-grid">
            ${field("Your display name", `<input data-online-draft="hostName" type="text" maxlength="24" autocomplete="nickname" value="${esc(onlineSetup.hostName)}">`)}
            ${field("Format", select("online-format", Object.entries(formatName), onlineSetup.format, "Online format"))}
            ${field("Home team", select("online-team", teams, onlineSetup.team || teams[0][0], "Home team"))}
            ${field("Pitch", select("online-pitch", pitches, onlineSetup.pitch, "Online pitch"))}
          </div>
          <div class="actions spaced-actions">${action("Create room", "online-create", "primary")}</div>
        </section>
        <section class="card">${section("Join a room")}
          <div class="form-grid">
            ${field("Your display name", `<input data-online-draft="joinName" type="text" maxlength="24" autocomplete="nickname" value="${esc(onlineSetup.joinName)}">`)}
            ${field("Room code", `<input data-online-draft="code" type="text" maxlength="10" autocomplete="off" autocapitalize="characters" value="${esc(onlineCodeFromRoute() ?? onlineSetup.code)}">`)}
          </div>
          <div class="actions spaced-actions">${action("Join room", "online-join", "primary")}</div>
        </section>
      </div>`;
  }

  const seat = room[room.you];
  const opponent = room[room.you === "home" ? "away" : "home"];
  const availability = onlineOffline ? badge("Reconnecting", "bad") : badge("Connected", "good");
  const title = `${teamName(room.home.teamId)} vs ${room.away ? teamName(room.away.teamId) : "Awaiting opponent"}`;
  const intro = heading("Multiplayer", title, `${formatName[room.format]} · You manage ${teamName(seat.teamId)}`,
    `${availability}${action("Back to online lobby", "online-leave", "ghost")}`);
  if (room.match) return `${intro}${matchBody(room.match, seat.teamId, "online")}`;
  const invitation = `${location.origin}${location.pathname}#online/${room.code}`;
  const teams = room.teams.filter(team => team.id !== opponent?.teamId).map(team => [team.id, team.name]);
  return `${intro}
    <section class="card">${section("Room invitation")}
      <div class="room-code"><output aria-label="Room code">${esc(room.code)}</output><input id="online-invite" readonly aria-label="Room invite link" value="${esc(invitation)}">${action("Copy invite link", "online-copy")}</div>
      <p class="form-hint">Share this link or the room code. Use a separate browser profile to open both seats on one device.</p>
    </section>
    <section class="card">${section("Prematch lobby", badge(room.pitch + " pitch"))}
      <div class="metric-grid">${metric("Home", room.home.name, room.home.ready ? "Ready" : "Preparing")}${metric("Away", room.away?.name ?? "Waiting for guest", room.away?.ready ? "Ready" : room.away ? "Preparing" : "")}</div>
      <div class="form-grid">${field("Your team", select("online-room-team", teams, seat.teamId, "Your team"))}</div>
      <div class="actions spaced-actions">${action(seat.ready ? "Cancel ready" : "Ready to play", "online-ready", seat.ready ? "secondary" : "primary", seat.ready ? "no" : "yes")}</div>
    </section>`;
}

function trainingView() {
  const career = state.career;
  const squad = model.getSquad(career);
  const focus = [["batting", "Batting"], ["bowling", "Bowling"], ["fielding", "Fielding"], ["keeping", "Wicketkeeping"], ["recovery", "Recovery"]];
  return `${heading("Player Development", "Training ground", "Assign one training or recovery session to each player per round.")}
    <section class="card">${section("Senior programme", badge(`Facility level ${club().facilities.training}`))}
      ${table(["Player", "Role", "Age", "BAT", "BWL", "FLD", "WK", "Form", "Fatigue", "Session"], squad.map(player => {
        const used = player.trainedRound === `${career.season}:${career.round}`;
        return `<tr><td><strong>${esc(player.name)}</strong></td><td>${esc(player.role)}</td><td>${player.age}</td><td>${player.batting}</td><td>${player.bowling}</td><td>${player.fielding}</td><td>${player.keeping}</td><td>${Math.round(player.form)}</td><td>${Math.round(player.fatigue)}%</td><td>${used ? badge("Complete", "good") : `<div class="actions compact-actions">${select(`training-${player.id}`, focus, "batting", `Session for ${player.name}`)}${action("Assign", "train", "secondary", player.id)}</div>`}</td></tr>`;
      }), "Player training")}
    </section>`;
}

function recruitmentView() {
  const career = state.career;
  const squad = model.getSquad(career);
  const agents = model.getFreeAgents(career);
  return `${heading("Squad Building", "Recruitment", "Scout available players before offering a deal.", link("Player auctions", "auction"))}
    <div class="metric-grid">${metric("Club Balance", money(club().budget), "Available funds")}${metric("Squad Size", squad.length, "Senior players")}${metric("Free Agents", agents.length, "Available to scout")}</div>
    <section class="card">${section("Free agent market")}
      ${agents.length ? table(["Player", "Role", "Age", "Scout report", "Fee", "Wage / round", "Action"], agents.map(player => {
        const report = career.scouting[`${club().id}:${player.id}`];
        return `<tr><td><strong>${esc(player.name)}</strong></td><td>${esc(player.role)}</td><td>${player.age}</td>
          <td>${report ? `<strong>${esc(report.assessment)}</strong><br><small>${esc(report.strengths.join(" · "))} · Potential ${esc(report.potential)}</small>` : action("Scout", "scout", "ghost", player.id)}</td>
          <td>${money(model.signingFee(player))}</td><td>${money(player.wage)}</td><td>${auction.isListed(career, player.id) ? badge("At auction") : action("Sign", "sign", "secondary", player.id)}</td></tr>`;
      }), "Free agent market") : empty("The current market is empty. New players arrive next season.")}
    </section>
    <section class="card">${section("Senior contracts")}
      ${table(["Player", "Role", "Wage / round", "Action"], squad.map(player => `<tr><td><strong>${esc(player.name)}</strong></td><td>${esc(player.role)}</td><td>${money(player.wage)}</td><td>${auction.isListed(career, player.id) ? badge("At auction") : action("Release", "release", "ghost", player.id, squad.length <= 11 || !!state.match)}</td></tr>`), "Senior contracts")}
    </section>`;
}

function auctionView() {
  const career = state.career;
  const market = auction.get(career);
  const active = auction.currentLot(career);
  const player = active && model.getPlayer(career, active.playerId);
  const canOpen = auction.canOpen(career) && !state.match;
  const open = auction.isOpen(career);
  const playerName = lot => model.getPlayer(career, lot.playerId)?.name ?? "Player";
  const reserve = auction.reserveRulesFor(career);
  const title = heading("Transfer Market", "Player auctions", "Bid against rival clubs or offer an eligible squad player at a reserve price.", link("Free agents", "recruitment"));
  const balance = `<div class="metric-grid">${metric("Club balance", money(club().budget))}${metric("Squad size", `${model.getSquad(career).length} / 21`)}${metric("Auction", open ? "Open" : market ? "Closed" : "Ready", open ? `Season ${market.season} · Round ${market.round}` : "")}</div>`;
  const candidates = auction.listCandidates(career);
  const listedId = candidates.some(item => item.id === auctionListId) ? auctionListId : candidates[0]?.id;
  const availability = open ? `${action("Pass remaining lots", "auction-close")}` : action("Open auction", "auction-open", "primary", "", !canOpen);
  let liveLot = "";
  if (active && player) {
    const bid = auction.bidStatus(career);
    liveLot = `<section class="card">
      ${section(`On the block · ${player.name}`, badge(player.role))}
      <p>${player.age} years old · ${esc(player.style)} · ${money(player.wage)} per round · ${active.sellerId ? esc(teamName(active.sellerId)) : "Free agent"}</p>
      <div class="metric-grid">
        ${metric("Reserve", money(active.reserve))}
        ${metric("Current offer", active.bid ? money(active.bid) : "—", active.bidderId ? teamName(active.bidderId) : "Awaiting first bid")}
        ${metric("Next bid", money(bid.minimum), `${money(active.increment)} increment`)}
      </div>
      <div class="form-grid">
        ${field("Your bid (₹)", `<input id="auction-bid-amount" type="number" min="${bid.minimum}" step="${active.increment}" value="${bid.minimum}" ${bid.canBid ? "" : "disabled"}>`)}
      </div>
      <div class="actions spaced-actions">${action("Place bid", "auction-bid", "primary", active.id, !bid.canBid)}${action("Pass on lot", "auction-pass", "secondary", active.id)}${active.sellerId === club().id && !active.bid ? action("Withdraw lot", "auction-withdraw", "ghost", active.id) : ""}</div>
      ${bid.reason ? `<p class="form-hint">${esc(bid.reason)}</p>` : ""}
      ${active.history.length ? table(["Club", "Bid"], active.history.slice().reverse().map(entry => `<tr><td>${esc(teamName(entry.bidderId))}</td><td>${money(entry.amount)}</td></tr>`), "Bid history") : ""}
    </section>`;
  }
  const listing = open && listedId && !state.match ? `<section class="card">${section("List a squad player")}
    <div class="form-grid">
      ${field("Player", select("auction-list-player", candidates.map(item => [item.id, `${item.name} · ${item.role}`]), listedId, "Player to list"))}
      ${field("Reserve (₹)", `<input id="auction-reserve" type="number" min="${reserve.minimum}" max="${reserve.maximum}" step="${reserve.increment}" value="${auction.listingReserve(career, listedId)}" aria-describedby="auction-reserve-help">`)}
    </div>
    <p id="auction-reserve-help" class="form-hint">Set the reserve in ${money(reserve.increment)} increments.</p>
    <div class="actions spaced-actions">${action("Add to auction", "auction-list", "secondary", listedId)}</div>
  </section>` : "";
  const queued = open ? market.lots.filter(lot => lot.status === "pending") : [];
  const upcoming = queued.length ? `<section class="card">${section("Upcoming lots")}
    ${table(["Player", "Seller", "Reserve", "Action"], queued.map(lot => `<tr><td>${esc(playerName(lot))}</td><td>${lot.sellerId == null ? "Free agent" : esc(teamName(lot.sellerId))}</td><td>${money(lot.reserve)}</td><td>${lot.sellerId === club().id ? action("Withdraw", "auction-withdraw", "ghost", lot.id) : "—"}</td></tr>`), "Upcoming auction lots")}</section>` : "";
  const recent = market?.lots.filter(lot => lot.text).slice().reverse() ?? [];
  const docket = recent.length ? table(["Player", "Outcome"], recent.map(lot => `<tr><td>${esc(playerName(lot))}</td><td>${esc(auctionResultText(lot.text))}</td></tr>`), "Auction results") : empty("Settled lots will appear here.");
  return `${title}${balance}
    <section class="card">${section(open ? "Current auction" : "Auction room", availability)}
      <p>${open ? "Resolve each lot by bidding or passing. The market advances after settlement." : state.match ? "Finish your current club match before opening an auction." : canOpen ? "Open this round's market to review the first lot." : "The next auction opens in a new round."}</p>
      ${market?.lastResult?.text ? `<p class="auction-receipt">${esc(auctionResultText(market.lastResult.text))}</p>` : ""}
    </section>${liveLot}${listing}${upcoming}<section class="card">${section("Settled lots")}${docket}</section>`;
}

function officeView() {
  const career = state.career;
  const team = club();
  const squad = model.getSquad(career);
  const transactions = career.ledger.filter(entry => entry.clubId === team.id).slice(0, 20);
  const mailbox = career.inbox.filter(entry => !entry.clubId || entry.clubId === team.id).slice(0, 12);
  const facilities = [["training", "Training Centre"], ["academy", "Youth Academy"], ["stadium", "Stadium"]];
  const canSwitch = career.season === 1 && career.round === 1 && !state.match;
  return `${heading("Club Administration", "Club office", team.ground ?? team.city)}
    <div class="metric-grid">${metric("Club Balance", money(team.budget), "Available funds")}${metric("Round Payroll", money(squad.reduce((sum, player) => sum + player.wage, 0)), `${squad.length} senior contracts`)}${metric("Stadium Level", team.facilities.stadium, "Affects matchday income")}</div>
    <section class="card">${section("Facilities")}
      <div class="facility-grid">${facilities.map(([key, name]) => {
        const cost = model.facilityCost(team, key, state.career);
        return `<article class="facility"><strong>${name}</strong><p>Level ${team.facilities[key]} / 5</p>${cost == null ? badge("Maximum level") : action(`Upgrade · ${money(cost)}`, "upgrade", "secondary", key, team.budget < cost)}</article>`;
      }).join("")}</div>
      <div class="actions facility-actions">${action("Promote academy prospect", "youth", "secondary", "", team.youthSeason === career.season || !!state.match)}</div>
    </section>
    <div class="dashboard-grid">
      <section class="card">${section("Recent transactions")}
        ${transactions.length ? table(["Round", "Entry", "Amount", "Balance"], transactions.map(entry => `<tr><td>${entry.round}</td><td>${esc(entry.label)}</td><td>${entry.amount > 0 ? "+" : ""}${money(entry.amount)}</td><td>${money(entry.balance)}</td></tr>`), "Club financial ledger") : empty("Transactions will appear here as you run the club.")}
      </section>
      <section class="card">${section("Club inbox")}
        ${mailbox.length ? `<ul class="activity-list">${mailbox.map(entry => `<li><strong>${esc(entry.title)}</strong><p>${esc(entry.body)}</p></li>`).join("")}</ul>` : empty("No club messages yet.")}
      </section>
    </div>
    ${canSwitch ? `<section class="card">${section("Choose your club")}<div class="form-grid"><label class="field"><span>Managed club</span>${select("switch-club", career.teams.map(item => [item.id, item.name]), team.id, "Managed club")}</label></div><p class="form-hint">Club selection is available until you start the opening match.</p></section>` : ""}
    <section class="card">${section("Local career save")}
      <div class="actions">${action("Download career", "career-export")}<label class="field"><span>Import career</span><input type="file" data-input="career-import" accept=".json,application/json"></label></div>
    </section>
    `;
}
let recordsFormat = "T20";
let recordsClubOnly = false;
const competitionStatsFilters = {};

function recordsView() {
  const career = state.career;
  const players = recordsClubOnly ? model.getSquad(career) : career.players;
  const statistics = players.map(player => ({ player, figures: model.playerStats(player, recordsFormat) })).filter(row => row.figures.matches);
  const batting = statistics.filter(row => row.figures.innings).sort((a, b) => b.figures.runs - a.figures.runs || b.figures.best - a.figures.best);
  const bowling = statistics.filter(row => row.figures.bowlingInnings).sort((a, b) => b.figures.wickets - a.figures.wickets || a.figures.bowlingRuns - b.figures.bowlingRuns);
  const history = (career.history ?? []).slice().reverse();

  return `${heading("Club and league", "Records", "Season leaderboards, career totals and competition winners.")}
    <div data-career-competition-stats></div>
    <div class="filter-bar">${formatTabs("records-format", recordsFormat)}<label class="checkbox"><input type="checkbox" data-input="records-club" ${recordsClubOnly ? "checked" : ""}> Current squad only</label></div>
    <section class="card">${section("Batting leaders")}
      ${batting.length ? table(["Player", "M", "Inns", "Runs", "HS", "Avg", "SR", "4s", "6s"], batting.slice(0, 20).map(({ player, figures: f }) => `<tr><td><strong>${esc(player.name)}</strong></td><td>${f.matches}</td><td>${f.innings}</td><td>${f.runs}</td><td>${f.best}${f.bestNotOut ? "*" : ""}</td><td>${average(f.runs, f.innings - f.notOuts)}</td><td>${average(f.runs * 100, f.balls)}</td><td>${f.fours}</td><td>${f.sixes}</td></tr>`), "Career batting leaders") : empty("Batting figures appear after a round is completed.")}
    </section>
    <section class="card">${section("Bowling leaders")}
      ${bowling.length ? table(["Player", "M", "Overs", "Runs", "Wkts", "Best", "Avg", "Econ"], bowling.slice(0, 20).map(({ player, figures: f }) => `<tr><td><strong>${esc(player.name)}</strong></td><td>${f.matches}</td><td>${engine.formatOvers(f.bowlingBalls)}</td><td>${f.bowlingRuns}</td><td>${f.wickets}</td><td>${f.bestBowling ? `${f.bestBowling.wickets}/${f.bestBowling.runs}` : "—"}</td><td>${average(f.bowlingRuns, f.wickets)}</td><td>${average(f.bowlingRuns * 6, f.bowlingBalls)}</td></tr>`), "Career bowling leaders") : empty("Bowling figures appear after a round is completed.")}
    </section>
    <section class="card">${section("Roll of honour")}
      ${history.length ? table(["Season", "T20 League", "One Day League", "First-Class", "T20 Cup", "One Day Cup", "Promoted", "Relegated"], history.map(item => `<tr><td>${item.season}</td><td>${esc(teamName(item.competitions.T20?.championId))}</td><td>${esc(teamName(item.competitions.ODI?.championId))}</td><td>${esc(teamName(item.competitions.FC?.championId))}</td><td>${esc(teamName(item.cups?.["t20-cup"]?.championId))}</td><td>${esc(teamName(item.cups?.["odi-cup"]?.championId))}</td><td>${esc(teamName(item.promotion?.promotedId))}</td><td>${esc(teamName(item.promotion?.relegatedId))}</td></tr>`), "League and cup records by season") : empty("Champions and promotions are recorded when a new season begins.")}
    </section>`;
}

function selectedPlayer() {
  const playerId = location.hash.split("/")[1];
  return model.getSquad(state.career).find(player => player.id === playerId);
}

function playerView() {
  const player = selectedPlayer();
  const formats = domesticFormats.map(format => ({ label: formatName[format], stats: model.playerStats(player, format) }));
  return `${heading("Player Profile", player.name, `${club().name} · ${player.role} · Age ${player.age}`, link("Back to squad", "squad"))}
    <div class="metric-grid">
      ${metric("Batting", player.batting)}
      ${metric("Bowling", player.bowling)}
      ${metric("Fielding", player.fielding)}
      ${metric("Keeping", player.keeping)}
    </div>
    <section class="card">${section("Player status")}
      ${table(["Bowling style", "Form", "Fatigue", "Potential", "Wage / round"], [`<tr><td>${esc(player.style)}</td><td>${player.form}</td><td>${player.fatigue}%</td><td>${player.potential}</td><td>${money(player.wage)}</td></tr>`], "Player status")}
    </section>
    <section class="card">${section("Career batting")}
      ${table(["Format", "M", "Inns", "Runs", "HS", "Avg", "SR"], formats.map(({ label, stats }) => `<tr><td>${esc(label)}</td><td>${stats.matches}</td><td>${stats.innings}</td><td>${stats.runs}</td><td>${stats.best}${stats.bestNotOut ? "*" : ""}</td><td>${average(stats.runs, stats.innings - stats.notOuts)}</td><td>${average(stats.runs * 100, stats.balls)}</td></tr>`), "Player batting records")}
    </section>
    <section class="card">${section("Career bowling")}
      ${table(["Format", "Overs", "Runs", "Wkts", "Best", "Avg", "Econ"], formats.map(({ label, stats }) => `<tr><td>${esc(label)}</td><td>${engine.formatOvers(stats.bowlingBalls)}</td><td>${stats.bowlingRuns}</td><td>${stats.wickets}</td><td>${stats.bestBowling ? `${stats.bestBowling.wickets}/${stats.bestBowling.runs}` : "—"}</td><td>${average(stats.bowlingRuns, stats.wickets)}</td><td>${average(stats.bowlingRuns * 6, stats.bowlingBalls)}</td></tr>`), "Player bowling records")}
    </section>`;
}

function productionWeek() {
  if (!production) return null;
  const fixture = nextFixture();
  const { season, round } = state.career;
  const week = state.matchweek;
  if (week?.season !== season || week.round !== round || week.fixtureId !== (fixture?.id ?? null)) {
    state.matchweek = { season, round, fixtureId: fixture?.id ?? null, openedAt: Date.now(), phase: "OPEN" };
  }
  if (state.match) state.matchweek.phase = state.match.status === "complete" ? "FINAL" : "LIVE";
  return state.matchweek;
}

function ensureOrdersEditable(format) {
  if (format === nextFixture()?.format && ["ORDERS_LOCKED", "LIVE", "FINAL"].includes(productionWeek()?.phase)) {
    throw new Error("The playing XI and match orders are locked for this fixture.");
  }
}

function prepareMatch(fixture) {
  if (auction.isOpen(state.career)) throw new Error("Close the open player auction before starting a match.");
  const plan = currentPlan(fixture.format);
  const homePlan = currentPlan(fixture.format, fixture.homeId);
  const ids = model.getLineup(state.career, club().id, fixture.format).map(player => player.id);
  const pitch = fixture.homeId === club().id ? homePlan.pitch : club(fixture.homeId).pitch;
  const bowlers = [...new Set(plan.bowlers.filter(id => ids.includes(id)))];
  return model.createMatch(state.career, fixture, {
    toss: plan.toss,
    tossTeamId: club().id,
    pitch,
    battingIntent: plan.intent,
    keeperId: ids.includes(plan.keeperId) ? plan.keeperId : undefined,
    bowlingOrder: production && !bowlers.length ? undefined : bowlers,
    fieldPreset: plan.fieldPreset,
  });
}

function lockProductionMatchweek() {
  const week = productionWeek();
  const fixture = nextFixture();
  if (!week || !fixture || week.phase !== "OPEN") throw new Error("There are no open orders to lock.");
  week.preparedMatch = prepareMatch(fixture);
  week.phase = "ORDERS_LOCKED";
  week.orderLockAt = Date.now();
}

function unlockProductionMatchweek() {
  const week = productionWeek();
  if (week?.phase !== "ORDERS_LOCKED") throw new Error("Orders can only be unlocked before kickoff.");
  week.phase = "OPEN";
  delete week.orderLockAt;
  delete week.preparedMatch;
}

function startMatch() {
  const fixture = nextFixture();
  if (!fixture || state.match) throw new Error("A new match cannot start right now.");
  if (auction.isOpen(state.career)) throw new Error("Close the open player auction before starting a match.");
  if (!production) {
    state.match = prepareMatch(fixture);
    return;
  }
  const week = productionWeek();
  if (week.phase === "OPEN") lockProductionMatchweek();
  if (!week.preparedMatch) throw new Error("Lock a valid playing XI before kickoff.");
  state.match = week.preparedMatch;
  delete week.preparedMatch;
  week.phase = "LIVE";
  week.kickoffAt = Date.now();
}

function rememberSettlement(fixture) {
  if (!production) return;
  const week = state.matchweek;
  if (!week || week.season !== state.career.season || week.round !== state.career.round - 1) return;
  state.lastMatchweek = {
    season: week.season, round: week.round, phase: "SETTLED", openedAt: week.openedAt,
    orderLockAt: week.orderLockAt, kickoffAt: week.kickoffAt, closedAt: Date.now(),
    text: fixture?.result?.text ?? "Free matchweek settled",
    format: fixture?.format, opponent: fixture ? opposition(fixture).name : undefined,
  };
  delete state.matchweek;
}

function productionData() {
  const career = state.career;
  const team = club();
  const fixture = nextFixture();
  const week = productionWeek();
  const locked = week?.preparedMatch ?? state.match;
  const committed = auction.get(career)?.lots
    .filter(lot => lot.status === "open" && lot.bidderId === team.id)
    .reduce((total, lot) => total + (lot.bid ?? 0), 0) ?? 0;
  const { preparedMatch, ...dates } = week;
  const homePitch = fixture?.homeId === team.id ? currentPlan(fixture.format).pitch : club(fixture?.homeId)?.pitch;
  const lastCompleted = career.fixtures.filter(entry => ownFixture(entry) && entry.result).at(-1);
  return {
    club: { id: team.id, name: team.name, budget: team.budget },
    season: career.season,
    round: career.round,
    squadFormat,
    squad: model.getSquad(career).map(player => ({
      ...player, attributes: engine.resolvePlayerAttributes?.(player) ?? player.attributes,
    })),
    lineupIds: model.getLineup(career, team.id, squadFormat).map(player => player.id),
    fixtureLineupIds: fixture ? model.getLineup(career, team.id, fixture.format).map(player => player.id) : [],
    plan: currentPlan(),
    pitchLabel: locked?.pitch ?? homePitch ?? "Balanced",
    pitchProfile: locked && locked.engineVersion !== "v2" ? undefined
      : locked?.pitchProfile ?? model.fixturePitchProfile(career, fixture, homePitch),
    fixture: fixture ? {
      id: fixture.id, opponent: opposition(fixture).name, format: fixture.format,
      venue: club(fixture.homeId).ground, home: fixture.homeId === team.id,
    } : null,
    match: state.match ? { status: state.match.status, result: state.match.result, engineVersion: state.match.engineVersion ?? "v1" } : null,
    week: dates,
    lastResult: state.lastMatchweek ?? (lastCompleted ? {
      phase: "SETTLED", text: resultText(lastCompleted), format: lastCompleted.format, round: lastCompleted.round,
      opponent: opposition(lastCompleted).name,
    } : null),
    finance: model.financialOverview(career, team.id, committed),
    ledger: career.ledger.filter(entry => entry.clubId === team.id).slice(0, 24).map(entry => ({
      ...entry, description: entry.label,
    })),
    blocked: auction.isOpen(career) ? "Finish the player auction before playing the fixture." : undefined,
    seasonFinished: seasonFinished(),
  };
}

function soloDeliveryLabData() {
  const career = state.career;
  const team = club();
  const fixture = nextFixture();
  const format = fixture?.format ?? squadFormat;
  const plan = currentPlan(format);
  const locked = state.matchweek?.preparedMatch ?? state.match;
  const homePitch = fixture?.homeId === team.id ? plan.pitch : club(fixture?.homeId)?.pitch;
  const pitchLabel = locked?.pitch ?? homePitch ?? plan.pitch;
  const pitchProfile = locked?.pitchProfile ?? model.fixturePitchProfile(career, fixture, pitchLabel) ?? engine.resolvePitchProfile?.(pitchLabel);
  const squad = model.getSquad(career).map(player => ({
    ...player, attributes: engine.resolvePlayerAttributes?.(player) ?? player.attributes,
  }));
  const t20Plan = currentPlan("T20");
  const currentFixtureIsT20 = fixture?.format === "T20";
  const t20PitchLabel = currentFixtureIsT20 ? pitchLabel : t20Plan.pitch;
  const t20PitchProfile = (currentFixtureIsT20 ? pitchProfile
    : model.fixturePitchProfile(career, { homeId: team.id }, t20PitchLabel))
    ?? engine.resolvePitchProfile?.(t20PitchLabel);
  return {
    sourceKey: `solo:${team.id}`,
    clubName: team.name,
    squad,
    format,
    lineupIds: model.getLineup(career, team.id, format).map(player => player.id),
    plan,
    pitchLabel,
    pitchProfile,
    t20LineupIds: labLineupIds(team.lineups.T20, squad),
    t20Plan, t20PitchLabel, t20PitchProfile,
    backHref: "#squad",
  };
}

function recordMatch() {
  if (state.match?.status !== "complete") throw new Error("Finish the fixture before advancing.");
  const fixture = nextFixture();
  if (production) productionWeek();
  const message = state.match.result.text;
  model.playRound(state.career, state.match);
  rememberSettlement(fixture);
  state.match = null;
  squadFormat = nextFixture()?.format ?? squadFormat;
  leagueFormat = nextFixture()?.format ?? leagueFormat;
  showMessage(`Round complete. ${message}`);
  navigate(production ? "matchweek" : "overview");
}

function skipRound() {
  if (nextFixture() || seasonFinished()) throw new Error("There is no free matchweek to advance.");
  if (production) productionWeek();
  model.playRound(state.career);
  rememberSettlement(null);
  squadFormat = nextFixture()?.format ?? squadFormat;
  showMessage("Round complete.");
  navigate(production ? "matchweek" : "overview");
}

function matchOperation(match, name, value) {
  if (name === "bowler" && !value) {
    match.innings[match.inningsIndex].nextBowlerId = null;
    return;
  }
  const operations = {
    ball: engine.playBall,
    over: engine.playOver,
    session: engine.playSession,
    simulate: engine.simulate,
    declare: engine.declareInnings,
    "follow-on": engine.chooseFollowOn,
    "new-ball": engine.takeNewBall,
    intent: engine.setBattingIntent,
    bowler: engine.setBowler,
  };
  if (operations[name](match, name === "follow-on" ? value === "yes" : value) === false) {
    throw new Error("That match action is unavailable.");
  }
}

function editLineup(direction, id) {
  ensureOrdersEditable(squadFormat);
  const career = state.career;
  const ids = model.getLineup(career, club().id, squadFormat).map(player => player.id);
  const index = ids.indexOf(id);
  if (direction === "xi-add" && index < 0 && ids.length < 11) ids.push(id);
  if (direction === "xi-remove" && index >= 0) ids.splice(index, 1);
  const next = index + (direction === "xi-up" ? -1 : 1);
  if ((direction === "xi-up" || direction === "xi-down") && index >= 0 && next >= 0 && next < ids.length) {
    [ids[index], ids[next]] = [ids[next], ids[index]];
  }
  model.setLineup(career, ids, club().id, squadFormat);
}

function navigate(route) {
  location.hash = route;
}

function routeName() {
  const route = location.hash.slice(1).split("/")[0];
  if (route === "review" && reviewFixture()) return route;
  if (route === "player" && selectedPlayer()) return route;
  return routes.includes(route) ? route : "overview";
}

function render() {
  const route = routeName();
  const requestedLeagueLab = leagueDeliveryLabRequested();
  const visibleLeague = requestedLeagueLab && leagueClient.snapshot?.code !== leagueCodeFromRoute() ? null : leagueClient.snapshot;
  const inLeagueLab = requestedLeagueLab && Boolean(visibleLeague);
  const team = route === "league" && visibleLeague?.club ? visibleLeague.club : club();
  const fixture = nextFixture();
  const titles = { overview: "Overview", squad: "Squad & XI", match: "Match Centre", fixtures: "Fixtures", tables: "League Tables", cups: "Cups", records: "Records", training: "Training", recruitment: "Recruitment", auction: "Player Auctions", office: "Club Office", international: "Test Cricket", online: "Quick Online Match", league: "Online Career", review: "Scorecard", player: "Player Profile", matchweek: "Matchweek", account: "Account", "delivery-lab": "Delivery Lab" };
  const title = route === "league" && location.hash.split("/")[2] === "calendar" ? "Season calendar" : titles[inLeagueLab ? "delivery-lab" : route];
  document.querySelector("#sidebar-club").innerHTML = `<div class="club-profile">${crest(team)}<div class="club-meta"><strong>${esc(team.name)}</strong><small>${esc(team.city === team.name ? team.ground : team.city)}</small></div></div>`;
  const networkView = route === "online" || route === "league";
  const context = networkView
    ? (route === "league" && visibleLeague?.name) || "Multiplayer"
    : route === "international" ? "International" : `Season ${state.career.season} · ${seasonFinished() ? "Complete" : `Round ${fixture?.round ?? state.career.round}`}`;
  document.querySelector("#topbar").innerHTML = `<div class="topbar-context"><span>${esc(title)}</span><span>${esc(context)}</span></div><div class="topbar-status">${networkView ? "" : badge(saveAvailable ? "Local save" : "Save unavailable", saveAvailable ? "" : "bad")}</div>`;
  renderLeagueScheduleBar(route === "league" && visibleLeague?.founding && visibleLeague.code === visibleLeagueCode() ? visibleLeague : null,
    route === "league" && !visibleLeagueCode() && leagueClient.founding?.gameTime ? leagueClient.founding : null);
  for (const item of document.querySelectorAll(".nav-link")) {
    const active = item.getAttribute("href") === `#${route === "review" ? "fixtures" : route === "player" ? "squad" : route}`;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  const pages = { overview, squad: squadView, match: matchView, fixtures: fixturesView, tables: tablesView, cups: cupsView, records: recordsView, training: trainingView, recruitment: recruitmentView, auction: auctionView, office: officeView, international: internationalView, online: onlineView, review: reviewView, player: playerView };
  if (route === "delivery-lab" || inLeagueLab) {
    globalThis.CreasecraftDashboard?.clear();
    production.renderLab(view, inLeagueLab ? leagueDeliveryLabData() : soloDeliveryLabData());
  } else if (onLeagueSquad() || production && ["squad", "matchweek", "account"].includes(route)) {
    globalThis.CreasecraftDashboard?.clear();
    if (onLeagueSquad()) production.render(view, "squad", leagueSquadData());
    else production.render(view, route, productionData());
  } else if (route === "overview" && globalThis.CreasecraftDashboard) {
    production?.clear();
    globalThis.CreasecraftDashboard.render(view, overviewData());
  } else {
    production?.clear();
    globalThis.CreasecraftDashboard?.clear();
    if (route === "league") renderLeague();
    else view.innerHTML = pages[route]();
    if (route === "records") {
      globalThis.CricketCompetitionStats.mount(view.querySelector("[data-career-competition-stats]"), competitionStatsFilters,
        (season, competition) => globalThis.CricketCompetitionStats.collect(state.career, season, competition), undefined, club().name);
    }
  }
  document.title = `${title} · Creasecraft`;
}

const commands = {
  "career-export": exportCareer,
  "squad-format": value => { squadFormat = value; },
  "fixture-format": value => { listFormat = value; },
  "table-format": value => { leagueFormat = value; leagueDivision = null; },
  "choose-cup": value => { cupId = value; },
  "auction-open": () => {
    if (state.match || productionWeek()?.phase === "ORDERS_LOCKED") throw new Error("Finish your current club match first.");
    auction.create(state.career);
  },
  "auction-bid": id => auction.bid(state.career, view.querySelector("#auction-bid-amount").valueAsNumber, id),
  "auction-pass": id => auction.pass(state.career, id),
  "auction-close": () => auction.close(state.career),
  "auction-list": id => auction.listPlayer(state.career, id, view.querySelector("#auction-reserve").valueAsNumber),
  "auction-withdraw": id => auction.withdraw(state.career, id),
  "records-format": value => { recordsFormat = value; },
  "auto-xi": () => {
    ensureOrdersEditable(squadFormat);
    model.autoSelect(state.career, club().id, squadFormat);
    showMessage(`${squadFormat} playing XI selected.`);
  },
  "xi-add": id => editLineup("xi-add", id),
  "xi-remove": id => editLineup("xi-remove", id),
  "xi-up": id => editLineup("xi-up", id),
  "xi-down": id => editLineup("xi-down", id),
  "start-match": startMatch,
  "production-lock": lockProductionMatchweek,
  "production-unlock": unlockProductionMatchweek,
  "production-start": () => { startMatch(); navigate("match"); },
  "quick-round": () => {
    startMatch();
    engine.simulate(state.match);
  },
  ball: () => engine.playBall(state.match),
  over: () => engine.playOver(state.match),
  simulate: () => engine.simulate(state.match),
  "record-match": recordMatch,
  "skip-round": skipRound,
  session: () => matchOperation(state.match, "session"),
  declare: () => matchOperation(state.match, "declare"),
  "follow-on": value => matchOperation(state.match, "follow-on", value),
  "new-ball": () => matchOperation(state.match, "new-ball"),
  "test-create": () => {
    const { home, away, control, tests } = testSetup;
    state.international = international.createSeries({ homeId: home, awayId: away, managedId: control === "home" ? home : away, tests });
  },
  "test-start": () => international.startMatch(state.international, {
    intent: testSetup.intent,
    pitch: testSetup.pitch === "home" || state.international.managedId !== state.international.home.id ? undefined : testSetup.pitch,
    toss: testSetup.toss,
    ...(production ? { engineVersion: "v2" } : {}),
  }),
  "test-record-match": () => international.recordMatch(state.international),
  "test-new": () => {
    const series = state.international;
    state.testHistory = [...(state.testHistory ?? []), { home: series.home.id, away: series.away.id, tally: international.tally(series) }].slice(-20);
    state.international = null;
  },
  "online-create": async () => {
    if (onlineBusy) return;
    onlineBusy = true;
    try {
      const { format, team, pitch, hostName } = onlineSetup;
      useRoom(await online.create({ format, teamId: team || undefined, pitch, name: hostName }));
    } finally {
      onlineBusy = false;
    }
  },
  "online-join": async () => {
    if (onlineBusy) return;
    onlineBusy = true;
    try {
      const code = view.querySelector('[data-online-draft="code"]').value;
      useRoom(await online.join(code, { name: onlineSetup.joinName }));
    } finally {
      onlineBusy = false;
    }
  },
  "online-leave": () => {
    if (onlineBusy) throw new Error("Wait for the current room action to finish.");
    onlineRoom = null;
    onlineCheckedCode = null;
    navigate("online");
  },
  "online-copy": async () => {
    const input = view.querySelector("#online-invite");
    try {
      await navigator.clipboard.writeText(input.value);
      showMessage("Invitation link copied.");
    } catch {
      input.select();
      showMessage("Invitation selected. Copy it with Ctrl+C or Command+C.");
    }
  },
  "online-ready": value => updateOnline("ready", value === "yes"),
  "online-follow-on": value => updateOnline("follow-on", value === "yes"),
  ...Object.fromEntries(["ball", "over", "declare", "new-ball"].map(name => [`online-${name}`, () => updateOnline(name)])),
  ...Object.fromEntries(["ball", "over", "session", "simulate", "declare", "new-ball", "follow-on"].map(name => [
    `league-${name}`, (value, control) => updateLeague(
      name, name === "follow-on" ? value === "yes" : undefined, control.closest("[data-league-match-fixture]")?.dataset.leagueMatchFixture
    )
  ])),
  ...Object.fromEntries(["ball", "over", "session", "simulate", "declare", "follow-on", "new-ball"].map(name =>
    [`test-${name}`, value => matchOperation(state.international.match, name, value)])),
  review: id => navigate("review/" + id),
  train: id => {
    const focus = [...view.querySelectorAll("select[data-input]")].find(field => field.dataset.input === `training-${id}`)?.value;
    const player = model.trainPlayer(state.career, id, focus);
    showMessage(`${player?.name ?? "Player"} completed training.`);
  },
  scout: id => {
    model.scoutPlayer(state.career, id);
    showMessage("Scout report ready.");
  },
  sign: id => {
    const player = model.signPlayer(state.career, id);
    showMessage(`${player?.name ?? "Player"} joined the club.`);
  },
  release: id => {
    const snapshot = productionWeek()?.preparedMatch ?? state.match;
    if ([snapshot?.home, snapshot?.away].some(team => team?.id === club().id && team.players.some(player => player.id === id))) {
      throw new Error("A player in the locked XI cannot be released before this fixture.");
    }
    const player = model.getSquad(state.career).find(item => item.id === id);
    if (player && window.confirm(`Release ${player.name} from your club?`)) {
      model.releasePlayer(state.career, id);
      showMessage(`${player.name} was released.`);
    }
  },
  upgrade: key => {
    model.upgradeFacility(state.career, key);
    showMessage("Facility upgraded.");
  },
  youth: () => {
    const player = model.youthIntake(state.career);
    showMessage(`${player?.name ?? "A prospect"} joined the senior squad.`);
  },
  "new-season": () => {
    model.newSeason(state.career);
    squadFormat = nextFixture()?.format || "T20";
    leagueFormat = squadFormat;
    showMessage(`Season ${state.career.season} is ready.`);
    navigate("overview");
  }
};

async function applyInput(input) {
  const { value, checked } = input;
  const key = input.dataset.input;
  if (key.startsWith("test-player-")) {
    const side = international.managedSide(state.international);
    const index = Number(key.split("-").at(-1));
    const lineup = side.lineup.slice();
    const previous = lineup.indexOf(value);
    if (previous >= 0) lineup[previous] = lineup[index];
    lineup[index] = value;
    international.setLineup(state.international, lineup);
    return true;
  }
  if (key.startsWith("test-") && Object.hasOwn(testSetup, key.slice(5))) {
    testSetup[key.slice(5)] = value;
    return true;
  }
  switch (input.dataset.input) {
    case "plan-intent": updatePlan({ intent: value }); break;
    case "plan-toss": updatePlan({ toss: value }); break;
    case "plan-pitch": updatePlan({ pitch: value }); break;
    case "plan-keeper": updatePlan({ keeperId: value }); break;
    case "plan-field":
      if (!fieldPresets.includes(value)) throw new Error("Choose a supported field preset.");
      updatePlan({ fieldPreset: value });
      break;
    case "only-club": onlyClub = checked; break;
    case "fixture-competition": competitionFilter = value; break;
    case "league-division": leagueDivision = Number(value); break;
    case "auction-list-player": auctionListId = value; break;
    case "online-format": onlineSetup.format = value; onlineSetup.team = ""; break;
    case "online-team": onlineSetup.team = value; break;
    case "online-pitch": onlineSetup.pitch = value; break;
    case "online-room-team": await updateOnline("team", value); break;
    case "online-live-intent": await updateOnline("intent", value); break;
    case "online-live-bowler": await updateOnline("bowler", value); break;
    case "league-live-intent":
    case "league-live-bowler":
      await updateLeague(key === "league-live-intent" ? "intent" : "bowler", value,
        input.closest("[data-league-match-fixture]")?.dataset.leagueMatchFixture);
      break;
    case "records-club": recordsClubOnly = checked; break;
    case "test-live-intent": matchOperation(state.international.match, "intent", value); break;
    case "test-live-bowler": matchOperation(state.international.match, "bowler", value); break;
    case "live-intent": engine.setBattingIntent(state.match, value); break;
    case "live-bowler":
      if (value) engine.setBowler(state.match, value);
      else state.match.innings[state.match.inningsIndex].nextBowlerId = null;
      break;
    case "switch-club":
      if (productionWeek()?.phase !== "OPEN" && production) throw new Error("Unlock your orders before choosing a different club.");
      model.selectClub(state.career, value);
      if (production) delete state.matchweek;
      squadFormat = nextFixture()?.format || "T20";
      leagueFormat = squadFormat;
      showMessage(`You now manage ${club().name}.`);
      break;
    default:
      if (!input.dataset.input.startsWith("plan-bowler-")) return false;
      {
        const bowlers = [...currentPlan().bowlers];
        const index = Number(input.dataset.input.split("-").at(-1));
        const prior = bowlers.indexOf(value);
        if (value && prior >= 0) bowlers[prior] = "";
        bowlers[index] = value;
        updatePlan({ bowlers: Array.from(bowlers, value => value || "") });
      }
  }
  return true;
}

function restoreFocus(control, kind) {
  if (control !== document.activeElement) return () => {};
  const value = control.dataset[kind];
  const matching = element => element.dataset[kind] === value && (kind !== "action" || element.dataset.value === control.dataset.value);
  return () => {
    const replacement = [...view.querySelectorAll(`[data-${kind}]`)].find(matching);
    if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
  };
}

view.addEventListener("click", async event => {
  const control = event.target.closest("button[data-action]");
  if (!control || control.disabled) return;
  const command = commands[control.dataset.action];
  if (!command) return;
  const focus = restoreFocus(control, "action");
  try {
    if (onLeagueSquad()) {
      await applyLeagueSquadAction(control.dataset.action, control.dataset.value);
      focus();
      return;
    }
    await command(control.dataset.value, control);
    if (control.dataset.action === "online-copy" || control.dataset.action === "career-export") return;
    if (!control.dataset.action.startsWith("online-") && !control.dataset.action.startsWith("league-")) saveGame();
    render();
    focus();
  } catch (error) {
    showMessage(error.message);
  }
});

view.addEventListener("change", async event => {
  const control = event.target.closest("[data-input]");
  if (!control) return;
  const focus = restoreFocus(control, "input");
  try {
    if (onLeagueSquad()) {
      await applyLeagueSquadInput(control);
      focus();
      return;
    }
    const changed = control.dataset.input === "career-import" ? await importCareer(control.files?.[0]) : await applyInput(control);
    if (!changed) return;
    if (!control.dataset.input.startsWith("online-") && !control.dataset.input.startsWith("league-")) saveGame();
    render();
    focus();
  } catch (error) {
    render();
    focus();
    showMessage(error.message);
  }
});

view.addEventListener("input", event => {
  const input = event.target.closest("[data-online-draft]");
  if (input) onlineSetup[input.dataset.onlineDraft] = input.value;
});

window.addEventListener("hashchange", () => {
  if (routeName() === "squad" && nextFixture()) squadFormat = nextFixture().format;
  render();
  document.querySelector("#main-content").focus({ preventScroll: true });
  window.scrollTo(0, 0);
  if (routeName() === "online") syncOnline();
  if (routeName() === "league") syncLeague();
});
window.addEventListener("creasecraft:save-error", () => {
  saveAvailable = false;
  showMessage("Career could not be saved. Download it from Club Office before closing.");
});
document.querySelector(".skip-link").addEventListener("click", event => {
  event.preventDefault();
  document.querySelector("#main-content").focus();
});
render();
if (routeName() === "online") syncOnline();
if (routeName() === "league") syncLeague();
setInterval(syncOnline, 1700);
setInterval(syncLeague, 2000);
setInterval(tickLeagueClock, 1000);
