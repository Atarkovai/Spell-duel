// Measure Chromium frame intervals on the same idle duel and GPU context.
// Keep combat time below the first bot attack, independent of raster speed.
const assert = require('node:assert/strict');
const { openGame, instrument, bothOrientations } = require('./chromium.cjs');

async function run(browser, width, height) {
  const init = 'window.nextFrame=requestAnimationFrame.bind(window); (' + instrument + ')();';
  const { page, tap, errors } = await openGame(browser, width, height, init);
  await page.evaluate(() => tick(0));
  await tap('#play');
  const intervals = { still: [], animated: [] };
  let reference;
  // Alternate order to reduce bias from cache warm-up and clock drift.
  for (const mode of ['still','animated','animated','still']) {
    await page.emulateMedia({ reducedMotion: mode === 'still' ? 'reduce' : 'no-preference' });
    await tap('#restart');
    const batch = await page.evaluate(async () => {
      const times = [];
      for (let i=0; i<=70; i++) {
        const stamp = await new Promise(resolve => nextFrame(resolve));
        tick(1000/60);
        if (i>=10) times.push(stamp);
      }
      const { calls, triangles } = renderer.info.render;
      const gl = renderer.getContext();
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        times, motion: scene.getObjectByName('Mist 0').material.map.offset.x,
        metrics: { calls, triangles, ...renderer.info.memory, dpr: devicePixelRatio,
          gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unavailable' },
      };
    });
    if (!reference) reference = batch.metrics;
    assert.deepEqual(batch.metrics, reference);
    assert.equal(batch.motion === 0, mode === 'still');
    for (let i=1; i<batch.times.length; i++) intervals[mode].push(batch.times[i]-batch.times[i-1]);
  }
  for (const [mode, values] of Object.entries(intervals)) {
    values.sort((a,b) => a-b);
    const mean = values.reduce((a,b) => a+b,0)/values.length;
    const quantile = q => values[Math.ceil(q*values.length)-1];
    console.log(JSON.stringify({width,height,mode,n:values.length,mean,median:quantile(.5),
      p95:quantile(.95),...reference}));
  }
  assert.deepEqual(errors, []);
  await page.close();
}
bothOrientations(run).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
