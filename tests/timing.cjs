// Repeat identical touch gestures against the current game or a supplied index.html.
const assert = require('node:assert/strict');
const { openGame, bothOrientations, instrument } = require('./chromium.cjs');

const profiles = [15, 30, 60, 120, 'irregular', 'one frame'];
const failures = [];

async function run(browser, width, height) {
  const { page, send, center, tap, errors } = await openGame(browser, width, height, instrument, process.argv[2]);
  await page.evaluate(() => tick(0));
  await tap('#play');
  const pad = await center('#pad');
  for (const [index, fps] of profiles.entries()) {
    if (index) await page.locator('#restart').press('Enter');
    const points = [[0,-30],[10,-10],[20,10],[30,30],[10,30],[-10,30],[-30,30],[-20,10],[-10,-10],[0,-30]];
    for (const [i, [dx, dy]] of points.entries()) {
      await send(i ? 'touchMove' : 'touchStart', { id: index + 1, x: pad.x + dx, y: pad.y + dy });
    }
    await send('touchEnd');
    const result = await page.evaluate(fps => {
      tick(0);
      const fired = stats();
      const times = typeof fps === 'number'
        ? Array.from({ length: fps }, (_, i) => Math.round((i + 1) * 1000 / fps))
        : fps === 'irregular' ? [16, 400, 430, 950, 1000] : [1000];
      let last = 0;
      for (const time of times) {
        tick(time - last);
        last = time;
      }
      const at1000 = stats();
      tick(3449); // skipped frame including the bot's first launch at 3500
      const at4449 = stats();
      tick(1);
      const at4450 = stats();
      tick(0);
      return { fired, at1000, at4449, at4450, repeated: stats() };
    }, fps);
    const { fired, at1000, at4449, at4450, repeated } = result;
    const checks = {
      cast: fired.mp === 80 && fired.shots === 1 && fired.msg === 'Игнис!',
      mana: Math.abs(at1000.mp - 85) < 1e-8,
      flight: at1000.enemy === 75 && at1000.shots === 0,
      limit: at4449.mp === 100,
      bot: at4449.hp === 100 && at4449.shots === 1 && at4450.hp === 88 && at4450.shots === 0,
      once: repeated.hp === at4450.hp && repeated.enemy === 75 && repeated.mp === at4450.mp,
    };
    const failed = Object.keys(checks).filter(key => !checks[key]);
    console.log(JSON.stringify({ width, fps, failed, ...result }));
    if (failed.length) failures.push([width, fps, failed]);
  }
  assert.deepEqual(errors, []);
  await page.close();
}

bothOrientations(run).then(() => assert.deepEqual(failures, [])).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
