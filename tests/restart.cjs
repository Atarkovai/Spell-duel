// Real time and unmodified animation frames. Optional argument: another build's index.html.
const assert = require('node:assert/strict');
const { openGame, bothOrientations, stroke } = require('./chromium.cjs');

function traceInput() {
  window.trace = [];
  window.resets = 0;
  document.addEventListener('DOMContentLoaded', () => {
    const msg = document.getElementById('msg');
    new MutationObserver(changes => {
      for (const change of changes) {
        if (change.addedNodes[0]?.textContent === 'Нарисуй руну') resets++;
      }
    }).observe(msg, { childList: true });
  });
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'gotpointercapture',
    'lostpointercapture', 'click']) {
    document.addEventListener(type, e => {
      const pad = document.getElementById('pad');
      trace.push({
        type, target: e.target.id, id: e.pointerId, time: Math.round(performance.now()),
        hit: document.elementFromPoint(e.clientX, e.clientY)?.id,
        captured: pad.hasPointerCapture(e.pointerId), trusted: e.isTrusted,
        message: document.getElementById('msg').textContent,
      });
    }, true);
  }
}

const failures = [];
async function run(browser, width, height) {
  const { page, errors, send, center, tap } = await openGame(browser, width, height, traceInput, process.argv[2]);
  await page.waitForFunction(() => document.getElementById('diag').textContent.includes('WebGL OK'));
  await tap('#play');
  await page.waitForTimeout(750);
  const pad = await center('#pad'), restart = await center('#restart');
  const press = () => page.touchscreen.tap(restart.x, restart.y);
  const triangle = stroke([0, 30], [-30, 30], [0, -30], [30, 30], [0, 30]);
  const waits = [0, 25, 75, 150, 350];
  const results = [];
  for (let i = 0; i < 20; i++) {
    const delay = waits[i % waits.length];
    await page.evaluate(() => { trace.length = 0; resets = 0; });
    for (const [j, [dx, dy]] of triangle.entries()) {
      await send(j ? 'touchMove' : 'touchStart', { id: i + 1, x: pad.x + dx, y: pad.y + dy });
    }
    await send('touchEnd');
    if (delay) await page.waitForTimeout(delay);
    await press();
    await page.waitForTimeout(450);
    const { events, reset, count } = await page.evaluate(() => ({
      events: trace, count: resets,
      reset: document.getElementById('msg').textContent === 'Нарисуй руну' &&
        ['hp', 'mana', 'enemy'].every(id => document.getElementById(id).value === 100),
    }));
    const button = events.filter(e => e.target === 'restart');
    const up = events.find(e => e.target === 'pad' && e.type === 'pointerup');
    const down = button.find(e => e.type === 'pointerdown');
    const padLost = events.find(e => e.type === 'lostpointercapture' && e.target === 'pad');
    // Some real touch sequences have no click. Measure the resulting duel
    // reset independently of the browser's optional compatibility events.
    const clicks = button.filter(e => e.type === 'click').length;
    const ok = reset && count === 1 && up && padLost?.id === up.id && down?.message === 'Игнис!' &&
      down.hit === 'restart' && !down.captured && button.some(e => e.type === 'pointerup') &&
      clicks <= 1 &&
      events.every(e => e.trusted && e.type !== 'pointercancel');
    const row = { width, iteration: i + 1, delay, gap: down?.time - up?.time, reset, count, clicks, ok: !!ok, events };
    console.log(JSON.stringify(row));
    results.push(row);
    if (!ok) failures.push([width, i + 1]);
    if (!reset) {
      // Recover only after recording the failed trial. Do not count a retry.
      await page.waitForTimeout(900);
      await press();
      await page.waitForFunction(() => document.getElementById('msg').textContent === 'Нарисуй руну');
    }
  }
  console.log(await page.title(), width, height, results.filter(r => r.ok).length, '/ 20');
  assert.deepEqual(errors, []);
  await page.close();
}

bothOrientations(run).then(() => assert.deepEqual(failures, [])).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
