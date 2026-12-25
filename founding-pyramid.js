"use strict";

const version = 1;
const tiers = Object.freeze([1, 2, 3, 4, 5]);
const slotsPerTier = 8;
const anchorTier = 4;
const botNames = [
  ["Crownford Kings", "Highwall Rangers", "Granite Bay", "Ashgrove Royals", "Greenhaven Colts", "Westmere Eagles", "Oakstrand Rovers", "Pinebridge Hawks"],
  ["Silverbank Foxes", "Fairwater Stars", "Thornfield Mariners", "Hillgate United", "Moorhaven Stags", "Stonereach Owls", "Goldenbank Bears", "Elmbridge Falcons"],
  ["Amberfield Foxes", "Cedar Vale", "Glenridge Falcons", "Redshore Rovers", "Ironbrook Stars", "Hawkwell Cricket Club", "Southwatch Oaks", "Oldfield Wanderers"],
  ["Rivergrove Cricket Club", "Brookmere Rooks", "Clearbrook Foxes", "Fernbank Rovers", "Harborstead Colts", "Sparrow Hill", "Briarford Kings", "Eastwood Oaks"],
  ["Lowfield Cricket Club", "Mossbrook Rangers", "Oakhollow Cricket Club", "Willowgate Wanderers", "Pebble Bay", "Meadowford Colts", "Pondside Cricket Club", "Thistledown Rovers"],
];

function createPlan(league, anchorClubId) {
  if (!league?.founding || !league.career.teams.some(({ id }) => id === anchorClubId)) {
    throw new Error("Choose an existing club in the scheduled Founding league.");
  }
  const existing = league.founding.pyramid;
  if (existing?.version === version && existing.anchorClubId === anchorClubId) return existing;
  if (existing) throw new Error("This league already has a competition pyramid.");
  if (league.career.teams.length > 2 * slotsPerTier) {
    throw new Error("The existing clubs exceed the first Tier 4 and Tier 5 places.");
  }
  return { version, startsInSeason: league.career.season + 1, anchorClubId };
}

function active(pyramid, season) {
  return pyramid?.version === version && season >= pyramid.startsInSeason;
}

function activate(pyramid, career, careerModel) {
  if (Number.isInteger(pyramid.tier4Strength)) return pyramid;
  const tier4Strength = careerModel.foundingClubStrength(career, pyramid.anchorClubId);
  if (!Number.isInteger(tier4Strength)) throw new Error("The Tier 4 club needs a complete XI before the pyramid starts.");
  return { ...pyramid, tier4Strength };
}

function targetStrength(pyramid, tier) {
  if (!Number.isInteger(pyramid.tier4Strength)) return null;
  const anchor = pyramid.tier4Strength;
  if (tier >= anchorTier) return Math.max(1, anchor - 6 * (tier - anchorTier));
  const headroom = Math.min(18, Math.max(0, 100 - anchor));
  return anchor + Math.round(headroom * (anchorTier - tier) / (anchorTier - 1));
}

function publicPlan(pyramid, season, career, careerModel) {
  if (pyramid?.version !== version) return null;
  const estimate = !Number.isInteger(pyramid.tier4Strength) && career && careerModel
    ? careerModel.foundingClubStrength(career, pyramid.anchorClubId) : null;
  const strength = Number.isInteger(estimate) ? { ...pyramid, tier4Strength: estimate } : pyramid;
  return {
    version,
    startsInSeason: pyramid.startsInSeason,
    anchorClubId: pyramid.anchorClubId,
    active: active(pyramid, season),
    slotsPerTier,
    tiers: tiers.length,
    strengths: Object.fromEntries(tiers.map(tier => [tier, targetStrength(strength, tier)])),
    entryTier: tiers.at(-1),
    promotionPlaces: 1,
    relegationPlaces: 1,
  };
}

function nextPlacements(pyramid, completedSeason, tables) {
  const standings = [...tables].sort(([first], [second]) => first - second);
  if (!active(pyramid, completedSeason)) {
    const clubs = standings.flatMap(([tier, rows]) => rows.map(({ teamId }) => ({ clubId: teamId, from: tier })));
    if (clubs.length > 2 * slotsPerTier || !clubs.some(({ clubId }) => clubId === pyramid.anchorClubId)) {
      throw new Error("The final standings cannot seed this competition pyramid.");
    }
    const tierFour = new Set([pyramid.anchorClubId, ...clubs.filter(({ clubId }) => clubId !== pyramid.anchorClubId)
      .slice(0, slotsPerTier - 1).map(({ clubId }) => clubId)]);
    return clubs.map(club => ({ ...club, to: tierFour.has(club.clubId) ? 4 : 5, reason: "seeded" }));
  }

  const byTier = new Map(standings);
  return tiers.flatMap(tier => {
    const rows = byTier.get(tier);
    if (!rows || rows.length < 2) throw new Error("Each completed tier needs a final table.");
    return rows.map(({ teamId }, index) => {
      if (tier > tiers[0] && index === 0) return { clubId: teamId, from: tier, to: tier - 1, reason: "promotion" };
      if (tier < tiers.at(-1) && index === rows.length - 1) return { clubId: teamId, from: tier, to: tier + 1, reason: "relegation" };
      return { clubId: teamId, from: tier, to: tier, reason: "retained" };
    });
  });
}

function strengthOffset(pyramid, tier, careerModel) {
  const target = targetStrength(pyramid, tier);
  if (target === null) throw new Error("Set the pyramid starting strength before creating clubs.");
  return target - careerModel.foundingStarterStrength;
}

function seedBots(career, pyramid, careerModel) {
  const usedIds = new Set(career.teams.map(({ id }) => id));
  const usedNames = new Set(career.teams.map(({ name }) => name.toLowerCase()));
  const clubs = [];
  for (const tier of tiers) {
    let sequence = 0;
    let count = career.teams.filter(({ division }) => division === tier).length;
    while (count < slotsPerTier) {
      const id = `pyramid-tier-${tier}-bot-${++sequence}`;
      if (usedIds.has(id)) continue;
      const names = botNames[tier - 1];
      const baseName = names[(sequence - 1) % names.length];
      let name = sequence <= names.length ? baseName : `${baseName} ${sequence}`;
      for (let suffix = 2; usedNames.has(name.toLowerCase()); suffix++) name = `${baseName} ${suffix}`;
      usedIds.add(id);
      usedNames.add(name.toLowerCase());
      clubs.push(careerModel.addFoundingClub(career, {
        id, name, division: tier, automated: true, strengthOffset: strengthOffset(pyramid, tier, careerModel),
      }));
      count++;
    }
  }
  return clubs;
}

module.exports = { tiers, slotsPerTier, createPlan, active, activate, publicPlan, nextPlacements, seedBots, strengthOffset };
