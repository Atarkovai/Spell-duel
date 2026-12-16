// Chromium uses WEBGL_lose_context. Only document visibility and the final
// rendering failure are injected; no production test hooks are needed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { openGame, bothOrientations, instrument } = require('./chromium.cjs');

const failures = [];
async function run(browser, width, height) {
  const scenarios = { visibility, context, overlap, restart, failure };
  const game = await openGame(browser, width, height, instrument, process.argv[2]);
  const { page, errors, tap, send, center } = game;
  page.on('console', msg => {
    if (msg.text().includes('Spell Duel:')) console.log(msg.text());
    if (/WebGL: (INVALID_|OUT_OF_MEMORY)/.test(msg.text())) errors.push(msg.text());
  });
  const frame = ms => page.evaluate(ms => { tick(ms); return stats(); }, ms);
  const initial = { hp: 100, enemy: 100, mp: 100, shots: 0, shield: false, msg: 'Нарисуй руну' };
  const supported = await page.evaluate(() => !!renderer.getContext().getExtension('WEBGL_lose_context'));
  assert(supported, 'WEBGL_lose_context unavailable');
  await frame(0);
  await tap('#play');
  const pad = await center('#pad');
  const triangle = [[0,-30],[10,-10],[20,10],[30,30],[10,30],[-10,30],[-30,30],[-20,10],[-10,-10],[0,-30]];
  const circle = Array.from({ length: 25 }, (_, i) =>
    [30 * Math.cos(i * Math.PI / 12), 30 * Math.sin(i * Math.PI / 12)]);
  let id = 0;
  async function draw(points = triangle, hold = false) {
    id++;
    for (const [i, [dx, dy]] of points.entries()) {
      await send(i ? 'touchMove' : 'touchStart', {
        id, x: pad.x + Math.round(dx), y: pad.y + Math.round(dy),
      });
    }
    if (!hold) await send('touchEnd');
    return frame(0);
  }

  await page.evaluate(() => {
    const pad = document.getElementById('pad');
    pad.addEventListener('pointerdown', e => { window.owner = e.pointerId; });
    window.stroke = () => {
      const data = pad.getContext('2d').getImageData(0, 0, pad.width, pad.height).data;
      return { captured: pad.hasPointerCapture(owner), ink: data.some(v => v !== 0) };
    };
    window.losses = 0;
    window.restores = 0;
    window.newListeners = [];
    const canvas = renderer.domElement;
    canvas.addEventListener('webglcontextlost', e => { if (e.isTrusted && e.defaultPrevented) losses++; });
    canvas.addEventListener('webglcontextrestored', e => { if (e.isTrusted) restores++; });
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, ...args) {
      if ([window, document, canvas, pad].includes(this) &&
          /^(pointer|webglcontext|visibility|pagehide|pageshow|resize)/.test(type)) newListeners.push(type);
      return add.call(this, type, ...args);
    };
  });

  // One game callback per tick is checked by instrument(). Wait for the real
  // DOM events, as loss and restoration are both asynchronous.
  async function lose() {
    const n = await page.evaluate(() => {
      window.ext = renderer.getContext().getExtension('WEBGL_lose_context');
      ext.loseContext();
      return losses;
    });
    await page.waitForFunction(n => losses === n + 1 && renderer.getContext().isContextLost(),
      n, { polling: 25, timeout: 5000 });
  }
  async function restore() {
    const n = await page.evaluate(() => { ext.restoreContext(); return restores; });
    await page.waitForFunction(n => restores === n + 1 && !renderer.getContext().isContextLost(),
      n, { polling: 25, timeout: 5000 });
  }
  async function hidden(value) {
    await page.evaluate(v => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: v });
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: v ? 'hidden' : 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
  }
  const shown = selector => page.locator(selector).isVisible();
  async function screen(name) {
    if (process.env.SCREENSHOTS) await page.screenshot({
      path: path.join(process.env.SCREENSHOTS, name + '-' + width + '.png'), scale: 'css',
    });
  }
  async function sceneVisible() {
    assert(await shown('#world canvas'));
    const result = await page.evaluate(() => {
      tick(0);
      const gl = renderer.getContext();
      const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
      const pixels = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const colors = new Set(new Uint32Array(pixels.buffer));
      return {
        w, h, calls: renderer.info.render.calls, colors: colors.size, error: gl.getError(),
        mage: scene.children.some(o => o.isGroup && o.visible),
      };
    });
    assert.equal(result.w, width);
    assert.equal(result.h, height);
    assert(result.calls > 0 && result.colors > 20 && result.mage, JSON.stringify(result));
    assert.equal(result.error, 0);
    console.log('RENDER', width, JSON.stringify(result));
  }

  async function visibility() {
    await draw();
    const saved = await frame(400);
    await draw(triangle, true);
    assert.deepEqual(await page.evaluate(() => stroke()), { captured: true, ink: true });
    await hidden(true);
    await hidden(true);
    const clean = await page.evaluate(() => stroke());
    const frozen = await frame(60000);
    await hidden(false);
    await hidden(false);
    const returned = await frame(5000);
    assert.deepEqual(clean, { captured: false, ink: false });
    assert.deepEqual(frozen, saved);
    assert.deepEqual(returned, saved);
    assert(await shown('#resume'));
    await page.locator('#resume').press('Enter');
    await send('touchEnd'); // release the stale finger in the continued duel
    assert.deepEqual(await frame(0), saved);
    await frame(249);
    assert.equal((await draw()).msg, 'Подожди немного');
    await frame(1);
    assert.equal((await draw()).shots, 2);
    assert.equal((await frame(299)).enemy, 100);
    assert.equal((await frame(1)).enemy, 75);
    assert.equal((await frame(0)).enemy, 75);
    assert.equal((await frame(650)).enemy, 50);
  }

  async function context() {
    await draw();
    const saved = await frame(400);
    await draw(triangle, true);
    await lose();
    const clean = await page.evaluate(() => stroke());
    await send('touchEnd');
    const frozen = await frame(60000);
    const blocked = await draw();
    const resumeBlocked = !(await shown('#resume'));
    await screen('lost');
    await restore();
    const returned = await frame(60000);
    await screen('paused');
    assert.deepEqual(clean, { captured: false, ink: false });
    assert.deepEqual(frozen, saved);
    assert.deepEqual(blocked, saved);
    assert.deepEqual(returned, saved);
    assert(resumeBlocked && await shown('#resume'));
    assert.deepEqual(await draw(), saved);
    await tap('#resume');
    assert.deepEqual(await frame(0), saved);
    await sceneVisible();
    await screen('restored');
    assert.equal((await frame(549)).enemy, 100);
    assert.equal((await frame(1)).enemy, 75);
    assert.equal((await frame(0)).shots, 0);
    assert.equal((await frame(2549)).shots, 0);
    assert.equal((await frame(1)).shots, 1);
  }

  async function overlap() {
    await frame(3400);
    await draw(circle);
    const saved = await frame(50);
    assert(saved.shield);
    await hidden(true);
    await lose();
    const frozen = await frame(60000);
    await restore();
    const blockedHidden = !(await shown('#resume'));
    await hidden(false);
    const ready = await shown('#resume');
    await lose();
    await hidden(true);
    await hidden(false);
    const blockedLost = !(await shown('#resume'));
    await restore();
    assert.deepEqual(frozen, saved);
    const resumed = await shown('#resume');
    assert(blockedHidden && ready && blockedLost && resumed, JSON.stringify({
      blockedHidden, ready, blockedLost, resumed, status: await page.locator('#reason').textContent(),
    }));
    assert.deepEqual(await frame(3600000), saved);
    await tap('#resume');
    await sceneVisible();
    assert.equal((await frame(49)).shots, 0);
    assert.equal((await frame(1)).shots, 1);
    assert.equal((await frame(949)).shots, 1);
    const impact = await frame(1);
    assert.equal(impact.hp, 100);
    assert.equal(impact.msg, 'Щит отразил атаку!');
    assert((await frame(1749)).shield);
    assert(!(await frame(1)).shield);
  }

  async function restart() {
    await draw();
    await frame(300);
    await lose();
    await restore();
    assert(await shown('#newDuel'));
    await tap('#newDuel');
    assert.deepEqual(await frame(0), initial);
    assert.deepEqual(await frame(3499), initial);
    assert.equal((await frame(1)).shots, 1);
    await sceneVisible();
  }

  async function failure() {
    await draw();
    const saved = await frame(200);
    await lose();
    // Deliberate fault only in the recovery frame.
    await page.evaluate(() => {
      const render = renderer.render;
      window.originalRender = render;
      renderer.render = function (...args) {
        renderer.render = render;
        throw Error('Injected render failure');
      };
    });
    await restore();
    await page.evaluate(() => { renderer.render = originalRender; });
    await hidden(true);
    await hidden(false);
    assert.deepEqual(await frame(60000), saved);
    assert(await shown('#reload') && !(await shown('#resume')) && !(await shown('#newDuel')));
    assert.deepEqual(await draw(), saved);
    await screen('failed');
  }

  for (const [name, scenario] of Object.entries(scenarios)) {
    try {
      await scenario();
      console.log('PASS', width, name);
    } catch (error) {
      failures.push([width, name]);
      console.log('FAIL', width, name, error.message);
      await send('touchEnd').catch(() => {});
    }
    if (name !== 'failure') {
      const selector = await shown('#newDuel') ? '#newDuel' : '#restart';
      await page.locator(selector).press('Enter', { timeout: 2000 });
      assert.deepEqual(await frame(0), initial);
    }
  }
  const counts = await page.evaluate(() => ({ losses, restores, newListeners }));
  console.log('EVENTS', width, JSON.stringify(counts));
  assert.deepEqual(counts, { losses: 5, restores: 5, newListeners: [] });
  if (await shown('#reload')) {
    // A failed restoration offers a fresh page, never a blind resume.
    await Promise.all([page.waitForEvent('load'), tap('#reload')]);
    await page.waitForFunction(() => !document.getElementById('play').disabled, null, { polling: 25 });
    await frame(0);
    await tap('#play');
    assert.deepEqual(await frame(0), initial);
    await sceneVisible();
    console.log('Reload after failure OK', width);
  }
  if (errors.length) {
    console.log('Browser errors', width, errors);
    failures.push([width, 'console']);
  }
  await page.close();
}

bothOrientations(run).then(() => assert.deepEqual(failures, [])).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
