import test from 'node:test';
import assert from 'node:assert/strict';
import './clock.js';

const { ChessClock, formatTime } = globalThis;
const make = (mode = 'increment', bonusMs = 2000, baseMs = 60_000) => new ChessClock({ baseMs, bonusMs, mode });

test('first press starts the opponent, who plays White', () => {
  const c = make();
  assert.equal(c.press(1, 0), true);
  assert.equal(c.active, 0);
  assert.equal(c.first, 0);
  assert.deepEqual(c.moves, [0, 0]);
  assert.equal(c.remaining(0, 5000), 55_000);
  assert.equal(c.remaining(1, 5000), 60_000);
});

test('only the player to move can press', () => {
  const c = make();
  c.press(1, 0);
  assert.equal(c.press(1, 1000), false);
  assert.equal(c.active, 0);
});

test('increment is added after the move', () => {
  const c = make('increment');
  c.press(1, 0);
  c.press(0, 5000);
  assert.equal(c.remaining(0, 5000), 57_000);
  assert.deepEqual(c.moves, [1, 0]);
});

test('delay waits before counting down and is not added', () => {
  const c = make('delay');
  c.press(1, 0);
  assert.equal(c.remaining(0, 1500), 60_000);
  assert.equal(c.delayLeft(1500), 500);
  assert.equal(c.remaining(0, 5000), 57_000);
  c.press(0, 5000);
  assert.equal(c.remaining(0, 9000), 57_000);
});

test('bronstein gives back time used, up to the bonus', () => {
  const c = make('bronstein');
  c.press(1, 0);
  c.press(0, 1500); // under the bonus: nothing lost
  assert.equal(c.remaining(0, 1500), 60_000);
  c.press(1, 6500); // 5 s used, 2 s back
  assert.equal(c.remaining(1, 6500), 57_000);
});

test('pausing stops time and keeps the delay already used', () => {
  const c = make('delay');
  c.press(1, 0);
  c.pause(1000);
  assert.equal(c.remaining(0, 99_000), 60_000);
  assert.equal(c.press(0, 99_000), false);
  c.resume(100_000);
  assert.equal(c.remaining(0, 102_000), 59_000);
});

test('running out of time flags and ends the game', () => {
  const c = make();
  c.press(1, 0);
  assert.equal(c.tick(59_999), false);
  assert.equal(c.tick(60_000), true);
  assert.equal(c.status, 'flagged');
  assert.equal(c.remaining(0, 70_000), 0);
  assert.equal(c.press(0, 70_000), false);
  assert.equal(c.resume(70_000), false);
});

test('a late press or pause cannot rescue an expired clock', () => {
  const pressed = make();
  pressed.press(1, 0);
  assert.equal(pressed.press(0, 60_001), false);
  assert.equal(pressed.status, 'flagged');
  const paused = make();
  paused.press(1, 0);
  assert.equal(paused.pause(60_001), false);
  assert.equal(paused.status, 'flagged');
});

test('save and load restores a running game as paused', () => {
  const c = make();
  c.press(1, 0);
  c.press(0, 5000);
  const r = ChessClock.load(JSON.parse(JSON.stringify(c.save(8000))));
  assert.equal(r.status, 'paused');
  assert.equal(r.remaining(1, 1e9), 57_000);
  assert.equal(r.remaining(0, 1e9), 57_000);
  r.resume(1e9);
  assert.equal(r.remaining(1, 1e9 + 1000), 56_000);
});

test('bad settings and bad saves are rejected', () => {
  assert.throws(() => new ChessClock({ baseMs: 0 }));
  assert.throws(() => new ChessClock({ baseMs: 1000, mode: 'nope' }));
  assert.throws(() => ChessClock.load({ ...make().save(0), status: 'paused' }));
  assert.throws(() => ChessClock.load({}));
});

test('formatTime', () => {
  assert.equal(formatTime(5_400_000), '1:30:00');
  assert.equal(formatTime(600_000), '10:00');
  assert.equal(formatTime(59_001), '1:00');
  assert.equal(formatTime(20_000), '0:20');
  assert.equal(formatTime(19_950), '0:20.0');
  assert.equal(formatTime(9_401), '0:09.5');
  assert.equal(formatTime(1), '0:00.1');
  assert.equal(formatTime(0), '0:00.0');
});
