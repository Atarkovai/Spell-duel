// Run the same regression cases against the game or a supplied baseline HTML.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(process.argv[2] || new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('const flight =');
const end = html.indexOf('const duel = createDuel', start);
assert.ok(start >= 0 && end > start);
const createDuel = runInNewContext(html.slice(start, end) + '\ncreateDuel');
const win = 'Победа!', loss = 'Поражение. Попробуй снова!';
const full = 'Здоровье полное';

function duel() {
  let now = 0, launches = 0;
  const d = createDuel(() => now, () => { launches++; return 0.5; });
  d.reset();
  return {
    ...d, launches: () => launches,
    at(t, key) {
      assert(t >= now);
      now = t;
      if (key) d.cast(key);
      else d.update();
      return d.state;
    },
    snapshot: () => JSON.parse(JSON.stringify(d.state)),
  };
}

// Four lethal hits on the opponent at 4000 ms with two other shots pending.
// A ninth bot hit at 33250 ms kills the player with two player shots pending.
function beforeResult(victory) {
  const d = duel();
  if (victory) {
    for (const t of [1100, 1750, 2400, 3050, 3700]) d.at(t, 'triangle');
  } else {
    d.at(32400, 'triangle');
    d.at(33050, 'triangle');
  }
  assert.equal(d.state.shots.length, 3);
  return { d, deadline: victory ? 4000 : 33250 };
}

for (const victory of [true, false]) {
  const result = victory ? win : loss;
  for (const gap of [0, 3600000]) {
    test(result + ' clears all shots at the lethal deadline, extra gap ' + gap, () => {
      const { d, deadline } = beforeResult(victory);
      assert.equal(d.at(deadline - 1).phase, 'running');
      const queue = d.state.shots;
      const s = d.at(deadline + gap);
      assert.equal(s.phase, 'ended');
      assert.equal(s.message, result);
      assert.equal(s.time, deadline);
      assert.equal(s.hp, victory ? 100 : 0);
      assert.equal(s.enemy, victory ? 0 : 100);
      assert.equal(s.mp, victory ? 14.5 : 64.25);
      assert.equal(s.shots.length, 0);
      assert.equal(queue.length, 0);
    });
  }

  test(result + ' remains final across same-frame input, pause, resume and long waits', () => {
    const { d, deadline } = beforeResult(victory);
    d.at(deadline, 'v');
    const frozen = d.snapshot(), count = d.launches();
    assert.equal(frozen.message, result);
    assert.equal(frozen.phase, 'ended');
    for (const t of [deadline, deadline + 1, deadline + 3600000]) {
      d.at(t);
      d.pause();
      d.resume();
      for (const key of ['v', 'circle', 'triangle', 'bolt', null]) d.cast(key);
      assert.deepEqual(d.snapshot(), frozen);
      assert.equal(d.launches(), count);
    }
  });

  test(result + ' resets resources, clocks, cooldown and bot schedule exactly once', () => {
    const { d, deadline } = beforeResult(victory);
    d.at(deadline);
    d.reset();
    assert.deepEqual(d.snapshot(), duel().snapshot());
    d.cast('triangle');
    assert.equal(d.state.mp, 80);
    assert.equal(d.at(deadline + 949).enemy, 100);
    assert.equal(d.at(deadline + 950).enemy, 75);
    assert.equal(d.at(deadline + 3499).shots.length, 0);
    assert.equal(d.at(deadline + 3500).shots.length, 1);
    assert.equal(d.state.hp, 100);
  });
}

test('winning at the instant the bot fires also retires that new shot', () => {
  const d = duel();
  for (const t of [600, 1250, 1900, 2550]) d.at(t, 'triangle');
  const s = d.at(3500);
  assert.equal(d.launches(), 1);
  assert.equal(s.message, win);
  assert.equal(s.shots.length, 0);
});

test('an active shield is cleared at victory', () => {
  const d = duel();
  for (const t of [0, 650, 1300, 1950]) d.at(t, 'triangle');
  assert.equal(d.at(2600, 'circle').shield, 5400);
  assert.equal(d.at(2900).message, win);
  assert.equal(d.state.mp, 19.5);
  assert.equal(d.state.shield, 0);
});

for (const hp of [12, 13]) {
  test('same-time impacts resolve together with player HP ' + hp, () => {
    const d = duel();
    d.state.enemy = 25;
    d.state.hp = hp;
    d.at(3500, 'triangle');
    assert.equal(d.state.shots.length, 2);
    assert.equal(d.state.shots[0].hostile, true);
    const s = d.at(4450, 'v');
    assert.equal(s.enemy, 0);
    assert.equal(s.hp, hp - 12);
    assert.equal(s.message, hp === 12 ? loss : win);
    assert.equal(s.mp, 84.75);
    assert.equal(s.shots.length, 0);
  });
}

