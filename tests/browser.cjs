// Optional Playwright integration test. Serve the real single-file game in
// memory and send touch input through Chromium, without exposing game state.
const assert = require('node:assert/strict');
const path = require('node:path');
const { openGame, bothOrientations, stroke, instrument } = require('./chromium.cjs');

function circle(fraction = 1) {
  return Array.from({ length: 25 }, (_, i) => {
    const a = 0.71 + fraction * i * Math.PI / 12;
    return [30 * Math.cos(a), 30 * Math.sin(a)];
  });
}

const triangle = stroke([0, 30], [-30, 30], [0, -30], [30, 30], [0, 30]);
const bolt = stroke([18, -30], [-18, 0], [15, 0], [-15, 30]);
const vita = stroke([-30, -30], [0, 30], [30, -30]);
const invalid = {
  tap: [[0, 0]],
  short: stroke([0, -8], [0, 8]),
  line: stroke([0, -30], [0, 30]),
  square: stroke([-30, -30], [30, -30], [30, 30], [-30, 30], [-30, -30]),
  rectangle: stroke([-50, -26], [50, -26], [50, 26], [-50, 26], [-50, -26]),
  arc: circle(0.8),
  openTriangle: stroke([0, -30], [30, 30], [-30, 30], [-15, 0]),
  scribble: stroke([-30, -30], [30, 30], [-30, 30], [30, -30], [-30, -30]),
};

async function run(browser, width, height) {
  const { page, errors, tap, send } = await openGame(browser, width, height, instrument);
  const frame = dt => page.evaluate(ms => { tick(ms); return stats(); }, dt);
  await frame(0);
  assert.equal(await page.title(), 'Spell Duel v0.1.6');
  assert.match(await page.locator('#start').innerText(), /v0\.1\.6/);
  assert.match(await page.locator('#diag').innerText(), /v0\.1\.6 · WebGL OK/);
  await tap('#play');
  const initial = { hp: 100, mp: 100, enemy: 100, msg: 'Нарисуй руну', shots: 0, shield: false };
  assert.deepEqual(await frame(0), initial);
  assert(await page.locator('#world canvas').isVisible());
  assert(await page.evaluate(() => {
    const canvas = renderer.domElement;
    return !renderer.getContext().isContextLost() && renderer.info.render.calls > 0 &&
      canvas.width === innerWidth && canvas.height === innerHeight &&
      scene.children.some(obj => obj.isGroup && obj.visible);
  }));
  if (process.env.SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.SCREENSHOTS, width + 'x' + height + '.png'), scale: 'css' });
  }

  const pad = await page.locator('#pad').boundingBox();
  let id = 0;
  async function draw(points) {
    id++;
    for (const [i, [dx, dy]] of points.entries()) {
      const x = Math.round(pad.x + pad.width / 2 + dx);
      const y = Math.round(pad.y + pad.height / 2 + dy);
      await send(i ? 'touchMove' : 'touchStart', { id, x, y });
    }
    await send('touchEnd');
    return frame(0);
  }
  async function reset() {
    await tap('#restart');
    assert.deepEqual(await frame(0), initial);
  }

  // No time passes between a rejection and the next spell. A false cooldown
  // would prevent the immediately following Ignis from firing.
  for (const [name, points] of Object.entries(invalid)) {
    assert.deepEqual(await draw(points), { ...initial, msg: 'Руна не распознана' }, name);
    assert.deepEqual(await draw(triangle), { ...initial, msg: 'Игнис!', mp: 80, shots: 1 });
    await reset();
  }

  for (const reverse of [false, true]) {
    const cast = points => draw(reverse ? [...points].reverse() : points);
    for (const [points, cost, damage, msg] of [
      [triangle, 20, 25, 'Игнис!'], [bolt, 30, 35, 'Фульгур!'],
    ]) {
      const fired = { ...initial, mp: 100 - cost, shots: 1, msg };
      assert.deepEqual(await cast(points), fired);
      for (let i = 0; i < 9; i++) await frame(100);
      assert.deepEqual(await frame(49), { ...fired, mp: fired.mp + 4.745 });
      assert.deepEqual(await frame(1), { ...fired, mp: fired.mp + 4.75, shots: 0, enemy: 100 - damage });
      await reset();
    }
    await frame(3500); // first bot projectile
    assert.deepEqual(await cast(circle(0.97)), { ...initial, mp: 85, shots: 1, shield: true, msg: 'Протего!' });
    const block = await frame(950);
    assert.equal(block.hp, 100);
    assert.equal(block.msg, 'Щит отразил атаку!');
    assert((await frame(1849)).shield);
    assert(!(await frame(1)).shield);
    await reset();

    // Advance past the longest bot attack interval to take two hits.
    await frame(3500);
    await frame(950);
    await frame(3450);
    assert.equal((await frame(950)).hp, 76);
    assert.deepEqual(await cast(vita), { ...initial, hp: 96, mp: 70, msg: 'Вита!' });
    await reset();
  }

  await draw(triangle);
  const early = await frame(649);
  assert.deepEqual(await draw(bolt), { ...early, msg: 'Подожди немного' });
  const ready = await frame(1);
  assert.deepEqual(await draw(bolt), { ...ready, mp: ready.mp - 30, shots: 2, msg: 'Фульгур!' });
  await tap('#restart');
  await page.waitForFunction(() => document.getElementById('msg').textContent === 'Нарисуй руну',
    null, { polling: 25, timeout: 2000 });
  assert.deepEqual(await frame(0), initial);
  assert.deepEqual(await frame(1000), initial);
  assert.deepEqual(errors, []);
  console.log('PASS', width, height, id, 'gestures: scene, rejections, spells, shield, cooldown, restart');
  await page.close();
}

bothOrientations(run).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
