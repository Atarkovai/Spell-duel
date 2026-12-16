import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('const flight =');
const end = html.indexOf('const duel = createDuel', start);
assert.ok(start >= 0 && end > start);
const createDuel = runInNewContext(html.slice(start, end) + '\ncreateDuel');

function setup(random = () => 0.5) {
  let now = 1000;
  const d = createDuel(() => now, random);
  d.reset();
  return { ...d, wait(ms) { now += ms; }, advance(ms) { now += ms; d.update(); } };
}

const snapshot = d => JSON.parse(JSON.stringify(d.state));

for (const profile of [15, 30, 60, 120, 'irregular', 'skipped']) {
  test('equal active time across frames: ' + profile, () => {
    const d = setup();
    d.cast('triangle');
    let time = 0;
    const deltas = [7, 19, 841, 3410, 13, 1203];
    const at = target => {
      for (let i = 0; time < target; i++) {
        const step = profile === 'irregular' ? deltas[i % deltas.length]
          : profile === 'skipped' ? target : 1000 / profile;
        const next = Math.min(time + step, target);
        d.wait(next - time);
        d.update();
        time = next;
      }
    };
    at(1300);
    assert.ok(Math.abs(d.state.mp - 86.5) < 1e-8);
    assert.equal(d.state.enemy, 75);
    at(5000);
    assert.equal(d.state.mp, 100);
    assert.equal(d.state.hp, 88);
    at(11100);
    assert.equal(d.state.hp, 76);
    assert.equal(d.state.shots.length, 1);
    assert.equal(d.state.shots[0].start, 10700);
    at(12100);
    assert.equal(d.state.hp, 64);
    assert.equal(d.state.shots.length, 0);
  });
}

test('input between frames charges elapsed time once and respects 649/650 ms', () => {
  const d = setup();
  d.cast('triangle');
  d.wait(649);
  d.cast('bolt');
  assert.equal(d.state.message, 'Подожди немного');
  assert.equal(d.state.mp, 83.245);
  d.wait(1);
  d.cast('bolt');
  d.advance(0);
  assert.equal(d.state.mp, 53.25);
  assert.equal(d.state.shots.length, 2);
  d.advance(299);
  assert.equal(d.state.enemy, 100);
  d.advance(1);
  assert.equal(d.state.enemy, 75);
  d.advance(0);
  assert.equal(d.state.enemy, 75);
  d.advance(649);
  assert.equal(d.state.enemy, 75);
  d.advance(1);
  assert.equal(d.state.enemy, 40);
  assert.equal(d.state.shots.length, 0);
});

test('impact uses the shield at the deadline even if a frame arrives after expiration', () => {
  for (const start of [1650, 1651]) {
    const d = setup();
    d.wait(start);
    d.cast('circle');
    d.advance(5000 - start);
    assert.equal(d.state.hp, start === 1650 ? 88 : 100);
    assert.equal(d.state.mp, 100);
  }
});

test('a shield drawn after an unrendered impact cannot undo it', () => {
  const d = setup();
  d.wait(4451);
  d.cast('circle');
  assert.equal(d.state.hp, 88);
  assert.equal(d.state.mp, 85);
});

test('bot attacks at 3500 ms, then at its scheduled interval, not at frame time', () => {
  for (const random of [0, 0.5, 0.999375]) {
    const d = setup(() => random);
    d.advance(3499);
    assert.equal(d.state.shots.length, 0);
    d.advance(1);
    assert.equal(d.state.shots[0].start, 3500);
    const next = 3500 + 2800 + random * 1600;
    d.advance(next - 3501);
    assert.equal(d.state.hp, 88);
    assert.equal(d.state.shots.length, 0);
    d.advance(1);
    assert.equal(d.state.shots[0].start, next);
    d.advance(949);
    assert.equal(d.state.hp, 88);
    d.advance(1);
    assert.equal(d.state.hp, 76);
  }
});

test('pause between frames, duplicate events and an hour away preserve a shot and cooldown', () => {
  const d = setup();
  d.cast('triangle');
  d.wait(400);
  d.pause();
  const saved = snapshot(d);
  assert.equal(saved.mp, 82);
  d.advance(3600000);
  d.pause();
  d.cast('v');
  d.cast('bolt');
  assert.deepEqual(snapshot(d), saved);
  d.resume();
  d.wait(249);
  d.resume();
  d.cast('bolt');
  assert.equal(d.state.message, 'Подожди немного');
  d.wait(1);
  d.cast('bolt');
  assert.equal(d.state.mp, 53.25);
  d.advance(299);
  assert.equal(d.state.enemy, 100);
  d.advance(1);
  assert.equal(d.state.enemy, 75);
});

test('pause preserves both bot deadlines, shield and the remaining duration of a flight', () => {
  const d = setup();
  d.advance(3000);
  d.cast('circle');
  d.pause();
  d.wait(600000);
  d.resume();
  d.advance(499);
  assert.equal(d.state.shots.length, 0);
  d.advance(1);
  d.advance(949);
  d.pause();
  d.wait(600000);
  d.resume();
  d.advance(1);
  assert.equal(d.state.hp, 100);
  assert.equal(d.state.message, 'Щит отразил атаку!');
  d.advance(1349);
  assert.equal(d.state.shield - d.state.time, 1);
  d.advance(1);
  assert.equal(d.state.shield, d.state.time);
  d.advance(1299);
  assert.equal(d.state.shots.length, 0);
  d.advance(1);
  assert.equal(d.state.shots.length, 1);
});

test('reset starts a new timeline with empty projectiles and no old cooldown', () => {
  const d = setup();
  d.cast('triangle');
  d.pause();
  d.wait(100000);
  d.reset();
  d.cast('circle');
  assert.equal(d.state.mp, 85);
  assert.equal(d.state.shots.length, 0);
  d.advance(3499);
  assert.equal(d.state.enemy, 100);
  assert.equal(d.state.shots.length, 0);
});

test('one very long active frame stops at the lethal hit, including before new input', () => {
  const d = setup();
  d.wait(3600000);
  d.cast('v');
  assert.equal(d.state.phase, 'ended');
  assert.equal(d.state.time, 3500 + 8 * 3600 + 950);
  assert.equal(d.state.hp, 0);
  assert.equal(d.state.shots.length, 0);
  const saved = snapshot(d);
  d.pause();
  d.resume();
  d.advance(1000);
  assert.deepEqual(snapshot(d), saved);
});
