(function (root) {
  "use strict";

  const codePattern = /^[A-F0-9]{10}$/;
  let accountRequest;
  let accountExpiresAt = 0;

  function normalizeCode(raw) {
    const value = String(raw ?? "").trim().toUpperCase();
    return codePattern.test(value) ? value : null;
  }

  function roomPath(code, suffix = "") {
    const normalized = normalizeCode(code);
    if (!normalized) throw new Error("Enter the ten-character room code.");
    return `/api/rooms/${normalized}${suffix}`;
  }

  function leaguePath(code, suffix = "") {
    const normalized = normalizeCode(code);
    if (!normalized) throw new Error("Enter the ten-character league code.");
    return `/api/leagues/${normalized}${suffix}`;
  }

  async function request(resource, data) {
    const method = data === undefined ? "GET" : "POST";
    const headers = data === undefined ? {} : { "Content-Type": "application/json" };
    if (method === "POST" && root.CreasecraftProduction && /^\/api\/leagues(?:\/|$)/.test(resource)) {
      const account = await platformAccount();
      if (account?.csrfToken) headers["x-csrf-token"] = account.csrfToken;
    }
    const response = await fetch(resource, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers,
      body: data === undefined ? undefined : JSON.stringify(data)
    });
    if (response.status === 204) return null;
    const type = response.headers.get("content-type") ?? "";
    const result = type.includes("application/json") ? await response.json() : {};
    if (!response.ok || !type.includes("application/json")) {
      if (response.status === 401 || response.status === 403) accountExpiresAt = 0;
      const error = new Error(result.error ?? "The Creasecraft multiplayer server is unavailable.");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function platformAccount() {
    if (Date.now() < accountExpiresAt && accountRequest) return accountRequest;
    accountExpiresAt = Date.now() + 30_000;
    accountRequest = request("/api/account").catch(() => {
      accountExpiresAt = 0;
      return null;
    });
    return accountRequest;
  }

  root.CricketOnline = {
    normalizeCode,
    account: platformAccount,
    status: () => request("/api/status"),
    create: options => request("/api/rooms", options),
    join: (code, options) => request(roomPath(code, "/join"), options),
    view: (code, revision) => request(roomPath(code, Number.isSafeInteger(revision) ? `?after=${revision}` : "")),
    act: (code, revision, action, value) => request(roomPath(code, "/actions"), { revision, action, value }),
    league: {
      status: () => request("/api/leagues"),
      founding: () => request("/api/leagues/founding"),
      setDemoClockSpeed: speed => request("/api/leagues/founding/clock", { speed }),
      runToNextMatch: fixtureId => request("/api/leagues/founding/clock", { action: "next-match", fixtureId }),
      runToNextLeagueEvent: key => request("/api/leagues/founding/clock", { action: "next-event", key }),
      enrollFounding: data => request("/api/leagues/founding", data),
      create: data => request("/api/leagues", data),
      lobby: code => request(leaguePath(code, "/lobby")),
      join: (code, data) => request(leaguePath(code, "/join"), data),
      resume: (code, data) => request(leaguePath(code, "/resume"), data),
      claim: (code, data = {}) => request(leaguePath(code, "/claim"), data),
      rotateAccessKey: code => request(leaguePath(code, "/access-key"), {}),
      view: (code, revision) => request(leaguePath(code, Number.isSafeInteger(revision) ? `?after=${revision}` : "")),
      fixture: (code, id) => request(leaguePath(code, `/fixtures/${encodeURIComponent(id)}`)),
      stats: (code, season, competition) => {
        const query = new URLSearchParams();
        if (season != null) query.set("season", season);
        if (competition) query.set("competition", competition);
        return request(leaguePath(code, "/stats?" + query));
      },
      act: (code, revision, action, value, fixtureId) => request(
        leaguePath(code, "/actions"), { revision, action, value, fixtureId }
      ),
    },
  };
})(globalThis);
