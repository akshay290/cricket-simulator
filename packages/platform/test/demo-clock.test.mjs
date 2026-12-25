import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { advanceDemoClock, createDemoGameClock, resumeDemoClock } from '../scripts/demo-clock.mjs';

test('the local game clock follows wall time before the first advance and persists forward-only changes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'creasecraft-demo-clock-'));
  t.after(async () => {
    const markers = join(directory, 'demo-clock');
    for (const name of await readdir(markers)) await unlink(join(markers, name));
    await rmdir(markers);
    await rmdir(directory);
  });
  let wallTime = Date.parse('2030-01-02T09:00:00Z');
  const wallClock = () => wallTime;
  const running = createDemoGameClock(directory, wallClock);
  assert.equal(running(), wallTime);
  wallTime += 100;
  assert.equal(running(), wallTime);
  await assert.rejects(advanceDemoClock(directory, '2030-02-30T09:00:00Z', wallClock), /valid UTC/);
  await assert.rejects(advanceDemoClock(directory, '2030-04-06T18:00:00+00:00', wallClock), /valid UTC/);
  await assert.rejects(advanceDemoClock(directory, '2030-01-01T09:00:00Z', wallClock), /only move forward/);

  const firstAdvance = '2030-04-06T18:00:00Z';
  const secondAdvance = '2030-04-13T18:00:00.500Z';
  assert.equal(await advanceDemoClock(directory, firstAdvance, wallClock), Date.parse(firstAdvance));
  assert.equal(running(), Date.parse(firstAdvance));
  wallTime = Date.parse('2030-04-08T09:00:00Z');
  assert.equal(createDemoGameClock(directory, wallClock)(), Date.parse(firstAdvance));
  assert.equal(await advanceDemoClock(directory, firstAdvance, wallClock), Date.parse(firstAdvance));
  assert.equal(await advanceDemoClock(directory, secondAdvance, wallClock), Date.parse(secondAdvance));
  assert.equal(running(), Date.parse(secondAdvance));
  await assert.rejects(advanceDemoClock(directory, firstAdvance, wallClock), /only move forward/);
  assert.equal(running.isRunning(), false);
  assert.equal(await resumeDemoClock(directory, wallClock), Date.parse(secondAdvance));
  wallTime += 15_000;
  assert.equal(running.isRunning(), true);
  assert.equal(running(), Date.parse(secondAdvance) + 15_000);
  assert.equal(createDemoGameClock(directory, wallClock)(), running());
  await assert.rejects(advanceDemoClock(directory, secondAdvance, wallClock), /only move forward/);
  const thirdAdvance = '2030-04-20T18:00:00Z';
  assert.equal(await advanceDemoClock(directory, thirdAdvance, wallClock), Date.parse(thirdAdvance));
  wallTime += 5000;
  assert.equal(running(), Date.parse(thirdAdvance));
  assert.equal(running.isRunning(), false);
});

test('demo clock speed and pause persist and change from the current game time', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'creasecraft-rated-clock-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let wallTime = Date.parse('2030-01-02T09:00:00Z');
  const wallClock = () => wallTime;
  const scheduled = '2030-04-06T18:00:00Z';
  const start = await advanceDemoClock(directory, scheduled, wallClock);
  const clock = createDemoGameClock(directory, wallClock);
  const speeds = [1, 2, 3, 5, 10, 20, 50, 100, 1000];
  assert.equal(clock.getSpeed(), 0);
  assert.equal(clock(), start);
  await assert.rejects(clock.setSpeed(7), RangeError);
  for (const speed of speeds) {
    const before = clock();
    await clock.setSpeed(speed);
    assert.equal(clock(), before);
    wallTime += 100;
    assert.equal(clock(), before + speed * 100);
  }
  const pausedAt = clock();
  await clock.setSpeed(0);
  wallTime += 2000;
  const restarted = createDemoGameClock(directory, wallClock);
  assert.equal(restarted(), pausedAt);
  assert.equal(restarted.isRunning(), false);
  await restarted.setSpeed(50);
  await restarted.setSpeed(2);
  assert.equal(restarted.getSpeed(), 2);
  wallTime += 2000;
  assert.equal(restarted(), pausedAt + 4000);
  assert.equal(await resumeDemoClock(directory, wallClock), restarted());
  assert.equal(restarted.getSpeed(), 2);
  const nextHold = await advanceDemoClock(directory, '2030-04-13T18:00:00Z', wallClock);
  assert.equal(restarted.getSpeed(), 0);
  assert.equal(restarted(), nextHold);
  await resumeDemoClock(directory, wallClock);
  wallTime += 2000;
  assert.equal(restarted(), nextHold + 2000);
});

test('running to a game timestamp pauses exactly there without a timer or a connected client', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'creasecraft-bounded-clock-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let wallTime = Date.parse('2030-02-01T09:00:00Z');
  const wallClock = () => wallTime;
  const clock = createDemoGameClock(directory, wallClock);
  const start = clock();
  const stopAt = start + 120000;
  await clock.runUntil(stopAt);
  assert.equal(clock.getSpeed(), 1000);
  assert.equal(clock.getPauseAt(), stopAt);
  wallTime += 119;
  assert.equal(clock(), stopAt - 1000);
  const restarted = createDemoGameClock(directory, wallClock);
  assert.equal(restarted.getPauseAt(), stopAt);
  wallTime += 5000;
  assert.equal(clock(), stopAt);
  assert.equal(restarted(), stopAt);
  assert.equal(restarted.getSpeed(), 0);
  assert.equal(restarted.isRunning(), false);

  await restarted.setSpeed(1);
  wallTime += 1000;
  assert.equal(restarted(), stopAt + 1000);
  assert.equal(restarted.getPauseAt(), null);
  const cancelAt = restarted() + 10000;
  await restarted.runUntil(cancelAt);
  await restarted.setSpeed(1000);
  wallTime += 20;
  assert.equal(restarted(), cancelAt + 10000);
  assert.equal(restarted.getPauseAt(), null);

  const beforeImmediatePause = restarted();
  await restarted.runUntil(cancelAt);
  assert.equal(restarted(), beforeImmediatePause);
  assert.equal(restarted.getSpeed(), 0);
});
