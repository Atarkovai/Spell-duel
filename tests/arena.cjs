// Use real WebGL objects, shader uniforms and touch events, with a reproducible duel clock.
const assert = require('node:assert/strict');
const { openGame, instrument, bothOrientations, stroke } = require('./chromium.cjs');

const triangle = stroke([0,30],[-30,30],[0,-30],[30,30],[0,30]);
const circle = Array.from({ length: 25 }, (_,i) => [30*Math.cos(i*Math.PI/12),30*Math.sin(i*Math.PI/12)]);
const bolt = stroke([18,-30],[-18,0],[15,0],[-15,30]);
const vita = stroke([-30,-30],[0,30],[30,-30]);

async function run(browser, width, height) {
  const init = '(' + instrument + ')(); Math.random = () => 0.5;';
  const { page, tap, center, send, errors } = await openGame(browser, width, height, init);
  await page.evaluate(() => {
    const byName = name => scene.getObjectByName(name);
    const material = byName('Slate & brass').material;
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function(shader, renderer) {
      compile.call(this, shader, renderer);
      window.floorUniforms = shader.uniforms;
    };
    const arena = byName('Moon Tower');
    function parts() {
      const objects = new Set();
      arena.traverse(o => {
        objects.add(o);
        if (o.isMesh) {
          objects.add(o.geometry);
          objects.add(o.material);
          if (o.material.map) objects.add(o.material.map);
        }
      });
      return [...objects];
    }
    const original = parts();
    window.sample = ms => {
      tick(ms); // instrument also asserts exactly one pending frame callback
      const now = parts();
      if (scene.children.filter(o => o.name === 'Moon Tower').length !== 1 ||
          now.length !== original.length || now.some((o,i) => o !== original[i])) {
        throw Error('Arena resources replaced or duplicated');
      }
      const { balls, pulse, guard } = floorUniforms;
      const geom = name => byName(name).geometry.attributes;
      const cloth = geom('Banners').position;
      const fire = geom('Flames');
      return {
        ...stats(), owl: byName('Owl head').rotation.y,
        motion: [
          cloth.getZ(0), fire.position.getY(2), fire.color.getX(4),
          ...[0,1].map(i => byName('Mist '+i).material.map.offset.x),
          ...[40,65].map(n => byName('Armillary '+n).quaternion.w),
        ],
        pinned: cloth.getZ(2),
        light: balls.value.map(v => v.toArray()), pulse: pulse.value.toArray(),
        guard: guard.value.toArray(),
        glows: arena.children.filter(o => o.name.startsWith('Spell light') && o.visible).length,
        gpu: { ...renderer.info.memory },
      };
    };
  });
  const frame = (ms=0) => page.evaluate(ms => sample(ms), ms);
  await frame();
  await tap('#play');
  const first = await frame();
  let id = 0;
  async function draw(points) {
    const p = await center('#pad');
    id++;
    for (const [i,[dx,dy]] of points.entries()) {
      await send(i ? 'touchMove' : 'touchStart', {id,x:p.x+Math.round(dx),y:p.y+Math.round(dy)});
    }
    await send('touchEnd');
    return frame();
  }
  function noLight(s) {
    assert.deepEqual(s.light, [[0,0],[0,0]]);
    assert.equal(s.guard[0],0);
    assert.deepEqual(s.pulse,[0,0,0,0]);
    assert.equal(s.glows,0);
    assert.equal(s.owl,first.owl);
  }
  async function reset() {
    await tap('#restart');
    const s = await frame();
    noLight(s);
    assert.deepEqual([s.hp,s.enemy,s.mp,s.shots],[100,100,100,0]);
    return s;
  }
  const moved = await frame(287);
  assert(moved.motion.every((v,i) => v !== first.motion[i]));
  assert.equal(moved.pinned,first.pinned);
  assert.equal((await draw([[0,0]])).msg,'Руна не распознана');
  noLight(await frame(220));
  assert.equal((await draw(vita)).msg,'Здоровье полное');
  noLight(await frame(220));
  assert.equal((await draw(triangle)).glows,1);
  const turned = await frame(220);
  assert(Math.abs(turned.owl-first.owl-Math.PI/6)<1e-6);
  assert.equal((await draw(circle)).msg,'Подожди немного');
  const paused = await frame(180);
  assert(Math.abs(paused.light[0][0]-(5-9*400/950))<1e-6);
  await page.evaluate(() => {
    window.ext = renderer.getContext().getExtension('WEBGL_lose_context');
    ext.loseContext();
  });
  await page.waitForFunction(() => !document.getElementById('reload').hidden,null,{polling:25});
  await page.evaluate(() => ext.restoreContext());
  await page.waitForFunction(() => !document.getElementById('resume').hidden,null,{polling:25});
  const frozen = await frame(30000);
  assert.deepEqual(frozen,paused);
  await tap('#resume');
  assert.equal((await frame(549)).enemy,100);
  const hit = await frame(1);
  assert.equal(hit.enemy,75);
  assert.equal(hit.pulse[0],1);
  assert.equal(hit.glows,0);
  await draw(bolt);
  assert.equal((await frame(450)).light[0][1],2);
  assert.equal((await frame(660)).pulse[1],1);
  console.log('PASS',width,'ambient motion, rejection, full HP, owl, both shots, frozen WebGL recovery');

  await reset();
  await draw(circle);
  assert.equal((await frame(2799)).guard[0],1);
  noLight(await frame(1));
  await draw(circle);
  await frame(1650);
  const block = await frame(420);
  assert.equal(block.hp,100);
  assert.equal(block.enemy,100);
  assert.equal(block.pulse[2],.5);
  assert.equal((await frame(3180)).hp,88);
  assert.equal((await draw(vita)).hp,100);
  assert.equal((await frame(300)).pulse[3],.5);
  assert.equal((await frame(300)).pulse[3],0);
  console.log('PASS',width,'shield expiry, block without damage, healing');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const still = await reset();
  await frame(3500);
  await draw(circle);
  const soft = await frame(1120);
  assert.equal(soft.guard[1],1);
  assert.equal(soft.pulse[2],.5);
  assert.deepEqual(soft.motion,still.motion);
  assert.equal(soft.owl,first.owl);
  assert.equal((await frame(170)).pulse[2],0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  console.log('PASS',width,'reduced motion');

  await reset();
  for (let i=0;i<4;i++) {
    if(i) await frame(650);
    await draw(triangle);
  }
  assert.equal((await frame()).glows,2);
  const victory = await frame(950);
  assert.equal(victory.enemy,0);
  noLight(victory);
  await reset();
  const loss = await frame(60000);
  assert.equal(loss.hp,0);
  noLight(loss);
  const baseline = await reset();
  for (let i=0;i<30;i++) {
    const cast = await draw(i%2 ? circle : triangle);
    assert(i%2 ? cast.shield : cast.glows===1);
    await frame(240);
    assert.deepEqual(await reset(),baseline);
  }
  console.log('PASS',width,'win, loss, 30 resets, stable resources',baseline.gpu);
  assert.deepEqual(errors,[]);
  await page.close();
}
bothOrientations(run).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
