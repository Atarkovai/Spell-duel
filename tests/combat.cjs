// Both modes use the same Chromium touch path. No production test hooks.
const assert = require('node:assert/strict');
const path = require('node:path');
const { openGame, bothOrientations, instrument, stroke } = require('./chromium.cjs');

const live = process.argv.includes('--live');
const file = process.argv.slice(2).find(arg => arg !== '--live');
const failures = [];
const triangle = [[0,-30],[10,-10],[20,10],[30,30],[10,30],[-10,30],[-30,30],[-20,10],[-10,-10],[0,-30]];
const vita = stroke([-30,-30], [0,30], [30,-30]);
const win = 'Победа!', loss = 'Поражение. Попробуй снова!';
const fresh = { hp: 100, mp: 100, enemy: 100, msg: 'Нарисуй руну', shots: 0, shield: false };

async function run(browser, width, height) {
  // createDuel captures Math.random on module load. Set a repeatable bot
  // interval of 3600 ms before that happens, only in controlled mode.
  const init = live ? undefined : `(${instrument})(); Math.random = () => 0.5;`;
  const { page, tap, send, center, errors } = await openGame(browser, width, height, init, file);
  page.on('console', m => {
    if (/WebGL: (INVALID_|OUT_OF_MEMORY)/.test(m.text())) errors.push(m.text());
  });
  function record(name, ok, data) {
    console.log(ok ? 'PASS' : 'FAIL', width, name, JSON.stringify(data));
    if (!ok) failures.push([width, name]);
  }
  async function screen(name) {
    if (!process.env.SCREENSHOTS) return;
    const prefix = live ? 'live-' : 'combat-';
    await page.screenshot({
      path: path.join(process.env.SCREENSHOTS, prefix + name + '-' + width + '.png'), scale: 'css',
    });
  }
  const frame = ms => page.evaluate(delta => { tick(delta); return stats(); }, ms);
  const hud = () => page.evaluate(() => ({
    hp: document.getElementById('hp').value, mp: document.getElementById('mana').value,
    enemy: document.getElementById('enemy').value, msg: document.getElementById('msg').textContent,
  }));
  const counts = () => page.evaluate(() => ({ ...changes }));
  await page.evaluate(() => {
    window.changes = { results: 0, resets: 0 };
    const msg = document.getElementById('msg');
    new MutationObserver(records => {
      for (const record of records) {
        const text = record.addedNodes[0]?.textContent || '';
        if (/^(Победа!|Поражение\.)/.test(text)) changes.results++;
        if (text === 'Нарисуй руну') changes.resets++;
      }
    }).observe(msg, { childList: true });
  });
  if (!live) await frame(0);
  assert(await page.locator('#start').isVisible());
  await tap('#play');
  assert(!(await page.locator('#start').isVisible()));
  assert.deepEqual(await counts(), { results: 0, resets: 1 });
  const pad = await center('#pad');
  let id = 0;
  async function draw(points, hold = false) {
    id++;
    for (const [i, [dx, dy]] of points.entries()) {
      await send(i ? 'touchMove' : 'touchStart', { id, x: pad.x + dx, y: pad.y + dy });
    }
    if (!hold) await send('touchEnd');
  }
  async function restart() {
    const prev = await counts();
    await tap('#restart');
    assert.deepEqual(await counts(), { ...prev, resets: prev.resets + 1 });
    if (live) {
      assert.deepEqual(await hud(), { hp: 100, mp: 100, enemy: 100, msg: fresh.msg });
    } else {
      assert.deepEqual(await frame(0), fresh);
    }
  }

  await draw(vita);
  const health = await hud();
  await screen('vita');
  record('Vita at 100', health.hp === 100 && health.mp === 100 && health.msg === 'Здоровье полное', health);
  if (!live) {
    await draw(triangle);
    const next = await frame(0);
    record('immediate Ignis', next.shots === 1 && next.mp === 80 && next.msg === 'Игнис!', next);
  }
  await restart();

  if (live) {
    // Native performance.now and requestAnimationFrame. No changes to bot randomness.
    for (let i = 0; i < 4; i++) {
      if (i) await page.waitForTimeout(660);
      await draw(triangle);
    }
    await page.waitForFunction(text => document.getElementById('msg').textContent === text,
      win, { timeout: 5000 });
    const final = await hud();
    await screen('win');
    await page.waitForTimeout(1200);
    await draw(vita);
    assert.deepEqual(await hud(), final);
    assert.equal(final.enemy, 0);
    assert.equal((await counts()).results, 1);
    await restart();
    await page.waitForTimeout(1100);
    assert.deepEqual(await hud(), { hp: 100, mp: 100, enemy: 100, msg: fresh.msg });
    record('live victory, frozen result and restart', true, { final, counts: await counts() });
  } else {
    await frame(4450);
    await draw(vita);
    const healed = await frame(0);
    assert.deepEqual(healed, { ...fresh, mp: 70, msg: 'Вита!' });
    record('Vita after bot hit', true, healed);
    await restart();
    for (const victory of [true, false]) {
      const name = victory ? 'win' : 'loss';
      const prev = await counts();
      if (victory) {
        await frame(1100);
        for (let i = 0; i < 5; i++) {
          if (i) await frame(650);
          await draw(triangle);
        }
        await frame(299);
      } else {
        await frame(32400);
        await draw(triangle);
        await frame(650);
        await draw(triangle);
        await frame(199);
      }
      await draw(triangle, true);
      const pending = await page.evaluate(() => {
        window.oldShots = scene.children.filter(m => m.geometry?.parameters.radius === 0.23);
        const pad = document.getElementById('pad');
        window.hasInk = () => pad.getContext('2d').getImageData(0, 0, pad.width, pad.height).data.some(v => v);
        return { shots: oldShots.length, ink: hasInk() };
      });
      assert.deepEqual(pending, { shots: 3, ink: true });
      const ended = await frame(1);
      await screen(name);
      assert.equal(ended.msg, victory ? win : loss);
      assert.equal(ended.hp, victory ? 100 : 0);
      assert.equal(ended.enemy, victory ? 0 : 100);
      assert.equal(ended.mp, victory ? 14.5 : 64.25);
      assert.equal(await page.evaluate(() => hasInk()), false);
      const detached = await page.evaluate(() => oldShots.every(obj => !obj.parent));
      record(name + ' cleared meshes', detached && ended.shots === 0, { pending, ended, detached });
      await send('touchEnd');
      await draw(vita);
      assert.deepEqual(await frame(0), ended);
      assert.deepEqual(await frame(3600000), ended);
      await checkRecovery(page, frame, ended);
      const after = await counts();
      assert.deepEqual(after, { ...prev, results: prev.results + 1 });
      record(name + ' single result through pause and WebGL', true, { after, ended });
      await restart();
      assert.deepEqual(await frame(3499), fresh);
      assert.equal((await frame(1)).shots, 1);
      assert.equal((await frame(950)).hp, 88);
      record(name + ' single restart and new bot timeline', true, await counts());
      if (victory) await restart();
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
}

// Synthetic visibility events, then a real loss and restore in Chromium.
async function checkRecovery(page, frame, ended) {
  const hidden = value => page.evaluate(v => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
  await hidden(true);
  await hidden(true);
  assert.deepEqual(await frame(60000), ended);
  await hidden(false);
  assert(!(await page.locator('#resume').isVisible()));
  await page.evaluate(() => {
    const canvas = renderer.domElement;
    window.lost = window.restored = false;
    canvas.addEventListener('webglcontextlost', e => {
      window.lost = e.isTrusted && e.defaultPrevented;
    }, { once: true });
    canvas.addEventListener('webglcontextrestored', e => {
      window.restored = e.isTrusted;
    }, { once: true });
    window.ext = renderer.getContext().getExtension('WEBGL_lose_context');
    if (!ext) throw Error('WEBGL_lose_context is required');
    ext.loseContext();
  });
  await page.waitForFunction(() => lost && renderer.getContext().isContextLost(),
    null, { polling: 20, timeout: 5000 });
  assert(await page.locator('#restart').isDisabled());
  assert.deepEqual(await frame(60000), ended);
  await page.evaluate(() => ext.restoreContext());
  await page.waitForFunction(() => restored && !renderer.getContext().isContextLost(),
    null, { polling: 20, timeout: 5000 });
  assert(!(await page.locator('#pause').isVisible()));
  assert(!(await page.locator('#resume').isVisible()));
  assert(await page.locator('#restart').isEnabled());
  assert.deepEqual(await frame(60000), ended);
  assert(await page.evaluate(() => renderer.info.render.calls > 0 && renderer.getContext().getError() === 0));
}

bothOrientations(run).then(() => assert.deepEqual(failures, [])).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