test('pause one millisecond before lethal damage retains only active time', () => {
  const { d, deadline } = beforeResult(true);
  d.at(deadline - 1);
  d.pause();
  d.at(deadline + 59999, 'v');
  assert.equal(d.state.phase, 'paused');
  assert.equal(d.state.shots.length, 3);
  d.resume();
  assert.equal(d.at(deadline + 60000).message, win);
  assert.equal(d.state.shots.length, 0);
});

test('Vita at full health is free, can repeat, and permits an immediate attack', () => {
  const d = duel();
  for (let i = 0; i < 2; i++) {
    const s = d.at(0, 'v');
    assert.equal(s.mp, 100);
    assert.equal(s.hp, 100);
    assert.equal(s.message, full);
  }
  const attack = d.at(0, 'triangle');
  assert.equal(attack.shots.length, 1);
  assert.equal(attack.mp, 80);
});

for (const hp of [99, 80, 79, 1]) {
  test('paid Vita at ' + hp + ' HP costs exactly 30 and heals up to 20', () => {
    const d = duel();
    d.state.hp = hp;
    const s = d.at(0, 'v');
    assert.equal(s.hp, Math.min(100, hp + 20));
    assert.equal(s.mp, 70);
    assert.equal(s.message, 'Вита!');
    assert.equal(d.at(649, 'bolt').message, 'Подожди немного');
    assert.equal(d.at(650, 'bolt').mp, 43.25);
  });
}

test('full-health Vita does not extend a prior cooldown or change mana regeneration', () => {
  const d = duel();
  d.at(0, 'triangle');
  assert.equal(d.at(649, 'v').message, full);
  assert.equal(d.at(649, 'circle').message, 'Подожди немного');
  assert.equal(d.at(650, 'v').mp, 83.25);
  assert.equal(d.at(650, 'circle').mp, 68.25);
  assert.equal(d.at(1000).mp, 70);
});

test('repeated Vita attempts with low mana leave HP and mana unchanged', () => {
  const d = duel();
  d.state.hp = 70;
  for (const t of [0, 650, 1300]) d.at(t, 'bolt');
  assert.equal(d.at(1950, 'v').message, 'Недостаточно маны');
  assert.equal(d.state.mp, 19.75);
  assert.equal(d.state.hp, 70);
  assert.equal(d.at(2249, 'v').message, 'Недостаточно маны');
  assert.equal(d.state.hp, 70);
  assert.equal(d.at(2250, 'v').message, win);
});

test('insufficient mana does not consume the cooldown or prevent healing at 30', () => {
  const d = duel();
  d.state.hp = 60;
  d.at(0, 'bolt');
  d.at(650, 'bolt');
  d.at(1300, 'triangle');
  const low = d.at(1999, 'v');
  assert.equal(low.hp, 60);
  assert.equal(low.message, 'Недостаточно маны');
  assert(Math.abs(low.mp - 29.995) < 1e-8);
  assert.equal(d.at(2000, 'v').mp, 0);
  assert.equal(d.state.hp, 80);
  assert.equal(d.at(2650, 'triangle').message, 'Недостаточно маны');
});

test('Vita resolves a pending hit before checking health, even without a frame', () => {
  const d = duel();
  assert.equal(d.at(4449, 'v').message, full);
  const s = d.at(4450, 'v');
  assert.equal(s.message, 'Вита!');
  assert.equal(s.mp, 70);
  assert.equal(s.hp, 100);
});

test('a shielded impact keeps Vita free until expiration', () => {
  const d = duel();
  d.at(1651, 'circle');
  assert.equal(d.at(4450, 'v').message, full);
  assert.equal(d.state.mp, 98.995);
  assert.equal(d.state.hp, 100);
  assert.equal(d.at(4450, 'triangle').shots.length, 1);
});

test('Vita at shield expiration applies after the hit, at the same instant', () => {
  const d = duel();
  d.at(1650, 'circle');
  assert.equal(d.at(4450, 'v').message, 'Вита!');
  assert.equal(d.state.hp, 100);
  assert.equal(d.state.mp, 69);
});

test('a lethal bot hit takes priority over Vita before the next frame', () => {
  const d = duel();
  d.state.hp = 12;
  const s = d.at(4450, 'v');
  assert.equal(s.message, loss);
  assert.equal(s.hp, 0);
  assert.equal(s.mp, 100);
});
