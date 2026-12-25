(function (root) {
  "use strict";

  const nations = [
    { id: "eng", name: "England", shortName: "ENG", city: "London", ground: "Westminster Oval", color: "#314c68", pitch: "Green" },
    { id: "aus", name: "Australia", shortName: "AUS", city: "Melbourne", ground: "Federation Park", color: "#9e7108", pitch: "Balanced" },
    { id: "ind", name: "India", shortName: "IND", city: "Mumbai", ground: "Harbour Oval", color: "#2b5a89", pitch: "Dry" },
    { id: "nz", name: "New Zealand", shortName: "NZ", city: "Wellington", ground: "Capital Basin", color: "#49545d", pitch: "Green" },
    { id: "sa", name: "South Africa", shortName: "SA", city: "Cape Town", ground: "Table Bay Oval", color: "#286759", pitch: "Balanced" },
    { id: "pak", name: "Pakistan", shortName: "PAK", city: "Karachi", ground: "Kite Park", color: "#326640", pitch: "Flat" },
    { id: "sl", name: "Sri Lanka", shortName: "SL", city: "Colombo", ground: "Cinnamon Gardens Oval", color: "#533a7d", pitch: "Dry" },
    { id: "wi", name: "West Indies", shortName: "WI", city: "Bridgetown", ground: "Coral Coast Oval", color: "#863c50", pitch: "Balanced" }
  ];

  function createSeries({ homeId, awayId, managedId = homeId, tests = 3, seed = Date.now() }) {
    const home = nations.find(nation => nation.id === homeId);
    const away = nations.find(nation => nation.id === awayId);
    const count = Number(tests);
    if (!home || !away || home === away) throw new Error("Choose two different Test sides.");
    if (managedId !== homeId && managedId !== awayId) throw new Error("Choose a side in this series.");
    if (![1, 2, 3, 5].includes(count)) throw new Error("Choose a one, two, three or five Test series.");
    const world = root.CricketCareer.createCareer(seed);

    function makeSide(nation) {
      const club = world.teams[nations.indexOf(nation)];
      const roster = root.CricketCareer.getSquad(world, club.id).map(player => ({
        ...player,
        id: `${nation.id}-${player.id}`,
        batting: Math.min(95, player.batting + 8),
        bowling: Math.min(95, player.bowling + 8),
        fielding: Math.min(95, player.fielding + 5),
      }));
      const players = root.CricketCareer.getLineup(world, club.id, "FC").map(player => `${nation.id}-${player.id}`);
      return { ...nation, roster, lineup: players };
    }

    return { seed, managedId, tests: count, home: makeSide(home), away: makeSide(away), results: [], match: null };
  }

  function managedSide(series) {
    return series.managedId === series.home.id ? series.home : series.away;
  }

  function setLineup(series, ids) {
    if (series.match) throw new Error("The XI is locked for this Test.");
    const side = managedSide(series);
    if (ids.length !== 11 || new Set(ids).size !== 11 || !ids.every(id => side.roster.some(player => player.id === id))) {
      throw new Error("Select eleven different squad members.");
    }
    side.lineup = ids.slice();
  }

  function startMatch(series, options = {}) {
    if (series.match || series.results.length >= series.tests) throw new Error("There is no Test ready to start.");
    function matchSide(side) {
      const managed = side.id === series.managedId;
      return {
        id: side.id,
        name: side.name,
        battingIntent: managed ? options.intent ?? "Cautious" : "Cautious",
        players: side.lineup.map(id => side.roster.find(player => player.id === id))
      };
    }
    series.match = root.CricketEngine.createMatch({
      home: matchSide(series.home), away: matchSide(series.away),
      format: "TEST", pitch: options.pitch ?? series.home.pitch, seed: `${series.seed}:${series.results.length + 1}`,
      toss: options.toss ?? "auto", managedTeamId: series.managedId,
      ...(options.engineVersion === "v2" ? { engineVersion: "v2" } : {})
    });
    return series.match;
  }

  function recordMatch(series) {
    const match = series.match;
    if (match?.status !== "complete") throw new Error("Finish the current Test before recording it.");
    const innings = match.innings.map(({ events, ...card }) => card);
    series.results.push({ ...match.result, innings });
    series.match = null;
  }

  function tally(series) {
    const result = { [series.home.id]: 0, [series.away.id]: 0, draws: 0, ties: 0 };
    for (const match of series.results) {
      if (match.winnerId) result[match.winnerId]++;
      else if (match.type === "draw") result.draws++;
      else result.ties++;
    }
    return result;
  }

  const api = { nations, createSeries, managedSide, setLineup, startMatch, recordMatch, tally };
  root.CricketInternational = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
