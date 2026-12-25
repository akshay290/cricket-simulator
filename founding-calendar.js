"use strict";

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const week = 7 * day;
const orderLead = 2 * hour;
const settings = { capacity: 8, timezone: "UTC", kickoffWeekday: "Saturday", kickoffTime: "18:00" };

function publicCalendar(founding) {
  return {
    ...settings,
    startsAt: founding?.startsAt ?? null,
    endsAt: founding?.endsAt ?? null,
    rolloverAt: Number.isFinite(founding?.endsAt) ? founding.endsAt + day : null,
    championId: founding?.championId ?? null,
    cupWinnerId: founding?.cupWinnerId ?? null,
    endedAt: founding?.endedAt ?? null,
    divisionChanges: founding?.divisionChanges ?? [],
  };
}

function firstKickoff(now) {
  const earliest = now + day + orderLead;
  const date = new Date(earliest);
  date.setUTCHours(18, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + (6 - date.getUTCDay() + 7) % 7);
  return date.getTime() < earliest ? date.getTime() + week : date.getTime();
}

function drawCup(clubs, seed) {
  const draw = [...clubs];
  for (let index = draw.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const opponent = seed % (index + 1);
    [draw[index], draw[opponent]] = [draw[opponent], draw[index]];
  }
  return draw;
}

function leagueRounds(clubIds, homeAndAway) {
  const rotation = [...clubIds];
  if (rotation.length % 2) rotation.push(null);
  const rounds = [];
  for (let index = 0; index < rotation.length - 1; index++) {
    const fixtures = [];
    for (let position = 0; position < rotation.length / 2; position++) {
      const home = rotation[position];
      const away = rotation[rotation.length - 1 - position];
      if (!home || !away) continue;
      const swap = position === 0 ? index % 2 : position % 2;
      fixtures.push(swap ? [away, home] : [home, away]);
    }
    rounds.push(fixtures);
    rotation.splice(1, 0, rotation.pop());
  }
  if (homeAndAway) return [...rounds, ...rounds.map((round) => round.map(([home, away]) => [away, home]))];
  return rounds;
}

function schedule(clubIds, seed, season, now, { divisions, cupClubIds = clubIds } = {}) {
  const startsAt = firstKickoff(now);
  const divisionRounds = (divisions ?? [[1, clubIds]]).map(([division, teams]) => [
    division, leagueRounds(teams, Boolean(divisions && teams.length === 4)),
  ]);
  const weeks = Math.max(0, ...divisionRounds.map(([, rounds]) => rounds.length));
  const fixtures = [];
  const stages = new Map([[2, "quarterfinal"], [4, "semifinal"], [6, "final"]]);
  let round = 0;
  let cupDraw = drawCup(cupClubIds, seed);
  function add(calendarWeek, kickoffAt, fixture) {
    const id = `${season}-${fixtures.length + 1}`;
    fixtures.push({ id, format: "T20", result: null, round, week: calendarWeek,
      kickoffAt, orderLockAt: kickoffAt - orderLead, ...fixture });
    return id;
  }
  for (let index = 0; index < weeks; index++) {
    const calendarWeek = index + 1;
    const leagueKickoff = startsAt + index * week;
    const stage = stages.get(calendarWeek);
    if (stage) {
      round++;
      const next = [];
      for (let i = 0; i < cupDraw.length; i += 2) {
        const clubs = stage === "quarterfinal"
          ? { homeId: cupDraw[i], awayId: cupDraw[i + 1] }
          : { homeId: null, awayId: null, homeFrom: cupDraw[i], awayFrom: cupDraw[i + 1] };
        next.push(add(calendarWeek, leagueKickoff - 3 * day, {
          competitionId: "t20-cup", kind: "cup", stage, ...clubs,
        }));
      }
      cupDraw = next;
    }
    round++;
    for (const [division, rounds] of divisionRounds) {
      for (const [homeId, awayId] of rounds[index] ?? []) {
        add(calendarWeek, leagueKickoff, { competitionId: "t20-league", kind: "league", division, homeId, awayId });
      }
    }
  }
  return { fixtures, startsAt, endsAt: startsAt + weeks * week };
}

module.exports = { firstKickoff, publicCalendar, schedule };
