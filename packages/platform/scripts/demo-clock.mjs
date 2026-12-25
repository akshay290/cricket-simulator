import { readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const clockDirectory = 'demo-clock';
const timestampName = /^\d{1,15}$/;
const resumeName = /^run-(\d{1,15})-(\d{1,15})$/;
const rateName = /^rate-(\d{1,15})-(\d{1,15})-(\d{1,15})-(0|1|2|3|5|10|20|50|100|1000)(?:-(\d{1,15}))?$/;
const speeds = new Set([0, 1, 2, 3, 5, 10, 20, 50, 100, 1000]);
const utcTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const latestSupportedTime = Date.parse('9999-12-31T23:59:59.999Z');

function clockState(directory, wallTime) {
  let entries;
  try {
    entries = readdirSync(join(directory, clockDirectory), { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { now: wallTime, speed: 1 };
    throw error;
  }
  let latest;
  for (const entry of entries) {
    if (!entry.isFile() || !timestampName.test(entry.name)) continue;
    const time = Number(entry.name);
    if (time <= latestSupportedTime && (latest === undefined || time > latest)) latest = time;
  }
  let rate;
  for (const entry of entries) {
    const match = entry.isFile() && entry.name.match(rateName);
    if (!match) continue;
    const [, marker, revision, wallAnchor, speed] = match.map(Number);
    const pauseAt = match[5] === undefined ? null : Number(match[5]);
    if (marker > latestSupportedTime || marker < (latest ?? 0)) continue;
    if (pauseAt !== null && (pauseAt < marker || pauseAt > latestSupportedTime)) continue;
    if (rate && (marker < rate.marker || marker === rate.marker && revision <= rate.revision)) continue;
    rate = { marker, revision, wallAnchor, speed, pauseAt };
  }
  if (rate) {
    const elapsed = Math.max(0, wallTime - rate.wallAnchor);
    const now = Math.min(rate.pauseAt ?? latestSupportedTime, rate.marker + elapsed * rate.speed);
    return { ...rate, now, speed: now === rate.pauseAt ? 0 : rate.speed };
  }
  if (latest === undefined) return { now: wallTime, speed: 1 };
  let resumedAt = Infinity;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const resume = entry.name.match(resumeName);
    if (resume && Number(resume[1]) === latest) resumedAt = Math.min(resumedAt, Number(resume[2]));
  }
  if (resumedAt === Infinity) return { now: latest, marker: latest, speed: 0 };
  return { now: Math.min(latestSupportedTime, latest + Math.max(0, wallTime - resumedAt)), marker: latest, speed: 1 };
}

export function createDemoGameClock(directory, wallClock = Date.now) {
  let lastTime = -Infinity;
  const read = () => clockState(directory, wallClock());
  const clock = () => {
    lastTime = Math.max(lastTime, read().now);
    return lastTime;
  };
  clock.getSpeed = () => read().speed;
  clock.getPauseAt = () => read().pauseAt ?? null;
  clock.isRunning = () => clock.getSpeed() > 0;
  clock.setSpeed = speed => setDemoClockSpeed(directory, speed, wallClock, clock());
  clock.runUntil = pauseAt => setDemoClockSpeed(directory, 1000, wallClock, clock(), pauseAt);
  return clock;
}

async function writeMarker(directory, name) {
  const markers = join(directory, clockDirectory);
  await mkdir(markers, { recursive: true, mode: 0o700 });
  try {
    await writeFile(join(markers, name), '', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

async function recordSpeed(directory, current, wallTime, speed, marker = current.now, pauseAt = null) {
  const revision = (current.revision ?? 0) + 1;
  const cap = pauseAt === null ? '' : `-${pauseAt}`;
  await writeMarker(directory, `rate-${marker}-${revision}-${wallTime}-${speed}${cap}`);
}

async function setDemoClockSpeed(directory, speed, wallClock, minimumTime, pauseAt = null) {
  if (!speeds.has(speed)) throw new RangeError('Invalid demo clock speed.');
  if (pauseAt !== null && (!Number.isSafeInteger(pauseAt) || pauseAt < 0 || pauseAt > latestSupportedTime)) {
    throw new RangeError('Invalid demo clock pause time.');
  }
  const wallTime = wallClock();
  const current = clockState(directory, wallTime);
  const now = Math.max(current.now, minimumTime);
  if (pauseAt !== null && pauseAt <= now) {
    speed = 0;
    pauseAt = null;
  }
  if (speed !== current.speed || pauseAt !== (current.pauseAt ?? null)) {
    await recordSpeed(directory, current, wallTime, speed, now, pauseAt);
  }
}

export async function advanceDemoClock(directory, input, wallClock = Date.now) {
  if (typeof input !== 'string' || !utcTimestamp.test(input)) {
    throw new Error('Use a valid UTC timestamp, such as 2026-08-22T18:00:00Z.');
  }
  const time = Date.parse(input);
  const canonical = input.includes('.') ? input : input.replace('Z', '.000Z');
  if (!Number.isFinite(time) || new Date(time).toISOString() !== canonical) {
    throw new Error('Use a valid UTC timestamp, such as 2026-08-22T18:00:00Z.');
  }
  const wallTime = wallClock();
  const current = clockState(directory, wallTime);
  if (time < current.now) throw new Error('The demo game clock can only move forward.');
  // Keep the legacy hold markers so older local launchers can read the selected date.
  if (time > (current.marker ?? -1)) await writeMarker(directory, String(time));
  else if (current.speed !== 0) await recordSpeed(directory, current, wallTime, 0, time);
  return clockState(directory, wallClock()).now;
}

export async function resumeDemoClock(directory, wallClock = Date.now) {
  const wallTime = wallClock();
  const current = clockState(directory, wallTime);
  if (current.speed === 0) {
    if (current.revision === undefined) await writeMarker(directory, `run-${current.marker}-${wallTime}`);
    else await recordSpeed(directory, current, wallTime, 1);
  }
  return clockState(directory, wallClock()).now;
}
