// Optional Playwright integration test. Serve the real single-file game in
// memory and send touch input through Chromium, without exposing game state.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const url = 'https://spell-duel.test/';
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const threeUrl = 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js';

function instrument() {
  // Run frames explicitly so touch dispatch latency cannot affect combat.
  let now = 1000, queue = [];
  performance.now = () => now;
  window.requestAnimationFrame = fn => queue.push(fn);
  window.tick = delta => {
    now += delta;
    const batch = queue;
    queue = [];
    if (batch.length !== 1) throw Error('Expected one game loop');
    batch[0](now);
  };

  // Three.js announces the live scene and renderer to its devtools.
  window.__THREE_DEVTOOLS__ = new EventTarget();
  __THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isScene) window.scene = detail;
    if (detail.isWebGLRenderer) window.renderer = detail;
  });
  window.stats = () => ({
    hp: document.getElementById('hp').value,
    mp: document.getElementById('mana').value,
    enemy: document.getElementById('enemy').value,
    msg: document.getElementById('msg').textContent,
    shots: scene.children.filter(m => m.geometry?.parameters.radius === 0.23).length,
    shield: scene.children.find(m => m.geometry?.parameters.radius === 1.5).visible,
  });
}

function stroke(...points) {
  return [points[0], ...points.slice(1).flatMap((end, i) =>
    Array.from({ length: 5 }, (_, j) =>
      end.map((v, k) => points[i][k] + (v - points[i][k]) * (j + 1) / 5)))];
}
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
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(url, route => route.fulfill({ body: html, contentType: 'text/html;charset=utf-8' }));
  if (process.env.THREE_FILE) {
    await page.route(threeUrl, route => route.fulfill({
      path: process.env.THREE_FILE, contentType: 'application/javascript',
      headers: { 'access-control-allow-origin': '*' },
    }));
  }
  await page.addInitScript(instrument);
  await page.goto(url);
  await page.waitForFunction(() => !document.querySelector('#play').disabled, null, { polling: 50 });

  const frame = dt => page.evaluate(ms => { tick(ms); return stats(); }, dt);
  await frame(0);
  assert.equal(await page.title(), 'Spell Duel v0.1.5');
  assert.match(await page.locator('#start').innerText(), /v0\.1\.5/);
  assert.match(await page.locator('#diag').innerText(), /v0\.1\.5 · WebGL OK/);
  async function tap(selector) {
    const r = await page.locator(selector).boundingBox();
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
  }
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
  const client = await page.context().newCDPSession(page);
  let id = 0;
  async function draw(points) {
    id++;
    for (const [i, [dx, dy]] of points.entries()) {
      const x = Math.round(pad.x + pad.width / 2 + dx);
      const y = Math.round(pad.y + pad.height / 2 + dy);
      await client.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart', touchPoints: [{ id, x, y }],
      });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return frame(0);
  }
  // Isolate cases without generating a double tap immediately after a
  // fast stroke. Test a real touchscreen restart separately at the end.
  async function reset() {
    await page.evaluate(() => document.getElementById('restart').click());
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
  // Allow the browser's native swipe gesture to end before tapping.
  await page.waitForTimeout(1200);
  await tap('#restart');
  await page.waitForFunction(() => document.getElementById('msg').textContent === 'Нарисуй руну',
    null, { polling: 25, timeout: 2000 });
  assert.deepEqual(await frame(0), initial);
  assert.deepEqual(await frame(1000), initial);
  assert.deepEqual(errors, []);
  console.log('PASS', width, height, id, 'gestures: scene, rejections, spells, shield, cooldown, restart');
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await run(browser, 360, 800);
    await run(browser, 800, 360);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
