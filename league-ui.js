(function (root) {
  "use strict";

  const instances = new WeakMap();
  const formats = { FC: "First-class", T20: "Twenty20", ODI: "One Day" };
  const battingIntents = ["Defensive", "Cautious", "Balanced", "Positive", "Aggressive"];
  const playbackSpeeds = [1, 2, 3, 5, 10, 20, 50];
  const feedPollMs = 1800;
  const trainingOptions = [
    ["batting", "Batting"], ["bowling", "Bowling"], ["fielding", "Fielding"],
    ["keeping", "Wicketkeeping"], ["recovery", "Recovery"]
  ];
  const pages = {
    overview: "League office", match: "Match centre", fixtures: "Fixtures", tables: "League tables",
    stats: "Stats", cups: "Cups", squad: "Squad & XI", training: "Training", market: "Recruitment",
    auctions: "Auctions", club: "Club office"
  };
  const moneyFormat = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0
  });
  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const utcFormat = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });

  function text(value) {
    return String(value ?? "").replace(/[&<>"']/g, character =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  }

  function money(amount) {
    return Number.isFinite(amount) ? moneyFormat.format(amount) : "—";
  }

  function asArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function timeLabel(value) {
    return Number.isFinite(value) ? dateFormat.format(value) : "";
  }

  function time(value) {
    return Number.isFinite(value) ? `<time datetime="${new Date(value).toISOString()}">${text(timeLabel(value))}</time>` : "—";
  }

  function utcTime(value) {
    return Number.isFinite(value)
      ? `<time datetime="${new Date(value).toISOString()}">${text(utcFormat.format(value))} UTC</time>`
      : "Awaiting schedule";
  }

  function badge(label, tone = "") {
    return `<span class="badge ${tone}">${text(label)}</span>`;
  }

  function empty(detail) {
    return `<p class="empty-state">${text(detail)}</p>`;
  }

  function header(title, subtitle, actions = "") {
    return `<header class="page-header"><div><p class="eyebrow">Shared online career</p><h1>${text(title)}</h1>
      ${subtitle ? `<p class="page-description">${text(subtitle)}</p>` : ""}
      </div>${actions ? `<div class="actions">${actions}</div>` : ""}</header>`;
  }

  function section(title, content, actions = "") {
    return `<section class="card league-card"><div class="section-header"><h2>${text(title)}</h2>${actions}</div>${content}</section>`;
  }

  function metric(label, value, detail = "") {
    return `<article class="metric"><p class="metric-label">${text(label)}</p><strong class="metric-value">${text(value)}</strong>
      ${detail ? `<small>${text(detail)}</small>` : ""}</article>`;
  }

  function button(label, action, value = "", options = {}) {
    return `<button type="button" class="button ${options.primary ? "primary" : "secondary"}"
      data-league-action="${text(action)}" data-league-value="${text(value)}"${options.disabled ? " disabled" : ""}>${text(label)}</button>`;
  }

  function submit(label, disabled = false) {
    return `<button class="button primary" type="submit"${disabled ? " disabled" : ""}>${text(label)}</button>`;
  }

  function field(label, control) {
    return `<label class="field">${text(label)}${control}</label>`;
  }

  function select(name, choices, selected = "", label = "") {
    return `<select name="${text(name)}"${label ? ` aria-label="${text(label)}"` : ""}>${choices.map(([value, display]) =>
      `<option value="${text(value)}"${String(selected) === String(value) ? " selected" : ""}>${text(display)}</option>`
    ).join("")}</select>`;
  }

  function input(name, value = "", attributes = "") {
    return `<input name="${text(name)}" value="${text(value)}"${attributes ? ` ${attributes}` : ""}>`;
  }

  function form(action, content, draft = action) {
    return `<form data-league-form="${text(action)}" data-league-draft="${text(draft)}">${content}</form>`;
  }

  function grid(content) {
    return `<div class="form-grid league-form-grid">${content}</div>`;
  }

  function table(label, headings, rows) {
    if (!rows.length) return empty("Nothing to show yet.");
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="${text(label)}"><table><thead>
      <tr>${headings.map(heading => `<th scope="col">${text(heading)}</th>`).join("")}</tr>
      </thead><tbody>${rows.join("")}</tbody></table></div>`;
  }

  function row(cells, own = false) {
    return `<tr${own ? ` class="highlight-row"` : ""}>${cells.map(cell => `<td>${cell}</td>`).join("")}</tr>`;
  }

  function tabs(key, options, current) {
    return `<div class="tabs league-tabs" aria-label="${text(key)}">${options.map(([value, label]) => `<button type="button"
      data-league-action="tab-${text(key)}" data-league-value="${text(value)}" aria-pressed="${String(current) === String(value)}">${text(label)}</button>`
    ).join("")}</div>`;
  }

  function clubName(league, id) {
    return asArray(league.clubs).find(club => club.id === id)?.name ?? "To be decided";
  }

  function managerName(league, clubId) {
    return asArray(league.members).find(member => member.clubId === clubId)?.name ?? "";
  }

  function nameOfCompetition(league, fixture) {
    return asArray(league.competitions).find(competition => competition.id === fixture.competitionId)?.name
      ?? formats[fixture.format] ?? fixture.format;
  }

  function divisionLabel(division, pyramid) {
    return `${pyramid ? "Tier" : "Division"} ${division}`;
  }

  function seasonPyramid(league, season = league) {
    const pyramid = league.founding?.pyramid;
    if (season === league) return pyramid?.active ? pyramid : null;
    return asArray(season.standings?.T20).length > 2 ? season.pyramid ?? pyramid : null;
  }

  function fixtureCompetition(league, fixture, season) {
    const name = nameOfCompetition(league, fixture);
    const pyramid = seasonPyramid(league, season);
    return league.founding && (pyramid || season.season > 1) && fixture.kind === "league" && fixture.division
      ? `${name} · ${divisionLabel(fixture.division, pyramid)}` : name;
  }

  function leagueSeason(league, state) {
    if (!league.founding || state.archiveSeason === "current") return league;
    return asArray(league.archives).find(archive => String(archive.season) === state.archiveSeason) ?? league;
  }

  function seasonTabs(league, season) {
    if (!league.founding || !asArray(league.archives).length) return "";
    const seasons = [...league.archives].sort((a, b) => b.season - a.season);
    return tabs("Season", [["current", `Season ${league.season} (current)`],
      ...seasons.map(archive => [archive.season, archive.season === 1 ? "Season 1 (founding)" : `Season ${archive.season}`])],
    season === league ? "current" : season.season);
  }

  function fixtureTitle(league, fixture) {
    return `${clubName(league, fixture.homeId)} vs ${clubName(league, fixture.awayId)}`;
  }

  function resultLabel(league, fixture) {
    if (!fixture.result) return fixture.homeId && fixture.awayId ? "Scheduled" : "Awaiting teams";
    if (typeof fixture.result === "string") return fixture.result;
    const result = fixture.result;
    if (result.tieBreak && result.advanceId) {
      const method = result.tieBreak.type === "bowl-out" ? "bowl-out" : "Super Over";
      return `${clubName(league, result.advanceId)} won the ${method}`;
    }
    return result.text ?? (result.winnerId ? `${clubName(league, result.winnerId)} won` : "Complete");
  }

  function clubOptions(teams) {
    return asArray(teams).map(team => [team.id, team.name]);
  }

  function draftValue(state, draft, name, fallback = "") {
    return state.drafts.get(draft)?.[name] ?? fallback;
  }

  function checkNotice(context) {
    return context.error ? `<p class="notice error league-notice" role="alert">${text(context.error)}</p>` : "";
  }

  function foundingRegistration(context, state) {
    const founding = context.founding;
    if (!founding || context.inviteCode) return "";
    const firstRegistration = founding.phase === "registration";
    const pyramid = founding.pyramid;
    const entryDivision = founding.entryDivision ?? founding.lowestDivision ?? pyramid?.entryTier;
    const entrySeason = founding.entrySeason ?? (Number.isFinite(founding.season) ? founding.season + 1 : null);
    const seats = Math.max(0, founding.capacity - founding.members);
    const progress = firstRegistration ? `<div class="league-seat-progress"><strong>${text(founding.members)} of ${text(founding.capacity)} clubs registered</strong>
      <progress value="${text(founding.members)}" max="${text(founding.capacity)}" aria-label="Founding league clubs registered"></progress>
      <small>${text(seats)} ${seats === 1 ? "place" : "places"} available</small></div>` : "";
    const entry = `${text(divisionLabel(entryDivision ?? 2, pyramid))}${entrySeason ? ` · Season ${text(entrySeason)}` : ""}`;
    const destination = pyramid ? entry : `the lowest division${founding.canQueue ? ` (${entry})` : ""}`;
    let action;
    if (founding.code) {
      action = `<a class="button primary" href="#league/${encodeURIComponent(founding.code)}">${(founding.season ?? 1) > 1 ? "Open my club" : "Open my founding club"}</a>`;
    } else if (founding.queued) {
      action = `<p role="status"><strong>${text(founding.queued.clubName)}</strong> is on the waiting list for Season ${text(founding.queued.season)} in ${text(divisionLabel(founding.queued.division, pyramid))}.</p>`;
    } else if (!firstRegistration && !founding.canQueue) {
      action = empty(founding.phase === "complete" ? "The season has finished. Check back for the next registration window." : "Registration for the next season is full.");
    } else if (!founding.enabled) {
      action = `<p class="form-hint">Founding registration is paused while this server’s HTTPS sign-in is being set up.</p>
        <a class="button secondary" href="#account">Check sign-in status</a>`;
    } else if (!context.account) {
      action = `<a class="button primary" href="${text(context.signInHref)}">${firstRegistration ? "Sign in to register a club" : "Sign in to join the waiting list"}</a>`;
    } else {
      action = form("join-founding", `${grid([
        field("Your club name", input("clubName", "", 'type="text" minlength="2" maxlength="40" required')),
        field("Your display name", input("displayName", context.account.displayName, 'type="text" minlength="2" maxlength="24" required autocomplete="nickname"')),
      ].join(""))}<div class="actions spaced-actions">${submit(firstRegistration ? "Register my club" : "Join the waiting list", context.busy || state.pending || !context.joinFounding)}</div>`);
    }
    const description = firstRegistration
      ? `<p>Register a club name and get 16 players, a recommended T20 XI, and ${money(founding.startingBudget ?? 250000)}. Founding squads start with comparable strength and different player profiles.</p>
        <p>Weekly fixtures are published after eight managers join.</p>`
      : `<p>New clubs enter ${destination} when the next calendar is published${founding.startingBudget == null ? "" : ` with ${money(founding.startingBudget)} in starting funds`}.</p>`;
    return section(firstRegistration || (founding.season ?? 1) === 1 ? "Founding T20 League" : "Scheduled T20 League", `${description}
      ${progress}${action}`);
  }

  function guestPage(context, state) {
    const title = context.lobby?.name ?? "Online Leagues";
    if (context.serverReady !== true) {
      return `${header(title, "Manage clubs with friends in a shared domestic career.")}${checkNotice(context)}
        ${section("Connect to the league server", context.serverReady === null
          ? "<p>Connecting to the league server…</p>"
          : "<p>Open Creasecraft from its game server to play in an online league. Start it with <code>node server.js</code>.</p>")}`;
    }
    if (context.lobby?.founding) {
      const action = context.account
        ? '<a class="button primary" href="#league">Open online leagues</a>'
        : `<a class="button primary" href="${text(context.signInHref)}">Sign in to open your club</a>`;
      return `${header(title, "Scheduled T20 competition")}${checkNotice(context)}
        ${section("Founding league registration", `<p>Registered clubs are linked to their manager’s account. Open Online Career to check registration status.</p>${action}`)}`;
    }

    const inviteCode = context.inviteCode ?? draftValue(state, "invite", "code");
    const teams = asArray(context.teams);
    const inviteTeams = context.lobby ? asArray(context.lobby.teams ?? context.lobby.clubs) : teams;
    const available = context.lobby ? inviteTeams.filter(team => team.eligible ?? team.available) : inviteTeams;
    const resumeTeams = clubOptions(inviteTeams);
    const joinTeams = clubOptions(available);
    const createTeams = clubOptions(teams);
    const hours = asArray(context.roundHours).length ? context.roundHours : [6, 12, 24, 48, 72];
    const locked = context.busy || state.pending;
    const needsSignIn = context.accountsRequired && !context.account;

    const create = form("create", `${grid([
      field("League name", input("name", "", 'type="text" minlength="2" maxlength="40" required')),
      field("Your display name", input("displayName", "", 'type="text" maxlength="24" required autocomplete="nickname"')),
      field("Your club", select("clubId", createTeams, "", "Your club")),
      field("Time per round", select("roundHours", hours.map(hour => [hour, `${hour} ${hour === 1 ? "hour" : "hours"}`]), 24)),
    ].join(""))}<div class="actions spaced-actions">${submit("Create league", locked || !teams.length || needsSignIn)}</div>`);
    const lookup = form("invite", `${grid(field("Invite code", input("code", inviteCode,
      'type="text" required maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false"')))}
      <div class="actions spaced-actions">${submit("Find league", locked)}</div>`);
    const join = context.inviteCode && joinTeams.length
      ? form("join", `${grid([
        field("Your display name", input("displayName", "", 'type="text" maxlength="24" required autocomplete="nickname"')),
        field("Choose a club", select("clubId", joinTeams, "", "Choose a club")),
      ].join(""))}<div class="actions spaced-actions">${submit("Join league", locked || needsSignIn)}</div>`, `join-${context.inviteCode}`)
      : context.inviteCode && context.lobby && !context.lobby.unavailable
        ? empty("There are no clubs available to claim right now.") : "";
    const resume = context.inviteCode && resumeTeams.length
      ? `<details class="league-detail"><summary>Resume your club</summary>
      ${form("resume", `${grid([
        field("Club", select("clubId", resumeTeams, "", "Club to resume")),
        field("Club access key", input("key", "", 'type="password" required maxlength="128" autocomplete="current-password"')),
      ].join(""))}<div class="actions spaced-actions">${submit(context.account ? "Link existing club" : "Resume club", locked)}</div>`, `resume-${context.inviteCode}`)}</details>`
      : "";

    return `${header(title, "Claim a club and manage it through scheduled leagues, cups and live auctions.")}
      ${needsSignIn ? section("Online account", `<p>Sign in to create a league or claim an available club. Existing club keys can be linked after sign-in.</p><a class="button primary" href="${text(context.signInHref)}">Sign in</a>`) : ""}
      ${checkNotice(context)}${foundingRegistration(context, state)}<div class="dashboard-grid league-guest-grid">
        ${section(context.lobby ? `Join ${context.lobby.name}` : "Join a league", `${lookup}${join}${resume}`)}
        ${section("Create a league", create)}
      </div>`;
  }

  function leagueHeader(context, state) {
    const league = context.league;
    const pyramid = seasonPyramid(league);
    const division = league.club?.division ?? league.clubs?.find(club => club.id === league.club?.id)?.division;
    const subtitle = [league.club?.name, league.founding && league.season === 1 && !pyramid ? "Founding league" : division ? divisionLabel(division, pyramid) : "", `Season ${league.season}`].filter(Boolean).join(" · ");
    const week = league.founding ? asArray(league.fixtures).find(fixture => Number.isFinite(fixture.week))?.week : null;
    const activeRound = week ? `Week ${week}` : `Round ${league.round}`;
    const actions = `${context.reconnecting ? badge("Reconnecting", "warning") : ""}
      ${badge(league.phase === "lobby" ? league.founding ? "Registration" : "Lobby" : league.phase === "offseason" ? "Season complete" : activeRound, "good")}
      ${button("Back to leagues", "leave")}`;
    const nav = tabs("Section", Object.entries(pages).filter(([key]) => !league.founding || key !== "auctions"), state.page);
    return `${header(league.name, subtitle, actions)}${checkNotice(context)}${nav}`;
  }

  function invitePanel(context, state) {
    const league = context.league;
    const code = context.inviteCode ?? league.code;
    let inviteLink = "";
    if (code && root.location) {
      const url = new URL(root.location.href);
      url.hash = `league/${encodeURIComponent(code)}`;
      inviteLink = url.href;
    }
    const access = context.accessKey;
    return `<details class="league-detail league-invite" data-league-details="invite"${league.phase === "lobby" || access || state.openDetails.has("invite") ? " open" : ""}>
      <summary>Invitations and club access</summary>
      <div class="league-invite-row"><strong>League code</strong><code>${text(code || "—")}</code>
      ${inviteLink ? button("Copy invitation", "copy-invite", inviteLink) : ""}</div>
      ${league.accountLinked ? `<p class="form-hint">This club is linked to your account. Sign in to return from another browser.</p>` : access ? `<div class="league-key"><strong>Your club access key</strong><p>Save this private key to resume your club in another browser.</p>
        <div class="actions">${input("accessKey", access, `type="${state.revealKey ? "text" : "password"}" readonly aria-label="Club access key"`)}
          ${button(state.revealKey ? "Hide" : "Show", "reveal-key")}${button("Copy access key", "copy-key")}</div></div>` :
        `<p class="form-hint">Use your saved club access key to resume on another device. Generating a new key replaces the current one.</p>
          ${button("Generate new club key", "rotate-key", "", { disabled: context.busy || state.pending })}`}
      ${!league.accountLinked && context.accountsRequired ? (context.account
        ? button("Link club to my account", "claim-account", "", { disabled: context.busy || state.pending })
        : `<a class="button secondary" href="${text(context.signInHref)}">Sign in to link this club</a>`) : ""}
    </details>`;
  }

  function overview(context, state) {
    const league = context.league;
    if (league.founding) return foundingOverview(context);
    const fixture = league.fixture;
    const isHost = league.managerId === league.hostId;
    const locked = context.busy || state.pending;
    const clubs = asArray(league.clubs);
    const managers = asArray(league.members);
    const host = managers.find(member => member.id === league.hostId)?.name;
    const isOffseason = league.phase === "offseason";
    const inLobby = league.phase === "lobby";
    const ready = asArray(league.ready);
    const controls = !isHost ? "" : inLobby
      ? button("Start season", "start-league", "", { primary: true, disabled: locked })
      : isOffseason ? button("Start next season", "new-season", "", { primary: true, disabled: locked })
      : button("Advance round", "advance-round", "", { primary: true, disabled: locked || !league.canAdvance });
    const readyLabel = fixture
      ? `${ready.filter(clubId => [fixture.homeId, fixture.awayId].includes(clubId)).length} clubs ready`
      : "";
    const nextFixture = fixture
      ? `<div class="league-next-fixture"><strong>${text(fixtureTitle(league, fixture))}</strong>
        <small>${text(nameOfCompetition(league, fixture))}${readyLabel ? ` · ${text(readyLabel)}` : ""}</small>
        ${button("Open match centre", "tab-Section", "match")}</div>`
      : `<p>${inLobby ? "The host starts the season when your friends have joined." : isOffseason
        ? "Review the final tables and cups before the next season starts."
        : "Your club has no fixture in this round. Use the time for training or recruitment."}</p>`;
    const clubRows = clubs.map(club => {
      const manager = managers.find(member => member.clubId === club.id);
      const own = club.id === league.club?.id;
      return row([`<strong>${text(club.name)}</strong>${own ? " " + badge("Your club", "good") : ""}`,
        club.division ? `Division ${text(club.division)}` : "—", manager ? text(manager.name) : badge("AI manager", "neutral"),
        manager?.id === league.hostId ? badge("Host") : ready.includes(club.id) ? badge("Match ready", "good") : "—"], own);
    });
    const lead = `<div class="metric-grid league-metrics">
      ${metric("Club funds", money(league.club?.budget))}${metric("Managers", `${managers.length} / ${clubs.length || 8}`, host ? `${host} hosts` : "")}
      ${metric("Round deadline", timeLabel(league.deadlineAt) || "—", inLobby ? "Season has yet to start" : "")}
    </div>`;
    const historyRows = asArray(league.history).slice().reverse().map(record => row([
      text(record.season),
      text(record.promotion?.promotedId ? clubName(league, record.promotion.promotedId) : "—"),
      text(record.promotion?.relegatedId ? clubName(league, record.promotion.relegatedId) : "—"),
      ...["t20-cup", "odi-cup"].map(id => text(record.cups?.[id]?.championId
        ? clubName(league, record.cups[id].championId) : "—")),
    ]));
    const history = historyRows.length ? section("Season history",
      table("Season history", ["Season", "Promoted", "Relegated", "T20 Cup", "One Day Cup"], historyRows)) : "";
    const waiting = asArray(league.waitingFixtureIds).length;
    const waitingText = waiting ? `<p class="form-hint">${waiting} managed ${waiting === 1 ? "fixture" : "fixtures"} to finish before early advancement.</p>` : "";
    return `${lead}<div class="dashboard-grid league-overview-grid">
      ${section(inLobby ? "Season lobby" : isOffseason ? "Season rollover" : "Current round",
        `${nextFixture}${Number.isFinite(league.matchweek?.orderLockAt) ? `<p class="form-hint">Orders lock ${time(league.matchweek.orderLockAt)}. Scheduled kickoff ${time(league.matchweek.kickoffAt)}.</p>` : ""}
        ${Number.isFinite(league.deadlineAt) ? `<p class="form-hint">Round closes ${time(league.deadlineAt)}. The server resolves unfinished fixtures at the deadline.</p>` : ""}
        ${isHost ? waitingText : ""}${league.auction?.hasActiveLots && isHost ? '<p class="form-hint">Active auction lots must close before an early advance.</p>' : ""}`, controls)}
      ${section("League access", invitePanel(context, state))}
      </div>${section("Clubs and managers", table("League clubs", ["Club", "Division", "Managed by", "Status"], clubRows))}${history}`;
  }

  function pyramidRule(pyramid) {
    const up = pyramid.promotionPlaces === 1 ? "the top club" : `the top ${pyramid.promotionPlaces} clubs`;
    const down = pyramid.relegationPlaces === 1 ? "the bottom club" : `the bottom ${pyramid.relegationPlaces} clubs`;
    return `At season end, promotion goes to ${up} in each of Tiers 2–${pyramid.tiers}. Relegation goes to ${down} in each of Tiers 1–${pyramid.tiers - 1}. Each move is one tier. All other clubs stay in their tier.`;
  }

  function pyramidOverview(league) {
    const pyramid = league.founding?.pyramid;
    if (!pyramid) return "";
    const strengthLabels = ["Strongest", "Strong", "Intermediate", "Developing", "Entry level"];
    const divisionSizes = new Map(asArray(league.standings?.T20).map(({ division, rows }) => [division, asArray(rows).length]));
    const own = pyramid.active ? league.club?.division : league.nextTier;
    const tiers = Array.from({ length: pyramid.tiers }, (_, index) => {
      const tier = index + 1;
      const rating = pyramid.strengths?.[Array.isArray(pyramid.strengths) ? index : tier];
      return row([
        `<strong>${text(divisionLabel(tier, pyramid))}</strong>${pyramid.active && own === tier ? ` ${badge("Your tier", "good")}` : ""}`,
        text(strengthLabels[index]), Number.isFinite(rating) ? `${text(rating)} / 100` : "—",
        ...(pyramid.active ? [text(divisionSizes.get(tier) ?? 0)] : []),
      ], own === tier);
    });
    const starts = pyramid.active ? "" : `<p>Season ${text(pyramid.startsInSeason ?? league.season + 1)} opens with ${text(pyramid.tiers)} tiers.${own ? ` Your club will start in ${text(divisionLabel(own, pyramid))}.` : ""}</p>`;
    const headers = ["Tier", "Level", "Starting XI target", ...(pyramid.active ? ["Clubs"] : [])];
    return section("League pyramid", `${starts}${table("Tier strength and membership", headers, tiers)}
      <p>New clubs enter in ${text(divisionLabel(pyramid.entryTier, pyramid))}.</p><p>${text(pyramidRule(pyramid))}</p>`);
  }


  function clubFixtures(league, fixtures = league.schedule) {
    const clubId = league.clubId ?? league.club?.id;
    return asArray(fixtures).filter(({ homeId, awayId }) => homeId === clubId || awayId === clubId);
  }

  function scheduledFoundingFixtures(fixtures) {
    return asArray(fixtures).filter(fixture => !fixture.result && Number.isFinite(fixture.kickoffAt))
      .sort((left, right) => left.kickoffAt - right.kickoffAt);
  }

  function nextFoundingFixture(league) {
    return scheduledFoundingFixtures(clubFixtures(league))[0] ?? null;
  }

  function leagueDateRows(items) {
    return `<dl class="league-scheduled-times">${items.map(([label, value]) => `<div><dt>${text(label)}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
  }

  function nextSeasonDates(league) {
    const transition = league.founding.transition ?? { season: league.season + 1,
      closesAt: league.founding.endsAt, rolloverAt: league.founding.rolloverAt };
    return [
      [`Season ${league.season} closes`, transition.closesAt],
      [`Season ${transition.season} fixtures published`, transition.rolloverAt],
      [`Season ${transition.season} opening round`, transition.startsAt],
    ].filter(([, at]) => Number.isFinite(at)).map(([label, at]) => [label, utcTime(at)]);
  }

  function seasonRecap(league, season) {
    const source = season === league ? league.founding : season;
    const clubId = league.clubId ?? league.club?.id;
    const pyramid = seasonPyramid(league, season);
    const table = asArray(season.standings?.T20).find(({ rows }) => asArray(rows).some(row => row.teamId === clubId));
    const position = table ? table.rows.findIndex(row => row.teamId === clubId) + 1 : 0;
    const placement = position ? `${position} of ${table.rows.length}${table.division && (pyramid || season.season > 1)
      ? " · " + divisionLabel(table.division, pyramid) : ""}` : "";
    const results = [];
    if (placement) results.push(["Your finish", text(placement)]);
    if (source.championId) results.push(["League champion", text(clubName(league, source.championId))]);
    if (source.cupWinnerId) results.push(["Cup winner", text(clubName(league, source.cupWinnerId))]);
    return results;
  }

  function currentSeasonPlacement(league) {
    const { founding } = league;
    const clubId = league.clubId ?? league.club?.id;
    const placement = asArray(founding.divisionChanges).find(change => change.clubId === clubId);
    if (!placement) return "";
    const pyramid = seasonPyramid(league);
    const division = divisionLabel(placement.to, pyramid);
    switch (placement.reason) {
      case "promotion": return `Promoted to ${division}`;
      case "relegation": return `Relegated to ${division}`;
      case "retained": return `Retained in ${division}`;
      case "joined": return `Joined in ${division}`;
      default: return `Placed in ${division}`;
    }
  }

  function nextFoundingRounds(league) {
    const scheduled = scheduledFoundingFixtures(league.schedule);
    const groups = new Map();
    for (const fixture of scheduled) {
      const group = groups.get(fixture.kickoffAt) ?? [];
      group.push(fixture);
      groups.set(fixture.kickoffAt, group);
    }
    return [...groups].slice(0, 2).map(([kickoff, fixtures]) => {
      const [first] = fixtures;
      const cupStage = { quarterfinal: "Cup quarter-finals", semifinal: "Cup semi-finals", final: "Cup final" }[first.stage];
      const live = fixtures.some(isScheduledLive);
      const label = cupStage ?? (first.week ? `Week ${first.week} league matches` : "League matches");
      return [label, live ? badge("Live", "good") : utcTime(kickoff)];
    });
  }

  function seasonHandover(league) {
    const offseason = league.phase === "offseason";
    const remaining = scheduledFoundingFixtures(league.schedule).length;
    const summary = offseason
      ? `All Season ${league.season} fixtures are complete. Fixtures for Season ${league.season + 1} publish automatically at rollover.`
      : remaining > 0
        ? `Your club has no remaining scheduled fixtures in Season ${league.season}. ${remaining} ${remaining === 1 ? "match remains" : "matches remain"} across the league and cup.`
        : `Season ${league.season} is awaiting its scheduled close.`;
    const dates = [...(offseason ? [] : nextFoundingRounds(league)), ...nextSeasonDates(league)];
    const recap = offseason ? seasonRecap(league, league) : [];
    if (Number.isFinite(league.nextTier)) recap.push(["Next season assignment", text(divisionLabel(league.nextTier, true))]);
    return `<div class="league-season-transition">
      <p>${text(summary)}</p>
      ${recap.length ? leagueDateRows(recap) : ""}
      ${dates.length ? leagueDateRows(dates) : ""}
      ${league.gameTime?.running === false ? '<p class="form-hint">The demo clock is paused. Scheduled play and rollover continue when the clock resumes.</p>' : ""}
    </div>`;
  }

  function previousSeasonRecap(league) {
    const archive = asArray(league.archives).find(item => item.season === league.season - 1);
    if (!archive) return "";
    const placement = currentSeasonPlacement(league);
    const recap = seasonRecap(league, archive);
    if (placement) recap.push([`Season ${league.season} placement`, text(placement)]);
    return section(`Season ${archive.season} recap`, leagueDateRows(recap) +
      button(`View Season ${archive.season} fixtures`, "season-fixtures", archive.season));
  }

  function lastFoundingResult(context) {
    const { league } = context;
    const previous = clubFixtures(league).filter(fixture => fixture.result)
      .sort((left, right) => right.kickoffAt - left.kickoffAt)[0];
    if (!previous) return "";
    const actions = context.getFixture && previous.replayAvailable
      ? button("Replay", "fixture-replay", previous.id)
      : button("View fixtures", "season-fixtures", "current");
    return section("Last result", `<p><strong>${text(fixtureTitle(league, previous))}</strong></p>
      <p>${text(resultLabel(league, previous))}</p>${scorecard(league, previous)}`, actions);
  }

  function upcomingFoundingFixture(league, fixture, actions = "") {
    return `<div class="league-next-fixture"><strong>${text(fixtureTitle(league, fixture))}</strong>
      <small>${text(fixtureCompetition(league, fixture, league))}</small>
      ${scheduledTimes(league, fixture)}${actions}</div>`;
  }

  function foundingOverview(context) {
    const { league } = context;
    const founding = league.founding;
    const pyramid = seasonPyramid(league);
    const managers = asArray(league.members);
    const divided = Boolean(pyramid) || league.season > 1;
    const fixture = nextFoundingFixture(league);
    const clubs = asArray(league.clubs).filter(club => managers.some(manager => manager.clubId === club.id));
    const clubRows = clubs.map(club => row([
      `<strong>${text(club.name)}</strong>${club.id === league.clubId ? " " + badge("Your club", "good") : ""}`,
      ...(divided ? [text(divisionLabel(club.division, pyramid))] : []),
      text(managerName(league, club.id)),
    ], club.id === league.clubId));
    let seasonStatus;
    if (league.phase === "lobby") {
      seasonStatus = `<p>Your starter squad is assigned. Prepare your T20 XI while seats fill. Training, signings, and facility upgrades open for everyone when the eighth manager joins.</p>
        ${button("Prepare your T20 XI", "open-match-squad", "T20", { primary: true })}`;
    } else if (league.phase === "offseason" || !fixture) {
      seasonStatus = seasonHandover(league) + button("View standings", "tab-Section", "tables");
    } else {
      const actions = league.fixture?.id === fixture.id ? button("Open match centre", "tab-Section", "match", { primary: true })
        : button("Open season calendar", "season-fixtures", "current", { primary: true });
      seasonStatus = upcomingFoundingFixture(league, fixture, actions);
    }
    const calendar = Number.isFinite(founding.startsAt) ? `<dl class="league-scheduled-times">
      <div><dt>Season starts</dt><dd>${utcTime(founding.startsAt)}</dd></div>
      <div><dt>Season closes</dt><dd>${utcTime(founding.endsAt)}</dd></div>
    </dl>` : `<p>League fixtures are scheduled for ${text(founding.kickoffWeekday ?? "Saturday")} at ${text(founding.kickoffTime ?? "18:00")} UTC.</p>`;
    const changes = asArray(founding.divisionChanges).map(change => row([
      `<strong>${text(clubName(league, change.clubId))}</strong>`,
      text(change.reason === "founding" ? "Founding table" : change.reason === "joined" ? "Waiting list" : change.from == null ? "—" : divisionLabel(change.from, change.reason === "seeded" ? null : pyramid)),
      text(divisionLabel(change.to, pyramid)),
      text(({ promotion: "Promoted", relegation: "Relegated", retained: "Retained", founding: "Seeded", seeded: "Seeded", joined: "New club" })[change.reason] ?? "—"),
    ], change.clubId === league.clubId));
    return `<div class="metric-grid league-metrics">${metric("Club funds", money(league.club?.budget))}
      ${metric("Human managers", league.phase === "lobby" ? `${managers.length} / ${founding.capacity}` : managers.length)}
      ${divided ? metric(pyramid ? "Your tier" : "Your division", divisionLabel(league.club?.division, pyramid), "T20") : metric("Competition", "T20", "Scheduled online career")}</div>
      <div class="dashboard-grid league-overview-grid">
        ${section(league.phase === "lobby" ? "Before the season" : league.phase === "offseason" ? "Season handover" : fixture ? "Next fixture" : "Season progress", seasonStatus)}
        ${section("Season calendar", `${calendar}${button("View all fixtures", "season-fixtures", "current")}`)}
      </div>
      ${league.phase !== "lobby" ? previousSeasonRecap(league) : ""}
      ${pyramidOverview(league)}
      ${section("Registered clubs", table("League clubs", divided ? ["Club", pyramid ? "Tier" : "Division", "Manager"] : ["Club", "Manager"], clubRows))}
      ${changes.length ? section(`Season ${league.season} ${pyramid ? "tier" : "division"} changes`, table(pyramid ? "Tier changes" : "Division changes", ["Club", "From", "To", "Placement"], changes)) : ""}`;
  }

  function scheduledTimes(league, fixture) {
    return `<dl class="league-scheduled-times">
      <div><dt>Orders lock</dt><dd>${utcTime(fixture.orderLockAt ?? league.matchweek?.orderLockAt)}</dd></div>
      <div><dt>Kickoff</dt><dd>${utcTime(fixture.kickoffAt ?? league.matchweek?.kickoffAt)}</dd></div>
    </dl>`;
  }

  function isScheduledLive(fixture) {
    return fixture?.scheduledLive && fixture.status === "live";
  }

  const coverageTabs = {
    info: "Info", live: "Live", scorecard: "Scorecard", squads: "Squads",
    overs: "Overs", graphs: "Graphs", highlights: "Highlights"
  };
  const enhancedCoverageTabs = { ...coverageTabs, wagon: "Wagon wheel" };

  function hasEnhancedCoverage(watch) {
    return watch?.detail?.spectating?.fieldingTraceVersion === 1;
  }

  function availableCoverageTabs(watch) {
    return hasEnhancedCoverage(watch) ? enhancedCoverageTabs : coverageTabs;
  }

  function startWatching(state, id, follow) {
    state.fixtureDetail = null;
    state.watch = { id, page: state.page, tab: "live", following: follow, paused: false, cursor: 0, detail: null, error: "",
      commentaryFollowing: true, commentaryScrollTop: 0, wagonSector: "all" };
  }

  function currentWatch(state) {
    return state.watch?.page === state.page ? state.watch : null;
  }

  function coverageData(league, watch) {
    const teamNames = Object.fromEntries(asArray(league.clubs).map(({ id, name }) => [id, name]));
    return root.CricketMatchCentre.build(watch.detail, watch.cursor, { atLiveEdge: watch.following, teamNames });
  }

  function commentaryOvers(balls) {
    return Number.isFinite(balls) ? Math.floor(balls / 6) + "." + balls % 6 : "—";
  }

  function rate(runs, balls, scale) {
    return Number.isFinite(runs) && balls > 0 ? (runs * scale / balls).toFixed(2) : "—";
  }

  const battingHeadings = [["R", "Runs"], ["B", "Balls faced"], ["4s", "Fours"], ["6s", "Sixes"], ["SR", "Strike rate"]];
  const bowlingHeadings = [["O", "Overs"], ["M", "Maidens"], ["R", "Runs conceded"], ["W", "Wickets"], ["ECO", "Economy rate"]];

  function figuresTable(label, headings, figures, full = false) {
    return '<div class="match-centre-table-scroll"' + (full ? ' tabindex="0" role="region" aria-label="' + text(label) + '"' : "") + '>' +
      '<table class="match-scorecard-table' + (full ? ' match-centre-table' : '') + '" aria-label="' + text(label) + '"><thead><tr>' +
      '<th scope="col">' + text(label) + '</th>' + (full ? '<th scope="col">Dismissal</th>' : '') +
      headings.map(([short, title]) => '<th scope="col" title="' + text(title) + '">' + text(short) + '</th>').join("") +
      '</tr></thead><tbody>' + figures.map(({ name, striker, marker, description, values }) =>
        '<tr><th scope="row" class="match-scorecard-player">' + text(name) +
        (striker || marker ? ' <span class="match-scorecard-strike" title="' + (marker ?? 'On strike') + '" aria-label="' +
          (marker ?? 'On strike') + '">*</span>' : "") + '</th>' +
        (full ? '<td class="match-centre-dismissal">' + text(description ?? "—") + '</td>' : "") +
        values.map(value => '<td>' + text(value ?? "—") + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>';
  }

  function battingFigures(batter, closing) {
    return {
      name: batter.name, striker: !closing && batter.striker, description: batter.dismissal || (batter.started ? "Not out" : "Did not bat"),
      values: [batter.runs, batter.balls, batter.fours, batter.sixes, rate(batter.runs, batter.balls, 100)]
    };
  }

  function bowlingFigures(bowler) {
    return {
      name: bowler.name,
      values: [commentaryOvers(bowler.balls), bowler.maidens, bowler.runs, bowler.wickets, rate(bowler.runs, bowler.balls, 6)]
    };
  }

  function creaseFigures(innings) {
    const batters = asArray(innings.crease?.batters);
    const bowler = innings.currentBowler ?? innings.crease?.bowler;
    const bowlers = [bowler, innings.previousBowler].filter(Boolean);
    const batting = batters.length ? figuresTable(innings.complete ? "Closing batters" : "Batter", battingHeadings,
      batters.map(batter => battingFigures(batter, innings.complete))) : "";
    const bowling = bowlers.length ? figuresTable("Bowler", bowlingHeadings, bowlers.map((row, index) => {
      const figures = bowlingFigures(row);
      if (index === 0 && !innings.complete) figures.marker = "Current bowler";
      return figures;
    })) : "";
    return '<div class="match-scorecard-figures">' + batting + bowling + '</div>';
  }

  function tossLabel(toss) {
    if (!toss?.winnerName) return "";
    if (toss.decision === "bat") return toss.winnerName + " chose to bat";
    if (toss.decision === "bowl" || toss.decision === "field") return toss.winnerName + " chose to bowl";
    return toss.winnerName + " won the toss";
  }

  function wicketSummary(wicket) {
    const figure = Number.isFinite(wicket.runs)
      ? " " + wicket.runs + (Number.isFinite(wicket.balls) ? " (" + wicket.balls + ")" : "") : "";
    const delivery = wicket.over ? " · " + wicket.over + " ov" : "";
    return (wicket.name ?? "Wicket") + (wicket.dismissal ? " " + wicket.dismissal : "") + figure +
      " · " + wicket.score + "/" + wicket.wickets + delivery;
  }

  function statDetails(items, cssClass) {
    return '<dl class="' + cssClass + '">' + items.map(([key, value]) => '<div><dt>' + text(key) + '</dt><dd>' +
      text(value) + '</dd></div>').join("") + '</dl>';
  }

  function spectatorSummary(league, watch, model) {
    const fixture = watch.detail?.fixture;
    const innings = model.current;
    if (!innings) {
      return fixture?.result && !watch.detail?.spectating ? empty("Ball-by-ball coverage is unavailable for this result.")
        : empty("Live scores appear when the first innings opens.");
    }
    const { runs, wickets, balls, target, maxBalls, crease } = innings;
    const ballsLeft = Number.isFinite(maxBalls) ? Math.max(0, maxBalls - balls) : null;
    const runsNeeded = Number.isFinite(target) && !innings.complete ? Math.max(0, target - runs) : null;
    const team = innings.teamName ?? clubName(league, innings.teamId);
    const label = model.final ? "Final score" : watch.following ? "Live" : watch.paused ? "Paused" : "Playback";
    const progress = !watch.following && !model.final ? '<small>Delivery ' + watch.cursor + ' of ' +
      model.available + ' available</small>' : "";
    const previous = model.previous.map(previousInnings => '<li><span>' + text(previousInnings.teamName) +
      (previousInnings.superOver ? " · Super Over" : "") + '</span><strong>' + previousInnings.runs + '/' +
      previousInnings.wickets + '</strong><small>' + commentaryOvers(previousInnings.balls) + ' ov</small></li>').join("");
    const context = [["Run rate", rate(runs, balls, 6)]];
    if (Number.isFinite(target)) context.push(["Target", target]);
    if (runsNeeded !== null && ballsLeft > 0) context.push(["Required rate", rate(runsNeeded, ballsLeft, 6)]);
    if (ballsLeft !== null && !innings.complete) context.push(["Balls left", ballsLeft]);
    const keyStats = [];
    if (crease?.partnership && Number.isFinite(crease.partnership.runs) && Number.isFinite(crease.partnership.balls)) {
      keyStats.push(["Partnership", crease.partnership.runs + " (" + crease.partnership.balls + " balls)"]);
    }
    if (innings.lastWicket) keyStats.push(["Last wicket", wicketSummary(innings.lastWicket)]);
    if (model.toss) keyStats.push(["Toss", tossLabel(model.toss)]);
    const status = model.final && fixture?.result ? resultLabel(league, fixture)
      : runsNeeded !== null ? team + " need " + runsNeeded + (runsNeeded === 1 ? " run" : " runs") +
        (ballsLeft !== null ? " from " + ballsLeft + (ballsLeft === 1 ? " ball" : " balls") : "")
      : innings.complete ? "Innings complete" : tossLabel(model.toss);

    return '<section class="match-scorecard" aria-label="Match score"><div class="match-scorecard-heading">' +
      '<div class="session-line">' + badge(label, watch.following && !model.final ? "good" : "neutral") + progress + '</div>' +
      '<h3 class="match-scorecard-team">' + text(team) + ' <small>' +
      (innings.superOver ? "Super Over" : "Innings " + text(innings.number)) + '</small></h3>' +
      '<div class="match-scorecard-score"><strong>' + runs + '/' + wickets + '</strong><span>' + commentaryOvers(balls) +
      (Number.isFinite(maxBalls) ? ' of ' + commentaryOvers(maxBalls) : '') + ' overs</span></div>' +
      (status ? '<p>' + text(status) + '</p>' : '') + '</div>' + statDetails(context, "match-scorecard-context") +
      (previous ? '<ul class="match-scorecard-previous" aria-label="Earlier innings">' + previous + '</ul>' : '') +
      (crease ? creaseFigures(innings) : '<p class="form-hint">' + (balls ? "Player figures are unavailable for this replay." :
        "Waiting for the opening players.") + '</p>') +
      (keyStats.length ? statDetails(keyStats, "match-centre-key-stats") : '') + '</section>';
  }

  function matchCentreCard(heading, content) {
    return '<section class="match-centre-card"><h3 class="match-centre-card-heading">' + text(heading) + '</h3>' + content + '</section>';
  }

  function matchCentreTable(label, headings, rows) {
    return '<div class="match-centre-table-scroll" tabindex="0" role="region" aria-label="' + text(label) +
      '"><table class="match-centre-table"><thead><tr>' +
      headings.map(heading => '<th scope="col">' + text(heading) + '</th>').join("") +
      '</tr></thead><tbody>' + rows.map(([name, ...cells]) => '<tr><th scope="row">' + text(name) + '</th>' +
        cells.map(cell => '<td>' + text(cell ?? "—") + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>';
  }

  function coverageMeta(league, fixture, season) {
    if (!fixture) return "";
    const details = [fixtureCompetition(league, fixture, season)];
    if (fixture.venue) details.push(fixture.venue);
    if (Number.isFinite(fixture.kickoffAt)) details.push(utcFormat.format(fixture.kickoffAt) + " UTC");
    return '<p class="match-centre-meta">' + details.filter(Boolean).map(item => '<span>' + text(item) + '</span>').join("") + '</p>';
  }

  function coverageInfo(league, fixture, season, model, watch) {
    if (!fixture) return empty("Match information is loading.");
    const facts = [["Competition", fixtureCompetition(league, fixture, season)],
      ["Format", formats[fixture.format] ?? fixture.format], ["Home", clubName(league, fixture.homeId)],
      ["Away", clubName(league, fixture.awayId)]];
    if (fixture.venue) facts.push(["Venue", fixture.venue]);
    if (Number.isFinite(fixture.kickoffAt)) facts.push(["Kickoff", utcFormat.format(fixture.kickoffAt) + " UTC"]);
    if (Number.isFinite(fixture.orderLockAt)) facts.push(["Orders lock", utcFormat.format(fixture.orderLockAt) + " UTC"]);
    if (model.toss) facts.push(["Toss", tossLabel(model.toss)]);
    if (fixture.result && (model.final || !watch.detail?.spectating && watch.detail)) {
      facts.push(["Result", resultLabel(league, fixture)]);
    }
    return matchCentreCard("Match details", statDetails(facts, "match-centre-key-stats"));
  }

  function inningsLabel(innings) {
    return innings.teamName + (innings.superOver ? " · Super Over" : " · Innings " + innings.number);
  }

  function coverageScorecard(league, watch, model) {
    if (!model.innings.length) {
      const fixture = watch.detail?.fixture;
      return !watch.detail?.spectating && fixture?.result ? (scorecard(league, fixture) || empty("Scorecard unavailable."))
        : empty("The scorecard fills in as deliveries become available.");
    }
    return model.innings.map(innings => {
      const batting = innings.batting.length ? figuresTable("Batter", battingHeadings,
        innings.batting.map(player => battingFigures(player, innings.complete)), true) : "";
      const bowling = innings.bowling.length ? figuresTable("Bowler", bowlingHeadings,
        innings.bowling.map(player => bowlingFigures(player))) : "";
      const { extras } = innings;
      const extraCounts = extras ? [["Wd", extras.wides], ["Nb", extras.noBalls], ["B", extras.byes], ["Lb", extras.legByes]]
        .filter(([, count]) => Number.isFinite(count)).map(([label, count]) => count + " " + label).join(" · ") : "";
      const footer = ["Total " + innings.runs + "/" + innings.wickets + " (" + commentaryOvers(innings.balls) + " ov)"];
      if (Number.isFinite(extras?.total)) footer.push("Extras " + extras.total + (extraCounts ? " (" + extraCounts + ")" : ""));
      return matchCentreCard(inningsLabel(innings),
        '<div class="match-centre-table-caption">' + text(footer.join(" · ")) + '</div>' +
        (batting || bowling ? batting + bowling : empty("Player figures are unavailable for this innings.")));
    }).join("");
  }

  function coverageSquads(model) {
    if (!model.lineups.some(team => team.players.length)) return empty("The playing XIs appear when the lineups are available.");
    const fields = [["Role", "role"], ["Batting", "batHand"], ["Bowling", "bowlStyle"]];
    const cards = model.lineups.map(team => {
      if (!team.players.length) return matchCentreCard(team.name, empty("Lineup unavailable."));
      const visibleFields = fields.filter(([, field]) => team.players.some(player => player[field]));
      const headings = ["Player", ...visibleFields.map(([label]) => label)];
      const players = team.players.map(player => [player.name, ...visibleFields.map(([, field]) => player[field])]);
      const hint = team.players.length < 11 ? '<p class="form-hint">Players recorded in this coverage</p>' : "";
      return matchCentreCard(team.name, hint + matchCentreTable(team.name + " playing XI", headings, players));
    });
    return '<div class="match-centre-grid">' + cards.join("") + "</div>";
  }

  function resultToken(event) {
    return '<span class="match-centre-ball is-' + text(event.tone) + '" title="' + text(event.label) + '">' +
      text(event.token) + '</span>';
  }

  function overFigures(over) {
    const batting = asArray(over.batters).map(({ name, runs, balls }) =>
      '<span>' + text(name) + (Number.isFinite(runs) ? ' <strong>' + runs + (Number.isFinite(balls) ? ' (' + balls + ')' : '') +
        '</strong>' : '') + '</span>').join("");
    const { bowler } = over;
    const bowling = bowler ? '<span>' + text(bowler.name) + (Number.isFinite(bowler.balls) && Number.isFinite(bowler.runs) &&
      Number.isFinite(bowler.wickets) ? ' <strong>' + commentaryOvers(bowler.balls) + '-' + (bowler.maidens ?? '—') +
      '-' + bowler.runs + '-' + bowler.wickets + '</strong>' : '') + '</span>' : "";
    return batting || bowling ? '<div class="match-centre-over-figures">' + batting + bowling + '</div>' : "";
  }

  function overSummary(over, viewAll, inningsComplete = false) {
    return '<div class="match-centre-over-heading"><strong>Over ' + over.number + (over.complete ? '' : inningsComplete ? ' <small>partial over</small>' : ' <small>in progress</small>') +
      '</strong><span>' + over.runs + (over.runs === 1 ? ' run' : ' runs') + '</span><strong class="match-commentary-total">' +
      over.score + '/' + over.wickets + '</strong></div><div class="match-centre-balls" aria-label="Outcomes in delivery order">' +
      over.events.map(resultToken).join("") + '</div>' + overFigures(over) + (viewAll ?
      '<button type="button" class="match-centre-over-link" data-league-action="coverage-tab" data-league-value="overs">View all overs</button>' : '');
  }

  function deliveryRow(event, context = "", action = "") {
    const presentation = event.presentation;
    const contact = root.CricketEngine?.deliveryContact?.(presentation);
    const details = contact ? '<small class="delivery-commentary-detail">' + text(contact) + '</small>' : "";
    const note = presentation?.note ? '<strong class="delivery-commentary-note">' + text(presentation.note) + '</strong>' : "";
    const cursor = event.replayCursor == null ? '' : ' data-replay-cursor="' + event.replayCursor + '"';
    return '<li' + cursor + ' class="match-commentary-delivery' + (event.tone === "wicket" ? ' wicket-event' :
      event.tone === "boundary" ? ' boundary-event' : '') + '"><strong class="match-commentary-ball">' + text(event.over) +
      '</strong><span class="match-commentary-event delivery-commentary-copy">' + (context ? '<small class="delivery-commentary-context">' + text(context) + '</small> ' : '') +
      resultToken(event) + ' ' + text(presentation?.text ?? event.text) + details + note + action + '</span><small class="match-commentary-total">' + event.score + '/' +
      event.wickets + '</small></li>';
  }

  function coverageOvers(model) {
    const innings = model.innings.filter(frame => frame.overs.length);
    if (!innings.length) return empty("Over summaries appear as play begins.");
    return innings.toReversed().map(frame => matchCentreCard(inningsLabel(frame),
      '<ol class="match-centre-overs">' + frame.overs.toReversed().map(over =>
        '<li class="match-commentary-over">' + overSummary(over, false, frame.complete) + '</li>').join("") + '</ol>')).join("");
  }

  function coverageGraphs(model) {
    const series = model.innings.filter(innings => innings.graph.length && innings.events.length);
    if (!series.length) return empty("The chart appears after the first delivery.");
    const width = 640, height = 242, left = 44, top = 20, right = 20, bottom = 38;
    const lastBall = Math.max(6, ...series.map(innings => innings.balls));
    const lastRun = Math.max(1, ...series.map(innings => innings.runs));
    const tick = lastRun < 20 ? 5 : lastRun < 100 ? 25 : 50;
    const maxRuns = Math.ceil(lastRun / tick) * tick;
    const x = balls => left + balls / lastBall * (width - left - right);
    const y = runs => height - bottom - runs / maxRuns * (height - top - bottom);
    const runsTicks = [0, maxRuns / 2, maxRuns];
    const oversTicks = [0, Math.ceil(lastBall / 12) * 6, lastBall].filter((value, index, values) => values.indexOf(value) === index);
    const gridLines = runsTicks.map(runs => '<line class="match-centre-chart-grid" x1="' + left + '" y1="' + y(runs) +
      '" x2="' + (width - right) + '" y2="' + y(runs) + '"/><text x="' + (left - 8) + '" y="' + (y(runs) + 4) +
      '" text-anchor="end">' + Math.round(runs) + '</text>').join("");
    const matchLines = series.map((innings, index) => {
      const path = innings.graph.map(point => x(point.balls) + ',' + y(point.runs)).join(" ");
      const fall = innings.graph.filter((point, pointIndex, points) => point.wickets > (points[pointIndex - 1]?.wickets ?? 0));
      return '<polyline class="match-centre-chart-line match-centre-chart-line-' + index % 4 + '" points="' + path + '"/>' +
        fall.map(point => '<circle class="match-centre-chart-wicket match-centre-chart-line-' + index % 4 + '" cx="' +
          x(point.balls) + '" cy="' + y(point.runs) + '" r="4"/>').join("");
    }).join("");
    const svg = '<svg class="match-centre-chart" viewBox="0 0 ' + width + ' ' + height +
      '" role="img" aria-label="Cumulative runs by over, with dots where wickets fell">' + gridLines + matchLines +
      oversTicks.map(balls => '<text x="' + x(balls) + '" y="' + (height - 14) + '" text-anchor="middle">' +
        commentaryOvers(balls) + ' ov</text>').join("") + '</svg>';
    const legend = '<ul class="match-centre-chart-legend">' + series.map((innings, index) =>
      '<li><i class="match-centre-chart-line-' + index % 4 + '" aria-hidden="true"></i>' + text(inningsLabel(innings)) +
      '</li>').join("") + '</ul>';
    const values = series.flatMap(innings => innings.overs.map(over => [inningsLabel(innings), over.number, over.score, over.wickets]));
    return matchCentreCard("Run progression", svg + legend + matchCentreTable("Cumulative scores by over",
      ["Innings", "Over", "Runs", "Wickets"], values));
  }

  function replayLink(watch, event) {
    return hasEnhancedCoverage(watch) && watch.detail.spectating.complete
      ? '<button type="button" class="match-centre-over-link" data-league-action="replay-delivery" data-league-value="' +
        event.replayCursor + '">Go to delivery</button>'
      : "";
  }

  function coverageHighlights(watch, model) {
    if (!hasEnhancedCoverage(watch)) {
      if (!model.highlights.length) return empty("Wickets and boundaries appear here as they happen.");
      return matchCentreCard("Wickets and boundaries", '<ol class="match-centre-highlights">' +
        model.highlights.toReversed().map(event => deliveryRow(event, model.innings[event.inningsIndex]?.teamName)).join("") + '</ol>');
    }
    if (!model.highlights.length) return empty("Wickets, boundaries and notable fielding appear here as play unfolds.");
    const events = model.highlights.toReversed().map(event => deliveryRow(event,
      [event.highlightLabel, model.innings[event.inningsIndex]?.teamName].filter(Boolean).join(" · "), replayLink(watch, event)));
    return matchCentreCard("Match highlights", '<ol class="match-centre-highlights">' + events.join("") + '</ol>');
  }

  function wagonDiagram(sectors, selected) {
    const center = 118;
    const radius = 105;
    const interval = 2 * Math.PI / sectors.length;
    const point = (angle, distance) => [
      (center + Math.sin(angle) * distance).toFixed(2),
      (center - Math.cos(angle) * distance).toFixed(2),
    ];
    const maximum = Math.max(1, ...sectors.map(sector => sector.events.length));
    const areas = sectors.map((sector, index) => {
      const angle = index * interval;
      const from = point(angle - interval / 2, radius);
      const to = point(angle + interval / 2, radius);
      const count = sector.events.length;
      const style = count ? ' has-shots' : '';
      const selectedStyle = selected === sector.id ? ' is-selected' : '';
      return '<path d="M' + center + ',' + center + ' L' + from + ' A' + radius + ',' + radius + ' 0 0 1 ' + to +
        ' Z" class="match-centre-wheel-sector' + style + selectedStyle + '" data-league-action="wagon-sector" data-league-value="' +
        sector.id + '"><title>' + text(sector.label) + ' · ' + count + ' shots</title></path>' +
        (count ? '<line class="match-centre-wheel-spoke" x1="' + center + '" y1="' + center + '" x2="' +
          point(angle, radius * .76)[0] + '" y2="' + point(angle, radius * .76)[1] + '" stroke-width="' + (2 + count * 5 / maximum) + '"/>' : '');
    }).join("");
    return '<svg class="match-centre-wheel-diagram" viewBox="0 0 236 236" aria-hidden="true" focusable="false">' + areas +
      '<rect class="match-centre-wheel-pitch" x="110" y="89" width="16" height="34" rx="3"/>' +
      '<circle class="match-centre-wheel-batter" cx="118" cy="118" r="4"/></svg>';
  }

  function coverageWagon(watch, model) {
    const sectors = model.wagonWheel;
    const shots = model.events.filter(event => event.shotSector);
    if (!shots.length) return empty("The wagon wheel appears when a delivery has a recorded shot direction.");
    const sector = sectors.find(zone => zone.id === watch.wagonSector);
    const visibleShots = sector?.events ?? shots;
    const controls = [{ id: "all", label: "All sectors", events: shots }, ...sectors].map(zone =>
      '<button class="match-centre-wheel-filter" type="button" data-league-action="wagon-sector" data-league-value="' + zone.id +
      '" aria-pressed="' + (watch.wagonSector === zone.id) + '"><span>' + text(zone.label) + '</span><strong>' +
      zone.events.length + '</strong></button>').join("");
    const diagram = wagonDiagram(sectors, watch.wagonSector);
    const events = visibleShots.toReversed().map(event => deliveryRow(event,
      [sector?.label ?? sectors.find(zone => zone.id === event.shotSector)?.label, model.innings[event.inningsIndex]?.teamName]
        .filter(Boolean).join(" · "), replayLink(watch, event)));
    return matchCentreCard("Shot directions", '<p class="form-hint match-centre-wheel-hint">Select a sector to see its deliveries. ' +
      'Directions are approximate and relative to the batter.</p><div class="match-centre-wheel">' + diagram +
      '<div class="match-centre-wheel-filters" role="group" aria-label="Filter shots by sector">' + controls + '</div></div>') +
      matchCentreCard(sector ? "Shots towards " + sector.label.toLowerCase() : "Shots in all sectors",
        events.length ? '<ol class="match-centre-highlights">' + events.join("") + '</ol>' : empty("No shots in this sector yet."));
  }

  function commentaryRows(model, end, start = 0) {
    const oversByDelivery = new Map(model.innings.flatMap(innings => innings.overs.filter(over => over.complete)
      .map(over => [over.events.at(-1), over])));
    return model.events.slice(start, end).map((event, offset) => {
      const previous = model.events[start + offset - 1];
      const frame = model.innings[event.inningsIndex];
      const newInnings = previous?.inningsIndex !== event.inningsIndex && frame;
      const over = oversByDelivery.get(event);
      const completedOver = over ? '<li class="match-commentary-over">' + overSummary(over, true) + '</li>' : "";
      const divider = newInnings ? '<li class="match-commentary-innings"><strong>' + text(inningsLabel(frame)) + '</strong></li>' : "";
      const newBatter = event.newBatter ? '<li class="match-centre-arrival">' + text(event.newBatter) + ' comes to the crease</li>' : "";
      const newBowler = event.newBowler ? '<li class="match-centre-arrival">' + text(event.newBowler) + ' comes into the attack</li>' : "";
      return completedOver + newBatter + deliveryRow(event) + newBowler + divider;
    }).reverse().join("");
  }

  function commentaryEmpty(watch) {
    if (watch.detail?.spectating?.complete) return "Play the replay to see each delivery.";
    return watch.detail?.fixture?.result && !watch.detail?.spectating ? "No deliveries recorded." : "Waiting for the first delivery.";
  }

  function spectatorCommentary(watch, model) {
    const count = model.events.length;
    return '<section class="match-commentary" aria-label="Match commentary"><div class="match-commentary-header">' +
      '<h3>Ball-by-ball commentary</h3><button type="button" class="button secondary match-commentary-follow" ' +
      'data-league-action="playback-follow" aria-pressed="' + watch.commentaryFollowing + '">Follow latest</button></div>' +
      '<p class="form-hint commentary-source">Shot details and carry estimates are simulated.</p>' +
      '<p class="empty-state" data-league-commentary-empty' + (count ? ' hidden' : '') + '>' + text(commentaryEmpty(watch)) + '</p>' +
      '<ol class="commentary-feed match-commentary-list" tabindex="0" aria-label="Deliveries, newest first" ' +
      'data-league-commentary-count="' + count + '"' + (count ? '' : ' hidden') + '>' +
      commentaryRows(model, count) + '</ol></section>';
  }

  function activeCoverage(league, watch, fixture, season, model) {
    switch (watch.tab) {
      case "info": return coverageInfo(league, fixture, season, model, watch);
      case "scorecard": return coverageScorecard(league, watch, model);
      case "squads": return coverageSquads(model);
      case "overs": return coverageOvers(model);
      case "graphs": return coverageGraphs(model);
      case "wagon": return coverageWagon(watch, model);
      case "highlights": return coverageHighlights(watch, model);
      default: return '<div data-league-match-summary>' + spectatorSummary(league, watch, model) + '</div>' + spectatorCommentary(watch, model);
    }
  }

  function spectatorPanel(context, state, fallback) {
    const { league } = context;
    const watch = currentWatch(state);
    if (!watch) return "";
    const fixture = watch.detail?.fixture ?? fallback;
    const season = leagueSeason(league, state);
    const title = fixture ? fixtureTitle(league, fixture) : "Match coverage";
    const id = "match-centre-" + encodeURIComponent(watch.id);
    const model = coverageData(league, watch);
    const viewTabs = Object.entries(availableCoverageTabs(watch)).map(([tab, label]) =>
      '<button type="button" id="' + id + '-' + tab + '" role="tab" aria-controls="' + id + '-view" aria-selected="' +
      (watch.tab === tab) + '" tabindex="' + (watch.tab === tab ? '0' : '-1') + '" data-league-action="coverage-tab" data-league-value="' +
      tab + '">' + label + '</button>').join("");
    const speedControls = playbackSpeeds.map(speed => '<button type="button" data-league-action="playback-speed" data-league-value="' +
      speed + '" aria-pressed="' + (state.playbackSpeed === speed) + '">' + speed + '×</button>').join("");
    return section(title, '<div class="match-broadcast match-centre" data-league-spectator-body="' + text(watch.id) + '">' +
      coverageMeta(league, fixture, season) + '<div class="match-centre-tabs" role="tablist" aria-label="Match coverage">' + viewTabs + '</div>' +
      '<p class="form-hint" role="status" data-league-watch-error' + (watch.error ? '' : ' hidden') + '>' + text(watch.error) + '</p>' +
      '<div class="match-broadcast-controls"><div class="actions match-broadcast-actions">' +
      button("Play from start", "playback-restart") + button(watch.paused ? "Resume playback" : "Pause playback", "playback-pause") +
      button("Jump to latest", "playback-latest") + '</div><div class="tabs league-tabs" data-league-replay-controls aria-label="Playback speed">' +
      speedControls + '</div><p class="form-hint" data-league-replay-controls>Speed applies to deliveries already available.</p></div>' +
      '<div class="match-centre-view" id="' + id + '-view" role="tabpanel" aria-labelledby="' + id + '-' + watch.tab +
      '" tabindex="0" data-league-coverage-view>' + activeCoverage(league, watch, fixture, season, model) + '</div></div>',
      button("Close coverage", "playback-close"));
  }


  function matchPage(context, state) {
    const { league } = context;
    if (league.founding) return foundingMatchPage(context, state);
    const fixture = league.fixture;
    if (!fixture) return section("Match centre", empty(league.phase === "lobby"
      ? "The match centre opens when the season starts." : "Your club has no fixture this round."));
    const clubId = league.club?.id;
    const opponent = fixture.homeId === clubId ? fixture.awayId : fixture.homeId;
    const bothHuman = Boolean(managerName(league, opponent));
    const ready = asArray(league.ready);
    const ownReady = ready.includes(clubId);
    const lineup = asArray(league.lineups?.[fixture.format]);
    const locked = context.busy || state.pending;
    const identity = clubName(league, opponent);
    const game = league.match;
    if (game) {
      const card = context.matchBody?.(game, clubId, fixture.id);
      return `${section(fixtureTitle(league, fixture), `<p>${text(nameOfCompetition(league, fixture))} · ${text(bothHuman ? managerName(league, opponent) : `${identity} AI`)}${league.deadlineAt ? ` · Round closes ${time(league.deadlineAt)}` : ""}</p>
        ${game.status === "complete" ? '<p class="form-hint">The result is recorded in league fixtures. The next match opens when the round advances.</p>' : ""}`)}
        ${card ?? empty("The scorecard is loading.")}`;
    }
    if (league.matchweek?.phase === "ORDERS_LOCKED") {
      return section(fixtureTitle(league, fixture), `<p>The XI and match orders are locked. Kickoff ${time(league.matchweek.kickoffAt)}.</p>`);
    }

    const status = lineup.length !== 11 ? "Select eleven players for this format before marking ready."
      : ownReady && bothHuman ? "Your XI is locked. The match starts when both clubs are ready."
      : bothHuman ? "Both managers must mark ready to start this fixture."
      : "Mark ready to start against the AI manager.";
    const actions = fixture.result ? "" : `${button(ownReady ? "Unmark ready" : "Ready for match", "ready", ownReady ? "no" : "yes",
      { primary: !ownReady, disabled: locked || !ownReady && lineup.length !== 11 })}
      ${button("Squad & XI", "open-match-squad", fixture.format)}`;
    return section(fixtureTitle(league, fixture), `<p>${text(nameOfCompetition(league, fixture))} · ${text(formats[fixture.format])} · ${text(bothHuman ? managerName(league, opponent) : `${identity} AI`)}</p>
      <div class="actions"><span>${badge(ownReady ? "Your club ready" : "Your club preparing", ownReady ? "good" : "neutral")}</span>
        ${bothHuman ? badge(ready.includes(opponent) ? "Opponent ready" : "Opponent preparing", ready.includes(opponent) ? "good" : "neutral") : ""}</div>
      <p class="form-hint">${text(fixture.result ? resultLabel(league, fixture) : status)}</p>
      ${league.deadlineAt ? `<p>Round closes ${time(league.deadlineAt)}.</p>` : ""}`, actions);
  }

  function foundingMatchPage(context, state) {
    const { league } = context;
    const fixture = league.fixture;
    const watch = currentWatch(state);
    if (watch) return spectatorPanel(context, state,
      fixture?.id === watch.id ? fixture : asArray(league.schedule).find(item => item.id === watch.id));
    if (league.phase === "lobby") return section("Match centre", empty("Fixtures appear after all eight managers have registered."));
    if (league.phase === "offseason" || !fixture || fixture.result) {
      const next = nextFoundingFixture(league);
      const live = scheduledFoundingFixtures(league.schedule).filter(isScheduledLive);
      const liveMatches = context.getFixture && live.length ? section("Live fixtures", `<div class="actions">${live.map(match =>
        button(fixtureTitle(league, match), "fixture-watch", match.id)).join("")}</div>`) : "";
      const calendar = button("Open season calendar", "season-fixtures", "current");
      const schedule = next && league.phase !== "offseason" ? section("Your next fixture",
        `<p>Your club has no match to play in the current round.</p>${upcomingFoundingFixture(league, next, calendar)}`)
        : section(league.phase === "offseason" ? "Season handover" : "Season progress", seasonHandover(league), calendar);
      return schedule + liveMatches + lastFoundingResult(context);
    }
    const clubId = league.club?.id ?? league.clubId;
    const opponent = fixture.homeId === clubId ? fixture.awayId : fixture.homeId;
    const name = managerName(league, opponent);
    const confirmed = asArray(league.ready).includes(clubId);
    const closed = Boolean(fixture.result) || ["ORDERS_LOCKED", "LIVE", "FINAL", "SETTLED"].includes(league.matchweek?.phase);
    const completeXI = asArray(league.lineups?.T20).length === 11;
    const actions = isScheduledLive(fixture) && context.getFixture ? button("Watch live", "fixture-watch", fixture.id, { primary: true })
      : fixture.replayAvailable && context.getFixture ? button("Replay", "fixture-replay", fixture.id)
      : closed ? "" : `${button("Edit T20 XI", "open-match-squad", "T20")}
      ${button(confirmed ? "Reopen my orders" : "Confirm my XI", "ready", confirmed ? "no" : "yes",
        { primary: !confirmed, disabled: context.busy || state.pending || !confirmed && !completeXI })}`;
    const status = isScheduledLive(fixture) ? "This match is in progress." : fixture.result ? resultLabel(league, fixture)
      : closed ? "Orders are locked. Live coverage opens at kickoff."
      : confirmed ? "Your XI is confirmed for kickoff."
      : completeXI ? "Edit or confirm your XI. Saved orders are used if you miss the deadline."
      : "Select eleven players before confirming your XI.";
    return `${section(fixtureTitle(league, fixture), `<p>${text(fixtureCompetition(league, fixture, league))}${name ? ` · ${text(name)}` : ""}</p>
      ${scheduledTimes(league, fixture)}
      <p class="form-hint">${text(status)}</p>
      ${fixture.result ? scorecard(league, fixture) : ""}`, actions)}`;
  }

  function scorecard(league, fixture) {
    const innings = asArray(fixture.result?.innings);
    if (!innings.length) return "";
    const lines = innings.map(entry => {
      const runs = Number.isFinite(entry.runs) ? entry.runs : 0;
      const wickets = Number.isFinite(entry.wickets) ? entry.wickets : 0;
      const balls = Number.isFinite(entry.balls) ? entry.balls : 0;
      const overs = `${Math.floor(balls / 6)}.${balls % 6}`;
      return `<p><strong>${text(clubName(league, entry.teamId))}</strong> ${text(runs)}/${text(wickets)} · ${overs} overs</p>`;
    }).join("");
    return `<details class="league-result"><summary>Innings scores</summary>${lines}</details>`;
  }

  function fixturesPage(context, state) {
    const { league } = context;
    const season = leagueSeason(league, state);
    const roundFilter = season === league && (!league.founding || league.phase !== "offseason");
    const scopeValue = !roundFilter && state.scope === "round" ? "club" : state.scope;
    const scope = tabs("Fixture scope", [["club", "Your club"], ...(roundFilter ? [["round", "This round"]] : []),
      ["all", "All fixtures"]], scopeValue);
    const format = league.founding ? "" : tabs("Fixture format", [["all", "All formats"], ...Object.entries(formats)], state.fixtureFormat);
    const cid = league.club?.id;
    const selected = asArray(season.schedule).filter(fixture =>
      (state.fixtureFormat === "all" || fixture.format === state.fixtureFormat)
      && (scopeValue === "all" || scopeValue === "round" && fixture.round === league.round
        || scopeValue === "club" && [fixture.homeId, fixture.awayId].includes(cid)));
    const rows = selected.map(fixture => row([
      text(league.founding ? fixture.week ?? fixture.round : fixture.round), text(fixtureCompetition(league, fixture, season)),
      `<strong>${text(clubName(league, fixture.homeId))}</strong>`,
      `<strong>${text(clubName(league, fixture.awayId))}</strong>`,
      ...(league.founding ? [utcTime(fixture.orderLockAt), utcTime(fixture.kickoffAt)] : []),
      isScheduledLive(fixture) && context.getFixture ? button("Watch live", "fixture-watch", fixture.id, { primary: true })
        : season === league && fixture.id === league.fixture?.id && !fixture.result ? button("Match centre", "tab-Section", "match")
        : `${text(fixture.status === "live" ? "Live" : fixture.status === "ready" ? "Awaiting opponent" : resultLabel(league, fixture))}
            ${fixture.result && context.getFixture ? `<div class="actions">
              ${fixture.replayAvailable ? button("Replay", "fixture-replay", fixture.id) : ""}
              ${button("Full scorecard", "fixture-detail", fixture.id)}</div>` : scorecard(league, fixture)}`,
    ], [fixture.homeId, fixture.awayId].includes(cid)));
    const columns = league.founding ? ["Week", "Competition", "Home", "Away", "Orders lock", "Kickoff", "Result"]
      : ["Round", "Competition", "Home", "Away", "Result"];
    const watch = currentWatch(state);
    const transition = league.founding && season === league && league.phase !== "lobby" && !nextFoundingFixture(league)
      ? section(league.phase === "offseason" ? "Season handover" : "Season progress", seasonHandover(league)) : "";
    return `${watch ? spectatorPanel(context, state, asArray(season.schedule).find(fixture => fixture.id === watch.id)) : fixtureDetail(league, state.fixtureDetail)}
      ${transition}
      ${section(league.founding ? `Season ${season.season} fixtures` : "Season fixtures", `${seasonTabs(league, season)}${scope}${format}
      ${table("Fixtures", columns, rows)}`)}`;
  }

  function fixtureDetail(league, detail) {
    const fixture = detail?.fixture;
    if (!fixture?.result) return "";
    const innings = asArray(fixture.result.innings);
    const cards = innings.map(inningsCard => {
      const batting = asArray(inningsCard.batting).map(player => row([
        text(player.name), text(player.dismissal ?? (player.started === false ? "Did not bat" : "Not out")),
        text(player.runs), text(player.balls), text(player.fours), text(player.sixes)
      ]));
      const bowling = asArray(inningsCard.bowling).map(player => row([
        text(player.name), text(`${Math.floor(player.balls / 6)}.${player.balls % 6}`), text(player.runs), text(player.wickets)
      ]));
      return `<details class="league-result" open><summary>${text(clubName(league, inningsCard.teamId))}
        · ${text(inningsCard.runs)}/${text(inningsCard.wickets)}</summary>
        ${table("Batting scorecard", ["Batter", "Dismissal", "R", "B", "4s", "6s"], batting)}
        ${table("Bowling scorecard", ["Bowler", "O", "R", "W"], bowling)}</details>`;
    }).join("");
    return section(fixtureTitle(league, fixture), `<p>${text(resultLabel(league, fixture))}</p>${cards}`, button("Close scorecard", "fixture-close"));
  }

  function standingsPage(league, state) {
    const season = leagueSeason(league, state);
    const pyramid = seasonPyramid(league, season);
    const complete = season !== league || league.phase === "offseason";
    const selectors = league.founding ? "" : tabs("Table format", Object.entries(formats), state.tableFormat);
    const divisionTables = asArray(season.standings?.[state.tableFormat]);
    const cards = divisionTables.map(({ division, rows }) => {
      const entries = asArray(rows);
      const positions = complete || entries.some(({ played }) => played > 0);
      const values = entries.map((entry, index) => row([
        text(index + 1), `<strong>${text(entry.team?.name ?? clubName(league, entry.teamId))}</strong>`,
        text(entry.played), text(entry.won), text(entry.lost),
        text(entry.drawn ?? 0), text(entry.tied), text(entry.points),
        Number.isFinite(state.tableFormat === "FC" ? entry.quotient : entry.nrr)
          ? text((state.tableFormat === "FC" ? entry.quotient : entry.nrr).toFixed(3)) : "—",
        ...(pyramid ? [tierMovement(pyramid, division, index, entries.length, complete, positions)] : []),
      ], entry.teamId === league.club?.id));
      const title = league.founding && season.season === 1 && !pyramid ? "Founding table" : divisionLabel(division, pyramid);
      return section(title, table(`${title} standings`,
        ["Pos", "Club", "P", "W", "L", "D", "T", "Pts", state.tableFormat === "FC" ? "Quotient" : "NRR", ...(pyramid ? ["Placement"] : [])], values));
    }).join("");
    const upcoming = season === league && !pyramid && league.founding?.pyramid;
    const hint = pyramid ? `<p class="form-hint">${text(pyramidRule(pyramid))}</p>`
      : upcoming ? `<p class="form-hint">The five tiers start in Season ${text(upcoming.startsInSeason ?? league.season + 1)}.</p>`
      : league.founding && season.season === 1
      ? '<p class="form-hint">The top four founding clubs qualify for Division 1. The remaining four start in Division 2.</p>'
      : state.tableFormat === "FC" || league.founding && divisionTables.length > 1
        ? '<p class="form-hint">At season end, the Division 2 champion goes up and the bottom Division 1 club goes down.</p>' : "";
    return `${seasonTabs(league, season)}${selectors}${hint}${cards || section("League standings", empty("Tables appear when the league is scheduled."))}`;
  }

  function tierMovement(pyramid, division, index, count, complete, positions) {
    if (!positions) return "—";
    if (division > 1 && index < pyramid.promotionPlaces) return badge(complete ? "Promotion" : "Promotion place", "good");
    if (division < pyramid.tiers && count - index <= pyramid.relegationPlaces) return badge(complete ? "Relegation" : "Relegation place", "warning");
    return complete ? "Retain" : "—";
  }

  function cupPage(league, state) {
    const season = leagueSeason(league, state);
    const qualification = league.founding && asArray(season.standings?.T20).reduce((count, division) => count + asArray(division.rows).length, 0) > 8
      ? '<p class="form-hint">Eight clubs qualify for the cup based on last season’s standings.</p>' : "";
    const available = asArray(league.competitions).filter(item => item.kind === "cup");
    const choices = available.length ? available.map(item => [item.id, item.name]) : Object.keys(season.cups ?? {}).map(id => [id, id]);
    const cupId = choices.some(([id]) => id === state.cup) ? state.cup : choices[0]?.[0];
    const bracket = asArray(season.cups?.[cupId]);
    const schedule = league.founding ? new Map(asArray(season.schedule).map(fixture => [fixture.id, fixture])) : null;
    const content = bracket.map(stage => `<section class="card"><h2>${text(stage.name ?? stage.label ?? stage.stage)}</h2>
      ${asArray(stage.fixtures ?? stage.matches).map(fixture => `<article class="bracket-fixture">
        <div class="bracket-side"><strong>${text(clubName(league, fixture.homeId))}</strong></div>
        <div class="bracket-side"><strong>${text(clubName(league, fixture.awayId))}</strong></div>
        ${schedule?.has(fixture.id) ? `<small>Kickoff ${utcTime(schedule.get(fixture.id).kickoffAt)}</small>` : ""}
        <small>${text(resultLabel(league, fixture))}</small>${scorecard(league, fixture)}
      </article>`).join("")}</section>`).join("");
    return `${seasonTabs(league, season)}${tabs("Cup", choices, cupId)}${qualification}${content ? `<div class="bracket-grid">${content}</div>`
      : section("Knockout cups", empty("Cup brackets will appear once the season is scheduled."))}`;
  }

  function squadIds(league, format) {
    return asArray(league.lineups?.[format]).map(player => typeof player === "object" ? player.id : player);
  }

  function squadPage(context, state) {
    const { league } = context;
    const format = state.squadFormat;
    const squad = asArray(league.squad);
    const picked = squadIds(league, format);
    const lineupLocked = league.fixture?.format === format && (Boolean(league.match) || league.matchweek?.phase === "ORDERS_LOCKED"
      || asArray(league.ready).includes(league.club?.id));
    const locked = context.busy || state.pending || lineupLocked;
    const selectors = tabs("Squad format", Object.entries(formats), format);
    const lineupDraft = `lineup-${format}`;
    const playerOptions = [["", "Unselected"], ...squad.map(player => [player.id, `${player.name} · ${player.role}`])];
    const formFields = Array.from({ length: 11 }, (_, index) => field(`Position ${index + 1}`,
      select(`xi_${index}`, playerOptions, draftValue(state, lineupDraft, `xi_${index}`, picked[index])))).join("");
    const controls = `<div class="actions spaced-actions">${submit("Save playing XI", locked)}
      ${button("Auto-select XI", "auto-lineup", format, { disabled: locked })}</div>`;
    const orders = league.orders?.[format] ?? {};
    const ownPitches = ["Balanced", "Green", "Dry", "Flat"];
    const orderFields = grid([
      field("Batting intent", select("battingIntent", battingIntents.map(intent => [intent, intent]), orders.battingIntent ?? "Balanced")),
      field("Toss choice", select("toss", [["auto", "Auto"], ["bat", "Bat first"], ["bowl", "Bowl first"]], orders.toss ?? "auto")),
      field("Home pitch", select("pitch", ownPitches.map(pitch => [pitch, pitch]), orders.pitch ?? league.club?.pitch ?? "Balanced")),
      field("Wicketkeeper", select("keeperId", [["", "Automatic"], ...squad.filter(player => picked.includes(player.id)).map(player => [player.id, player.name])], orders.keeperId)),
      ...Array.from({ length: 5 }, (_, index) => field(`Bowling priority ${index + 1}`,
        select(`bowling_${index}`, [["", "Automatic"], ...squad.filter(player => picked.includes(player.id)).map(player => [player.id, player.name])], orders.bowlingOrder?.[index]))),
    ].join(""));
    const roster = squad.map(player => row([
      `<strong>${text(player.name)}</strong>`, text(player.role), text(player.age), text(player.batting),
      text(player.bowling), text(player.fielding), text(player.fatigue), text(money(player.wage))
    ], picked.includes(player.id)));
    return `${selectors}${section("Playing XI", `${lineupLocked ? '<p class="form-hint">This lineup is locked while the club is ready or the fixture is in play.</p>' : ""}
      <p class="form-hint">Set eleven players in batting order before marking ready. Selecting a player already in the XI swaps their position.</p>
      ${form("lineup", `<input type="hidden" name="format" value="${text(format)}">${grid(formFields)}${controls}`, lineupDraft)}`)}
      ${section("Match orders", form("orders", `<input type="hidden" name="format" value="${text(format)}">${orderFields}
        <div class="actions spaced-actions">${submit("Save match orders", locked)}</div>`, `orders-${format}`))}
      ${section("Squad ratings", table("Squad ratings", ["Player", "Role", "Age", "Bat", "Bowl", "Field", "Fatigue", "Wage"], roster))}`;
  }

  function trainingPage(context) {
    const { league } = context;
    if (league.founding && league.phase === "lobby") return section("Training", "<p>Training opens when the Founding calendar is published.</p>");
    const locked = context.busy || context.league.phase !== "running";
    const rows = asArray(league.squad).map(player => {
      const training = form("train", `<div class="league-inline-form"><input type="hidden" name="playerId" value="${text(player.id)}">
        ${select("focus", trainingOptions, Number(player.fatigue) >= 60 ? "recovery" : "batting", `Training focus for ${player.name}`)}
        ${player.trainedRound === `${league.season}:${league.round}` ? badge("Trained", "good") : submit("Train", locked)}</div>`, `train-${player.id}`);
      return row([`<strong>${text(player.name)}</strong>`, text(player.role), text(player.batting), text(player.bowling),
        text(player.fielding), text(player.keeping), text(player.fatigue), training]);
    });
    return section("Training", `<p class="form-hint">Choose an individual training focus during each round. Recovery reduces fatigue.</p>
      ${table("Individual training", ["Player", "Role", "Bat", "Bowl", "Field", "Keep", "Fatigue", "Training"], rows)}`);
  }

  function recruitmentPage(context, state) {
    const { league } = context;
    const locked = context.busy || state.pending;
    const waiting = Boolean(league.founding && league.phase === "lobby");
    const free = asArray(league.freeAgents).map(player => {
      const report = player.report ? [
        player.report.assessment, asArray(player.report.strengths).join(" and "),
        Number.isFinite(player.report.potential) ? `Potential ${player.report.potential}` : ""
      ].filter(Boolean).join(" · ") : "";
      return row([`<strong>${text(player.name)}</strong>`, text(player.role), text(player.age),
        text(money(player.signingFee)), text(money(player.wage)), report ? text(report)
          : button("Scout", "scout", player.id, { disabled: locked }),
        player.listed ? badge("At auction", "warning") : button("Sign", "sign", player.id,
          { disabled: locked || waiting || player.signingFee > league.club?.budget })]);
    });
    const roster = asArray(league.squad).map(player => row([
      `<strong>${text(player.name)}</strong>`, text(player.role), text(money(player.wage)),
      button("Release", "release", player.id, { disabled: locked || waiting })
    ]));
    return `${section("Free agents", table("Free agents", ["Player", "Role", "Age", "Fee", "Wage", "Report", ""], free))}
      ${section("Squad contracts", table("Squad contracts", ["Player", "Role", "Wage", ""], roster))}`;
  }

  function clubPage(context, state) {
    const { league } = context;
    const locked = context.busy || state.pending || Boolean(league.founding && league.phase === "lobby");
    const club = league.club ?? {};
    const facilityLabels = { training: "Training centre", academy: "Youth academy", stadium: "Ground" };
    const facilities = Object.entries(facilityLabels).map(([key, label]) => row([
      `<strong>${text(label)}</strong>`, `Level ${text(club.facilities?.[key] ?? "—")}`,
      text(money(league.facilityCosts?.[key])), button("Upgrade", "upgrade", key, { disabled: locked
        || !league.facilityCosts?.[key] || league.facilityCosts[key] > club.budget })
    ]));
    const ledger = asArray(league.ledger).slice(0, 30).map(entry => row([
      text(entry.season), text(entry.round), text(entry.description ?? entry.label ?? entry.category),
      text(money(entry.amount)), text(money(entry.balance))
    ]));
    return `<div class="metric-grid league-metrics">${metric("Club funds", money(club.budget))}
      ${metric("Squad size", asArray(league.squad).length)}${metric("Current wages", money(asArray(league.squad).reduce((sum, player) => sum + (player.wage ?? 0), 0)))}</div>
      ${section("Facilities", table("Club facilities", ["Facility", "Level", "Next upgrade", ""], facilities),
        button("Promote academy player", "promote-youth", "", { disabled: locked }))}
      ${section("Financial ledger", table("Club transactions", ["Season", "Round", "Transaction", "Amount", "Balance"], ledger))}`;
  }

  function auctionPage(context, state) {
    const league = context.league;
    const auction = league.auction ?? {};
    const locked = context.busy || state.pending;
    const lots = asArray(auction.lots);
    const listable = asArray(auction.listable);
    const active = lots.filter(lot => lot.state === "open");
    const history = lots.filter(lot => lot.state !== "open");
    const balance = auction.budget ?? league.club?.budget;
    const header = `<div class="metric-grid league-metrics">${metric("Club funds", money(balance))}
      ${metric("Committed", money(auction.committed ?? 0))}${metric("Available to bid", money(auction.available ?? balance))}</div>`;
    const reserve = auction.reserveRules ?? { minimum: 250, maximum: 100000, increment: 250 };
    const sale = auction.canList && listable.length ? (() => {
      const options = listable.map(player => [player.playerId, `${player.playerName} · ${player.role}`]);
      const selected = listable.find(player => player.playerId === draftValue(state, "auction-list", "playerId")) ?? listable[0];
      return form("auction-list", `${grid([
        field("Player", select("playerId", options, selected.playerId)),
        field("Reserve (₹)", input("reserve", draftValue(state, "auction-list", "reserve", selected.reserve),
          `type="number" required min="${text(reserve.minimum)}" max="${text(reserve.maximum)}" step="${text(reserve.increment)}" inputmode="numeric"`)),
      ].join(""))}<div class="actions spaced-actions">${submit("List player", locked)}</div>`);
    })() : "";
    const marketActions = auction.canOpen ? button("Open auction window", "auction-open", "", { primary: true, disabled: locked }) : "";
    const explanation = auction.open
      ? `<p>Listings close ${time(auction.windowEndsAt)}. A late bid can extend a lot up to the round deadline.</p>`
      : auction.canOpen ? "<p>Open the round’s market to bid and list eligible players.</p>"
        : league.phase !== "running" ? "<p>The market opens during an active round.</p>"
          : auction.season === league.season && auction.round === league.round ? "<p>This round’s listing window has closed.</p>"
            : "<p>The round is too close to its deadline to open another auction.</p>";
    const lotCards = active.map(lot => {
      const lastBids = asArray(lot.bids).slice(-5).reverse();
      const next = Number.isFinite(lot.minBid) ? lot.minBid : lot.reserve;
      const bid = lot.canBid ? form("auction-bid", `<input type="hidden" name="lotId" value="${text(lot.id)}">
        <div class="league-inline-form">${field("Bid (₹)", input("amount", next, `type="number" required min="${text(next)}" step="${text(lot.increment || 250)}" inputmode="numeric"`))}
          ${submit("Place bid", locked)}</div>`, `bid-${lot.id}`) : lot.bidReason ? `<p class="form-hint">${text(lot.bidReason)}</p>` : "";
      const bids = lastBids.length ? `<details class="league-result" data-league-details="bids-${text(lot.id)}"${state.openDetails.has(`bids-${lot.id}`) ? " open" : ""}>
        <summary>Bid history</summary>${table("Bid history", ["Club", "Bid", "Time"], lastBids.map(entry => row([
          text(clubName(league, entry.clubId)), text(money(entry.amount)), time(entry.at)
        ])))}</details>` : "";
      return section(lot.playerName, `<p>${text(lot.role)} · ${text(lot.age)} years · ${text(money(lot.wage))} wages
        ${Number.isFinite(lot.batting) ? ` · Bat ${text(lot.batting)} · Bowl ${text(lot.bowling)}` : ""}</p>
        <dl class="league-lot-facts">
          <div><dt>Seller</dt><dd>${text(lot.sellerId ? clubName(league, lot.sellerId) : "Free agent")}</dd></div>
          <div><dt>Reserve</dt><dd>${text(money(lot.reserve))}</dd></div>
          <div><dt>Current bid</dt><dd>${text(lot.bidderId ? `${money(lot.price)} · ${clubName(league, lot.bidderId)}` : "Awaiting bids")}</dd></div>
          <div><dt>Closes</dt><dd>${time(lot.closesAt)}</dd></div>
        </dl>${bid}${bids}`, lot.canWithdraw ? button("Withdraw", "auction-withdraw", lot.id, { disabled: locked }) : "");
    });
    const settled = history.map(lot => row([
      `<strong>${text(lot.playerName)}</strong>`, text(lot.state === "sold" ? money(lot.price) : "—"),
      text(lot.winnerId ? clubName(league, lot.winnerId) : "—"), text(lot.state)
    ]));
    return `${header}${section("Transfer auction", `${explanation}${sale}`, marketActions)}
      ${lotCards.length ? `<div class="dashboard-grid league-auction-grid">${lotCards.join("")}</div>` : section("Open lots", empty("There are no open lots."))}
      ${settled.length ? section("Settled lots", table("Auction results", ["Player", "Fee", "Buyer", "Status"], settled)) : ""}`;
  }

  function leaguePage(context, state) {
    const league = context.league;
    switch (state.page) {
      case "match": return matchPage(context, state);
      case "fixtures": return fixturesPage(context, state);
      case "tables": return standingsPage(league, state);
      case "stats": return '<div data-league-competition-stats></div>';
      case "cups": return cupPage(league, state);
      case "squad": return squadPage(context, state);
      case "training": return trainingPage(context);
      case "market": return recruitmentPage(context, state);
      case "auctions": return auctionPage(context, state);
      case "club": return clubPage(context, state);
      default: return overview(context, state);
    }
  }

  function createState() {
    return {
      page: "overview", scope: "club", fixtureFormat: "all", tableFormat: "FC", archiveSeason: "current",
      squadFormat: "T20", cup: null, pending: false, leagueId: null, founding: false, revealKey: false, fixtureDetail: null,
      watch: null, closedWatchId: null, playbackSpeed: 1,
      drafts: new Map(), openDetails: new Set(), statsFilters: {}
    };
  }

  function normalizeCode(code) {
    return String(code ?? "").trim().toUpperCase();
  }

  function clearPlaybackTimer(entry) {
    if (entry.playbackTimer != null) root.clearTimeout(entry.playbackTimer);
    entry.playbackTimer = null;
  }

  function watching(view, entry, watch) {
    return currentWatch(entry.state) === watch && view.querySelector("[data-league-spectator-body]");
  }

  function positionCommentary(sectionBody, watch) {
    const list = sectionBody?.querySelector(".match-commentary-list");
    if (!list) return;
    sectionBody.querySelector('[data-league-action="playback-follow"]')
      .setAttribute("aria-pressed", String(watch.commentaryFollowing));
    if (list.hidden) return;
    list.scrollTop = watch.commentaryFollowing ? 0 : watch.commentaryScrollTop;
    watch.commentaryScrollTop = list.scrollTop;
  }

  function trackCommentaryScroll(event, entry) {
    const watch = currentWatch(entry.state);
    const list = event.target;
    if (!watch || list.matches?.(".match-commentary-list") !== true || list.hidden) return;
    if (Math.abs(list.scrollTop - watch.commentaryScrollTop) < 1) return;
    watch.commentaryScrollTop = list.scrollTop;
    watch.commentaryFollowing = list.scrollTop <= 12;
    list.closest(".match-commentary").querySelector('[data-league-action="playback-follow"]')
      .setAttribute("aria-pressed", String(watch.commentaryFollowing));
  }

  function updateLiveCoverage(panel, league, watch, model) {
    panel.querySelector("[data-league-match-summary]").innerHTML = spectatorSummary(league, watch, model);
    const list = panel.querySelector(".match-commentary-list");
    const count = model.events.length;
    let rendered = Number(list.dataset.leagueCommentaryCount);
    if (rendered > count) {
      list.replaceChildren();
      rendered = 0;
    }
    if (rendered < count) {
      const anchor = list.firstElementChild;
      const oldOffset = anchor?.offsetTop;
      list.insertAdjacentHTML("afterbegin", commentaryRows(model, count, rendered));
      // Preserve the same visible row as new ones arrive above it.
      if (!watch.commentaryFollowing && anchor) watch.commentaryScrollTop += anchor.offsetTop - oldOffset;
    }
    list.dataset.leagueCommentaryCount = String(count);
    list.hidden = count === 0;
    const emptyCommentary = panel.querySelector("[data-league-commentary-empty]");
    emptyCommentary.hidden = !list.hidden;
    emptyCommentary.textContent = commentaryEmpty(watch);
    positionCommentary(panel, watch);
  }

  function updateCoverageView(panel, content) {
    const previous = [...panel.querySelectorAll(".match-centre-table-scroll")];
    const positions = previous.map(table => ({ scrollLeft: table.scrollLeft, focused: document.activeElement === table }));
    const focused = document.activeElement;
    const focusedAction = panel.contains(focused) ? focused.dataset?.leagueAction : null;
    const focusedValue = focused?.dataset?.leagueValue;
    panel.innerHTML = content;
    [...panel.querySelectorAll(".match-centre-table-scroll")].forEach((table, index) => {
      const position = positions[index];
      if (!position) return;
      table.scrollLeft = position.scrollLeft;
      if (position.focused) table.focus({ preventScroll: true });
    });
    if (focusedAction && focusedValue) {
      [...panel.querySelectorAll('button[data-league-action]')].find(button =>
        button.dataset.leagueAction === focusedAction && button.dataset.leagueValue === focusedValue)?.focus({ preventScroll: true });
    }
  }

  function paintSpectatorBody(view, entry, watch) {
    const sectionBody = watching(view, entry, watch);
    if (!sectionBody) return;
    const { league } = entry.context;
    const model = coverageData(league, watch);
    const panel = sectionBody.querySelector("[data-league-coverage-view]");
    const error = sectionBody.querySelector("[data-league-watch-error]");
    error.hidden = !watch.error;
    error.textContent = watch.error;
    if (watch.tab === "live") updateLiveCoverage(panel, league, watch, model);
    else updateCoverageView(panel, activeCoverage(league, watch, watch.detail?.fixture, leagueSeason(league, entry.state), model));
    const pause = sectionBody.querySelector('[data-league-action="playback-pause"]');
    pause.textContent = watch.paused ? "Resume playback" : "Pause playback";
    for (const control of sectionBody.querySelectorAll('[data-league-action="playback-speed"]')) {
      control.setAttribute("aria-pressed", String(Number(control.dataset.leagueValue) === entry.state.playbackSpeed));
    }
  }

  function changeCoverage(view, entry, tab) {
    const watch = currentWatch(entry.state);
    if (!watch || !Object.hasOwn(availableCoverageTabs(watch), tab)) return;
    const body = watching(view, entry, watch);
    if (!body) return;
    watch.tab = tab;
    const panel = body.querySelector("[data-league-coverage-view]");
    for (const button of body.querySelectorAll('[role="tab"][data-league-action="coverage-tab"]')) {
      const selected = button.dataset.leagueValue === tab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected) {
        panel.setAttribute("aria-labelledby", button.id);
        button.focus({ preventScroll: true });
      }
    }
    const { league } = entry.context;
    const fixture = watch.detail?.fixture ?? league.fixture;
    panel.innerHTML = activeCoverage(league, watch, fixture, leagueSeason(league, entry.state), coverageData(league, watch));
    positionCommentary(panel, watch);
  }

  function handleCoverageKey(event, view, entry) {
    const tab = event.target.closest('[role="tab"][data-league-action="coverage-tab"]');
    if (!tab || !view.contains(tab)) return;
    const tabs = Object.keys(availableCoverageTabs(currentWatch(entry.state)));
    const index = tabs.indexOf(tab.dataset.leagueValue);
    const directions = { ArrowRight: tabs[(index + 1) % tabs.length], ArrowLeft: tabs[(index - 1 + tabs.length) % tabs.length],
      Home: tabs[0], End: tabs.at(-1) };
    if (!Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    changeCoverage(view, entry, directions[event.key]);
  }


  async function refreshSpectator(view, entry, watch) {
    if (!watching(view, entry, watch)) return;
    watch.fetching = true;
    try {
      const detail = await entry.context.getFixture(watch.id);
      if (!watching(view, entry, watch)) return;
      const previous = watch.detail?.spectating;
      const next = detail?.spectating;
      const released = asArray(next?.events).length;
      const refresh = Boolean(watch.error) || !watch.detail || Boolean(previous) !== Boolean(next)
        || asArray(previous?.events).length !== released || asArray(previous?.innings).length !== asArray(next?.innings).length
        || previous?.complete !== next?.complete;
      watch.error = "";
      watch.detail = detail;
      watch.cursor = watch.following ? released : Math.min(watch.cursor, released);
      if ((previous?.fieldingTraceVersion === 1) !== hasEnhancedCoverage(watch)) {
        if (!Object.hasOwn(availableCoverageTabs(watch), watch.tab)) watch.tab = "live";
        paint(view, entry);
      } else if (refresh) paintSpectatorBody(view, entry, watch);
    } catch {
      if (!watching(view, entry, watch)) return;
      watch.error = "Live commentary could not be updated. Reconnecting…";
      paintSpectatorBody(view, entry, watch);
    } finally {
      watch.fetching = false;
      if (watching(view, entry, watch)) syncSpectator(view, entry);
    }
  }

  function syncSpectator(view, entry) {
    const watch = currentWatch(entry.state);
    if (watch !== entry.activeWatch) {
      if (entry.feedTimer != null) root.clearTimeout(entry.feedTimer);
      entry.feedTimer = null;
      clearPlaybackTimer(entry);
      entry.activeWatch = watch;
    }
    if (!watch || !entry.context.getFixture || !watching(view, entry, watch)) return;
    const feed = watch.detail?.spectating;
    const fetchDone = feed?.complete || (!feed && watch.detail?.fixture?.result);
    if (!fetchDone && !watch.fetching && entry.feedTimer == null) {
      entry.feedTimer = root.setTimeout(() => {
        entry.feedTimer = null;
        void refreshSpectator(view, entry, watch);
      }, watch.detail || watch.error
        ? Math.max(350, feedPollMs / Math.max(1, entry.context.league?.gameTime?.speed ?? 1))
        : 0);
    }
    const events = asArray(feed?.events);
    if (watch.following || watch.paused || watch.cursor >= events.length || entry.playbackTimer != null) return;
    const previous = events[watch.cursor - 1];
    const next = events[watch.cursor];
    const elapsed = previous ? next.releasedAt - previous.releasedAt : 0;
    const interval = Math.max(feed.deliveryIntervalMs || 5000, elapsed || 0);
    const delay = Math.max(50, interval / entry.state.playbackSpeed);
    entry.playbackTimer = root.setTimeout(() => {
      entry.playbackTimer = null;
      if (!watching(view, entry, watch) || watch.paused || watch.following) return;
      const latest = watch.detail?.spectating;
      const released = asArray(latest?.events).length;
      watch.cursor = Math.min(released, watch.cursor + 1);
      if (!latest?.complete && watch.cursor === released) watch.following = true;
      paintSpectatorBody(view, entry, watch);
      syncSpectator(view, entry);
    }, delay);
  }

  function changePlayback(view, entry, action, value) {
    const watch = currentWatch(entry.state);
    if (!watch) return;
    const released = asArray(watch.detail?.spectating?.events).length;
    switch (action) {
      case "playback-restart":
        watch.cursor = 0;
        watch.following = false;
        watch.paused = false;
        watch.commentaryFollowing = true;
        watch.commentaryScrollTop = 0;
        break;
      case "playback-pause":
        watch.paused = !watch.paused;
        watch.following = !watch.paused && watch.cursor === released;
        break;
      case "playback-latest":
        watch.cursor = released;
        watch.following = true;
        watch.paused = false;
        watch.commentaryFollowing = true;
        break;
      case "playback-follow":
        watch.commentaryFollowing = true;
        positionCommentary(watching(view, entry, watch), watch);
        return;
      case "playback-speed":
        if (!playbackSpeeds.includes(Number(value))) return;
        entry.state.playbackSpeed = Number(value);
        break;
      default: return;
    }
    clearPlaybackTimer(entry);
    paintSpectatorBody(view, entry, watch);
    syncSpectator(view, entry);
  }

  function seekReplayDelivery(view, entry, value) {
    const watch = currentWatch(entry.state);
    const feed = watch?.detail?.spectating;
    const cursor = Number(value);
    if (!hasEnhancedCoverage(watch) || !feed?.complete || !Number.isInteger(cursor) || cursor < 1 ||
        cursor > watch.cursor || !feed.events?.[cursor - 1]) return;
    watch.cursor = cursor;
    watch.following = false;
    watch.paused = true;
    watch.commentaryFollowing = true;
    watch.commentaryScrollTop = 0;
    clearPlaybackTimer(entry);
    changeCoverage(view, entry, "live");
    paintSpectatorBody(view, entry, watch);
    syncSpectator(view, entry);
  }

  function paint(view, entry) {
    const { context, state } = entry;
    const previous = view.querySelector(".league-ui");
    const active = view.contains(document.activeElement) ? document.activeElement : null;
    const focused = active?.closest("form[data-league-draft]");
    const focusKey = focused && active.name ? [focused.dataset.leagueDraft, active.name] : null;
    const actionFocus = /^(tab|playback|coverage)-/.test(active?.dataset.leagueAction ?? "") ? active.dataset : null;
    const commentaryFocus = active?.matches(".match-commentary-list");
    const details = previous?.querySelectorAll("details[data-league-details]") ?? [];
    for (const item of details) {
      if (item.open) state.openDetails.add(item.dataset.leagueDetails);
      else state.openDetails.delete(item.dataset.leagueDetails);
    }

    const league = context.league;
    const identity = league ? (league.code ?? context.inviteCode ?? league.name) : null;
    if (identity !== state.leagueId) {
      state.leagueId = identity;
      state.statsFilters = {};
      state.page = Object.hasOwn(pages, context.requestedPage) ? context.requestedPage : "overview";
      state.archiveSeason = "current";
      state.squadFormat = Object.hasOwn(formats, league?.fixture?.format) ? league.fixture.format : "T20";
      if (state.founding || league?.founding) state.tableFormat = league?.founding ? "T20" : "FC";
      state.founding = Boolean(league?.founding);
      if (state.founding) state.fixtureFormat = "all";
      state.openDetails.clear();
      state.drafts.clear();
      state.revealKey = false;
      state.fixtureDetail = null;
      state.watch = null;
      state.closedWatchId = null;
    }
    if (league?.founding && state.page === "match" && context.getFixture && !currentWatch(state)
      && isScheduledLive(league.fixture) && state.closedWatchId !== league.fixture.id) {
      startWatching(state, league.fixture.id, true);
    }
    view.innerHTML = `<div class="league-ui"${entry.state.pending || context.busy ? ' aria-busy="true"' : ""}>
      ${league ? leagueHeader(context, state) + leaguePage(context, state) : guestPage(context, state)}
    </div>`;
    if (league && state.page === "stats" && context.getStats) {
      root.CricketCompetitionStats.mount(view.querySelector("[data-league-competition-stats]"), state.statsFilters,
        context.getStats, `${league.code}:${league.revision}`, league.club?.name);
    }
    const watch = currentWatch(state);
    const broadcast = watch && watching(view, entry, watch);
    if (broadcast) positionCommentary(broadcast, watch);
    for (const element of view.querySelectorAll("form[data-league-draft]")) {
      const draft = state.drafts.get(element.dataset.leagueDraft);
      if (!draft) continue;
      for (const [key, value] of Object.entries(draft)) {
        const control = element.elements.namedItem(key);
        if (control && !control.disabled && (control.tagName !== "SELECT"
          || Array.from(control.options).some(option => option.value === value))) {
          control.value = value;
        }
      }
    }
    if (focusKey) {
      const current = Array.from(view.querySelectorAll("form[data-league-draft]"))
        .find(element => element.dataset.leagueDraft === focusKey[0]);
      current?.elements.namedItem(focusKey[1])?.focus?.({ preventScroll: true });
    } else if (actionFocus) {
      Array.from(view.querySelectorAll("[data-league-action]"))
        .find(element => element.dataset.leagueAction === actionFocus.leagueAction
          && element.dataset.leagueValue === actionFocus.leagueValue)?.focus({ preventScroll: true });
    } else if (commentaryFocus) {
      broadcast?.querySelector?.(".match-commentary-list")?.focus({ preventScroll: true });
    }
    syncSpectator(view, entry);
  }

  function updateDraft(element, entry) {
    const formElement = element.closest("form[data-league-draft]");
    if (!formElement || !element.name) return;
    // Keep the club key in the input until submission. It never enters the draft cache.
    if (element.name === "key") return;
    const values = entry.state.drafts.get(formElement.dataset.leagueDraft) ?? {};
    values[element.name] = element.value;
    entry.state.drafts.set(formElement.dataset.leagueDraft, values);
  }

  async function execute(view, entry, request, draft) {
    if (entry.context.busy || entry.state.pending) return;
    entry.state.pending = true;
    view.querySelector(".league-ui")?.setAttribute("aria-busy", "true");
    try {
      const result = await request();
      if (draft && result !== false) entry.state.drafts.delete(draft);
    } catch (error) {
      entry.context = { ...entry.context, error: error?.message || "That action could not be completed." };
    } finally {
      entry.state.pending = false;
      if (view.querySelector(".league-ui")) paint(view, entry);
    }
  }

  function handleSubmit(event, view, entry) {
    const element = event.target.closest("form[data-league-form]");
    if (!element || !view.contains(element)) return;
    event.preventDefault();
    const params = new FormData(element);
    const value = name => String(params.get(name) ?? "").trim();
    const context = entry.context;
    const action = element.dataset.leagueForm;
    const code = normalizeCode(context.inviteCode ?? value("code"));
    let request;
    switch (action) {
      case "invite": request = () => context.openInvite(code); break;
      case "join-founding": request = () => context.joinFounding?.({ clubName: value("clubName"), displayName: value("displayName") }); break;
      case "create": request = () => context.create({
        name: value("name"), displayName: value("displayName"), clubId: value("clubId"),
        roundHours: Number(value("roundHours"))
      }); break;
      case "join": request = () => context.join(code, { displayName: value("displayName"), clubId: value("clubId") }); break;
      case "resume": request = () => context.resume(code, { clubId: value("clubId"), key: value("key") }); break;
      case "lineup": request = () => context.update("lineup", {
        format: value("format"), playerIds: Array.from({ length: 11 }, (_, index) => value(`xi_${index}`)).filter(Boolean)
      }); break;
      case "orders": request = () => context.update("orders", {
        format: value("format"), battingIntent: value("battingIntent"), keeperId: value("keeperId") || null,
        bowlingOrder: Array.from({ length: 5 }, (_, index) => value(`bowling_${index}`)).filter(Boolean),
        toss: value("toss"), pitch: value("pitch")
      }); break;
      case "train": request = () => context.update("train", { playerId: value("playerId"), focus: value("focus") }); break;
      case "auction-list": request = () => context.update("auction-list", { playerId: value("playerId"), reserve: Number(value("reserve")) }); break;
      case "auction-bid": request = () => context.update("auction-bid", { lotId: value("lotId"), amount: Number(value("amount")) }); break;
      default: return;
    }
    void execute(view, entry, request, element.dataset.leagueDraft);
  }

  function switchTab(state, category, value) {
    switch (category) {
      case "Section": if (Object.hasOwn(pages, value)) state.page = value; break;
      case "Season": state.archiveSeason = value; state.fixtureDetail = null; state.watch = null; break;
      case "Fixture scope": state.scope = value; break;
      case "Fixture format": state.fixtureFormat = value; break;
      case "Table format": state.tableFormat = value; break;
      case "Squad format": state.squadFormat = value; break;
      case "Cup": state.cup = value; break;
    }
  }

  function handleClick(event, view, entry) {
    const target = event.target.closest("[data-league-action]");
    if (!target || !view.contains(target)) return;
    event.preventDefault();
    const { context, state } = entry;
    const action = target.dataset.leagueAction;
    const value = target.dataset.leagueValue;
    if (action.startsWith("tab-")) {
      if (action === "tab-Section" && value === "squad" && context.openSquad) {
        context.openSquad(state.squadFormat);
        return;
      }
      switchTab(state, action.slice(4), value);
      if (action === "tab-Section" && value !== "match") state.closedWatchId = null;
      if (action === "tab-Section" && value !== context.requestedPage) context.clearRequestedPage?.();
      paint(view, entry);
      return;
    }
    let request;
    switch (action) {
      case "season-fixtures":
        if (value !== "current" && !asArray(context.league.archives).some(archive => String(archive.season) === value)) return;
        state.page = "fixtures";
        switchTab(state, "Season", value);
        state.scope = "club";
        state.closedWatchId = null;
        if (context.requestedPage !== "fixtures") context.clearRequestedPage?.();
        paint(view, entry);
        return;
      case "open-match-squad":
        if (context.openSquad) { context.openSquad(value); return; }
        state.squadFormat = value;
        state.page = "squad";
        paint(view, entry);
        return;
      case "reveal-key":
        state.revealKey = !state.revealKey;
        paint(view, entry);
        return;
      case "copy-key": request = () => copy(context, context.accessKey); break;
      case "copy-invite": request = () => copy(context, value); break;
      case "rotate-key": request = () => context.rotateAccessKey(); break;
      case "claim-account": request = () => context.claim(); break;
      case "fixture-watch":
      case "fixture-replay":
        if (!context.getFixture) return;
        startWatching(state, value, action === "fixture-watch");
        paint(view, entry);
        return;
      case "playback-close":
        state.closedWatchId = currentWatch(state)?.id ?? null;
        state.watch = null;
        paint(view, entry);
        return;
      case "coverage-tab":
        changeCoverage(view, entry, value);
        return;
      case "wagon-sector": {
        const watch = currentWatch(state);
        if (!hasEnhancedCoverage(watch) || watch.tab !== "wagon") return;
        watch.wagonSector = value;
        paintSpectatorBody(view, entry, watch);
        if (target.namespaceURI === "http://www.w3.org/2000/svg") {
          [...watching(view, entry, watch).querySelectorAll('button[data-league-action="wagon-sector"]')]
            .find(button => button.dataset.leagueValue === value)?.focus({ preventScroll: true });
        }
        return;
      }
      case "replay-delivery":
        seekReplayDelivery(view, entry, value);
        return;
      case "playback-restart":
      case "playback-pause":
      case "playback-latest":
      case "playback-speed":
      case "playback-follow":
        changePlayback(view, entry, action, value);
        return;
      case "fixture-detail":
        state.watch = null;
        request = async () => { state.fixtureDetail = await context.getFixture(value); };
        break;
      case "fixture-close":
        state.fixtureDetail = null;
        paint(view, entry);
        return;
      case "leave": context.leave(); return;
      case "ready": request = () => context.update(action, value === "yes", context.league.fixture?.id); break;
      case "auction-withdraw": request = () => context.update(action, { lotId: value }); break;
      case "auto-lineup":
        void execute(view, entry, () => context.update(action, value), `lineup-${value}`);
        return;
      case "scout":
      case "sign":
      case "release":
      case "upgrade": request = () => context.update(action, value); break;
      case "start-league":
      case "advance-round":
      case "new-season":
      case "auction-open":
      case "promote-youth": request = () => context.update(action); break;
      default: return;
    }
    void execute(view, entry, request);
  }

  function copy(context, value) {
    if (!value) return;
    if (context.copy) return context.copy(value);
    return root.navigator.clipboard.writeText(value);
  }

  function render(view, context) {
    let entry = instances.get(view);
    if (!entry) {
      entry = { context, state: createState() };
      instances.set(view, entry);
      view.addEventListener("click", event => handleClick(event, view, entry));
      view.addEventListener("submit", event => handleSubmit(event, view, entry));
      view.addEventListener("scroll", event => trackCommentaryScroll(event, entry), true);
      view.addEventListener("keydown", event => handleCoverageKey(event, view, entry));
      view.addEventListener("input", event => {
        if (event.target.matches("input:not([type=hidden])")) updateDraft(event.target, entry);
      });
      view.addEventListener("change", event => {
        const element = event.target;
        if (!element.matches("select")) return;
        const formElement = element.closest("form[data-league-draft]");
        if (!formElement) return;
        if (formElement.dataset.leagueForm === "lineup" && element.value) {
          const draft = entry.state.drafts.get(formElement.dataset.leagueDraft);
          const previous = draft?.[element.name] ?? squadIds(entry.context.league, entry.state.squadFormat)[Number(element.name.slice(3))] ?? "";
          for (const control of formElement.querySelectorAll("select")) {
            if (control !== element && control.value === element.value) {
              control.value = previous;
              updateDraft(control, entry);
            }
          }
        }
        updateDraft(element, entry);
        if (formElement.dataset.leagueForm === "auction-list" && element.name === "playerId") {
          const player = entry.context.league.auction.listable.find(candidate => candidate.playerId === element.value);
          const reserve = formElement.elements.namedItem("reserve");
          if (player && reserve) {
            reserve.value = String(player.reserve);
            updateDraft(reserve, entry);
          }
        }
      });
    }
    entry.context = context;
    if (context.requestedPage && Object.hasOwn(pages, context.requestedPage)) entry.state.page = context.requestedPage;
    paint(view, entry);
  }

  root.CricketLeagueUI = { render };
})(globalThis);
