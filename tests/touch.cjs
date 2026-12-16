// Exercise actual Chromium touch contacts, including releases in both orders.
// Pass another index.html to compare a previous build with the same cases.
const assert = require('node:assert/strict');
const { openGame, bothOrientations, instrument } = require('./chromium.cjs');

const initial = { hp: 100, mp: 100, enemy: 100, msg: 'Нарисуй руну', shots: 0, shield: false };
const fired = { ...initial, mp: 80, shots: 1, msg: 'Игнис!' };
const failures = [];

async function run(browser, width, height) {
  const { page, errors, send, center, tap } = await openGame(browser, width, height, instrument, process.argv[2]);
  const frame = dt => page.evaluate(ms => { tick(ms); return stats(); }, dt);
  await frame(0);
  await tap('#play');
  await page.evaluate(() => {
    window.events = [];
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture', 'blur']) {
      window.addEventListener(type, e => {
        if (e.isTrusted && (type !== 'blur' || e.target === window)) {
          events.push({ type, id: e.pointerId, target: e.target.id });
        }
      }, true);
    }
  });

  // Use the keyboard between cases to keep the touch stream under test isolated.
  // The separate restart test uses only genuine touchscreen taps for the button.
  async function fresh() {
    await page.locator('#restart').focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await frame(0), initial);
    await page.evaluate(() => { events.length = 0; });
  }

  const pad = await center('#pad');
  const xy = (dx, dy, id) => ({ x: pad.x + dx, y: pad.y + dy, id });
  let next = 0;
  async function hold() {
    const id = ++next;
    // A complete, recognisable triangle with the finger still down.
    const trace = [[0,-30],[10,-10],[20,10],[30,30],[10,30],[-10,30],[-30,30],[-20,10],[-10,-10],[0,-30]];
    for (const [i, [dx, dy]] of trace.entries()) {
      await send(i ? 'touchMove' : 'touchStart', xy(dx, dy, id));
    }
    return xy(0, -30, id);
  }
  async function cast() {
    await hold();
    await send('touchEnd');
    return frame(0);
  }
  async function inspect() {
    return page.evaluate(() => {
      const pad = document.getElementById('pad');
      const pixels = pad.getContext('2d').getImageData(0, 0, pad.width, pad.height).data;
      return {
        ink: pixels.some(v => v !== 0),
        captured: events.some(e => e.type === 'pointerdown' && pad.hasPointerCapture(e.id)),
      };
    });
  }

  async function resize(w, h) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForFunction(w => renderer.domElement.width === w, w, { polling: 20, timeout: 2000 });
  }

  const cases = {
    'second up first': async p => {
      const second = xy(80, 0, ++next);
      await send('touchStart', p, second);
      await send('touchEnd', second);
    },
    'owner up first': async p => {
      const second = xy(-85, 0, ++next);
      await send('touchStart', p, second);
      await send('touchEnd', p);
      // Starting a third contact while the second remains down must stay blocked.
      const third = xy(75, 0, ++next);
      await send('touchStart', second, third);
      await send('touchMove', second, { ...third, y: pad.y + 20 });
    },
    'second outside': async p => {
      await send('touchStart', p, { x: 18, y: 110, id: ++next });
    },
    'cancel': async () => send('touchCancel'),
    'lost capture': async p => {
      await page.evaluate(() => document.getElementById('pad').releasePointerCapture(events[0].id));
      await send('touchMove', { ...p, x: p.x + 1 });
    },
    'leave pad': async p => {
      await send('touchMove', { ...p, y: pad.y - 90 });
      await send('touchMove', p);
    },
    'blur': async () => {
      // Focusing a child document produces a trusted window blur even headless.
      await page.evaluate(() => {
        const child = document.createElement('iframe');
        child.style.cssText = 'position:absolute;width:1px;height:1px';
        document.body.append(child);
        child.contentWindow.focus();
        child.remove();
        window.focus();
      });
    },
    'rotate': async () => { await resize(height, width); await resize(width, height); },
    'restart key': async () => {
      await page.locator('#restart').focus();
      await page.keyboard.press('Enter');
    },
    'restart touch': async p => {
      const second = { ...await center('#restart'), id: ++next };
      await send('touchStart', p, second);
      await send('touchEnd', second);
    },
  };

  for (const [name, interrupt] of Object.entries(cases)) {
    await fresh();
    if (name.startsWith('restart')) {
      await frame(3500);
      assert.equal((await frame(950)).hp, 88); // verify a reset actually took place
    }
    const contact = await hold();
    assert.deepEqual(await inspect(), { ink: true, captured: true });
    await interrupt(contact);
    const during = await inspect();
    if (name !== 'cancel') await send('touchEnd');
    const after = await frame(0);
    const events = await page.evaluate(() => window.events);
    const recovered = await cast(); // no time for a spurious cooldown to expire
    try {
      assert.deepEqual(during, { ink: false, captured: false });
      assert.deepEqual(after, initial);
      assert.deepEqual(recovered, fired);
      if (name === 'blur') assert(events.some(e => e.type === 'blur'));
      if (name === 'cancel') assert(events.some(e => e.type === 'pointercancel'));
      if (name === 'lost capture') assert(events.some(e => e.type === 'lostpointercapture'));
      if (name.startsWith('second') || name === 'owner up first' || name === 'restart touch') {
        const downs = events.filter(e => e.type === 'pointerdown');
        assert.equal(new Set(downs.map(e => e.id)).size, name === 'owner up first' ? 3 : 2);
        const firstUp = events.find(e => e.type === 'pointerup');
        if (name === 'second up first') assert.equal(firstUp.id, downs[1].id);
        if (name === 'owner up first') assert.equal(firstUp.id, downs[0].id);
      }
      console.log('PASS', width, name);
    } catch (err) {
      failures.push([width, name]);
      console.log('FAIL', width, name, JSON.stringify({ during, after, recovered, events, error: err.message }));
    }
  }
  // Compare the same timeline with and without an interrupted second gesture.
  async function battle(interrupt) {
    await fresh();
    assert.deepEqual(await cast(), fired);
    // 5 mana/s: the first unit takes 200 ms. The old two-frame cap
    // incorrectly returned only 81 even at 4450 ms.
    assert.equal((await frame(200)).mp, 81);
    const attack = await frame(3300);
    assert.equal(attack.mp, 97.5);
    if (interrupt) {
      await hold();
      await send('touchCancel');
    }
    return [attack, await frame(950), await cast()];
  }
  const control = await battle(false);
  assert.deepEqual(control[1], {
    ...initial, enemy: 75, hp: 88, mp: 100, msg: 'Противник атакует!',
  });
  assert.deepEqual(await battle(true), control);
  console.log('PASS', width, 'control with bot damage and mana regeneration');

  // CDP cannot physically lift one finger twice. Replay only this extra up
  // as a synthetic event after the cooldown so it cannot hide a duplicate.
  await fresh();
  assert.deepEqual(await cast(), fired);
  const before = await frame(650);
  await page.evaluate(() => {
    const up = events.find(e => e.type === 'pointerup');
    document.getElementById('pad').dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, pointerType: 'touch', pointerId: up.id,
    }));
  });
  assert.deepEqual(await frame(0), before);
  assert.deepEqual(await cast(), { ...before, mp: before.mp - 20, shots: 2 });
  assert.deepEqual(await cast(), { ...before, mp: before.mp - 20, shots: 2, msg: 'Подожди немного' });
  console.log('PASS', width, 'duplicate up and consecutive strokes');

  for (const win of [true, false]) {
    await fresh();
    if (win) {
      for (let i = 0; i < 4; i++) {
        if (i) await frame(650);
        assert.equal((await cast()).msg, 'Игнис!');
      }
    } else {
      // Find the ninth in-flight shot without assuming bot deadlines
      // slide to the next rendered frame. 500 ms is shorter than its flight.
      for (let hit = 0; hit <= 8; hit++) {
        let attack;
        for (let i = 0; i < 9 && !attack?.shots; i++) attack = await frame(500);
        assert.equal(attack.shots, 1);
        assert.equal(attack.hp, 100 - 12 * hit);
        if (hit < 8) assert.equal((await frame(950)).hp, 100 - 12 * (hit + 1));
      }
    }
    await hold();
    assert.deepEqual(await inspect(), { ink: true, captured: true });
    const result = await frame(950);
    assert.equal(result.msg, win ? 'Победа!' : 'Поражение. Попробуй снова!');
    const during = await inspect();
    await fresh();
    await send('touchEnd');
    const after = await frame(0);
    const recovered = await cast();
    const name = win ? 'victory' : 'defeat';
    try {
      assert.deepEqual(during, { ink: false, captured: false });
      assert.deepEqual(after, initial);
      assert.deepEqual(recovered, fired);
      console.log('PASS', width, name);
    } catch {
      failures.push([width, name]);
      console.log('FAIL', width, name, JSON.stringify({ during, after, recovered }));
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
}

bothOrientations(run).then(() => assert.deepEqual(failures, [])).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
