// Keep performance.now, animation frames and Three.js entirely native.
const assert = require('node:assert/strict');
const { openGame, bothOrientations } = require('./chromium.cjs');

async function run(browser, width, height) {
  const { page, errors, send, center, tap } = await openGame(browser, width, height);
  await page.waitForFunction(() => document.getElementById('diag').textContent.includes('WebGL OK'));
  await tap('#play');
  const pad = await center('#pad');
  await page.evaluate(() => {
    const canvas = document.querySelector('#world canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) throw Error('WEBGL_lose_context unavailable');
    window.restore = () => ext.restoreContext();
    const get = id => document.getElementById(id);
    window.values = () => ['hp','mana','enemy'].map(id => get(id).value);
    window.times = {};
    window.addEventListener('pointerup', e => {
      if (e.target.id === 'pad' && get('msg').textContent === 'Игнис!' && !times.cast) {
        times.cast = performance.now();
        ext.loseContext();
      }
      if (e.target.id === 'resume') times.resume = performance.now();
    });
    canvas.addEventListener('webglcontextlost', e => {
      if (e.isTrusted && e.defaultPrevented) times.lost = performance.now();
    });
    canvas.addEventListener('webglcontextrestored', e => {
      if (e.isTrusted) times.restored = performance.now();
    });
    new MutationObserver(() => {
      if (!times.hit && get('enemy').value === 75) {
        times.hit = performance.now();
        times.mana = get('mana').value;
      }
    }).observe(get('enemy'), { attributes: true, attributeFilter: ['value'] });
  });

  const points = [[0,-30],[10,-10],[20,10],[30,30],[10,30],[-10,30],[-30,30],[-20,10],[-10,-10],[0,-30]];
  for (const [i, [dx, dy]] of points.entries()) {
    await send(i ? 'touchMove' : 'touchStart', { id: 1, x: pad.x + dx, y: pad.y + dy });
  }
  await send('touchEnd');
  await page.waitForFunction(() => !!times.lost, null, { polling: 20, timeout: 4000 });
  const frozen = await page.evaluate(() => values());
  assert.equal(frozen[0], 100);
  assert.equal(frozen[2], 100);
  await page.waitForTimeout(4600); // longer than the first bot hit in a running duel
  assert.deepEqual(await page.evaluate(() => values()), frozen);
  await page.evaluate(() => restore());
  await page.waitForFunction(() => times.restored && !document.getElementById('resume').hidden,
    null, { polling: 25, timeout: 5000 });
  await page.waitForTimeout(1050); // restoration alone must not release the pending shot
  assert.deepEqual(await page.evaluate(() => values()), frozen);
  await tap('#resume');
  await page.waitForFunction(() => !!times.hit, null, { timeout: 4000 });
  const timing = await page.evaluate(() => times);
  const active = timing.lost - timing.cast + timing.hit - timing.resume;
  const paused = timing.resume - timing.lost;
  console.log('Measured', width, { active, paused, mp: timing.mana });
  // Includes delivery of the DOM mutation at the next frame on software WebGL.
  assert(active >= 930 && active <= 1300);
  assert(Math.abs(timing.mana - (80 + active * 0.005)) <= 0.1);
  assert.equal((await page.evaluate(() => values()))[0], 100);
  assert.match(await page.locator('#diag').textContent(), /v0\.1\.8 · WebGL OK/);

  // Unlike merely changing the foreground tab in headless mode, navigating
  // away produces a browser-originated pagehide and visibilitychange.
  await page.evaluate(() => {
    for (const name of ['pagehide', 'visibilitychange']) {
      window.addEventListener(name, event => {
        if (event.isTrusted) sessionStorage.setItem(name, JSON.stringify({
          hidden: document.hidden, paused: !document.getElementById('pause').hidden,
        }));
      });
    }
  });
  const away = 'https://spell-duel.test/away';
  await page.route(away, route => route.fulfill({ contentType: 'text/html', body: '<p>away</p>' }));
  await page.goto(away);
  const navigation = await page.evaluate(() => JSON.parse(sessionStorage.getItem('visibilitychange')));
  assert.deepEqual(navigation, { hidden: true, paused: true });
  assert.deepEqual(errors, []);
  console.log('PASS', width, height, 'real time, context loss/restore and navigation');
  await page.close();
}

bothOrientations(run).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
