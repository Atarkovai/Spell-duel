// Use the same Chromium geometry and touch probes for a supplied baseline or HEAD.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { openGame, instrument, stroke } = require('./chromium.cjs');
const sizes = [[320,480],[360,642],[360,800],[412,915],[480,320],[642,360],[800,360],[915,412]];
const failures = [];
const glyphs = [
  stroke([0,30],[-30,30],[0,-30],[30,30],[0,30]),
  Array.from({ length:25 }, (_, i) => [30*Math.cos(i*Math.PI/12),30*Math.sin(i*Math.PI/12)]),
  stroke([18,-30],[-18,0],[15,0],[-15,30]),
  stroke([-30,-30],[0,30],[30,-30]),
];

// Use CSS pixels for touch bounds, physical pixels for the drawing buffer.
function measure({ mode, safe }) {
  const byId = id => document.getElementById(id);
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const rect = el => el.getBoundingClientRect();
  const [top,right,bottom,left] = safe;
  const errors = [];
  const check = (ok, name) => { if (!ok) errors.push(name); };
  const fits = b => b.left >= left - 0.5 && b.top >= top - 0.5 &&
    b.right <= innerWidth - right + 0.5 && b.bottom <= innerHeight - bottom + 0.5;
  const overlap = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const diag = byId('diag');
  const toggle = byId('diagToggle');
  const pad = byId('pad');
  const b = rect(pad);
  const buttons = [...document.querySelectorAll('button')].filter(el =>
    visible(el) && (mode==='battle' || el===toggle || el.closest(mode==='menu'?'#start':'#pause')));
  const inBattle = mode === 'battle';
  const controls = buttons.map(button => {
    const box = rect(button);
    check(fits(box), button.id+' cropped');
    check(box.width >= 44 && box.height >= 44, button.id+' target');
    check(button.scrollWidth <= button.clientWidth + 1, button.id+' text');
    if (!button.disabled) {
      check(button.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2)),
        button.id+' unreachable');
    }
    return [button.id,box.width,box.height];
  });
  check(document.documentElement.scrollWidth <= innerWidth, 'horizontal scroll');
  check(visible(toggle), 'missing toggle');
  check(getComputedStyle(diag).pointerEvents === 'none', 'diagnostics intercept input');
  const diagnostics = !!visible(diag);
  if (diagnostics) {
    check(fits(rect(diag)), 'diagnostics cropped');
    for (const el of [...buttons, pad, byId('msg'), byId('reason'),
        ...document.querySelectorAll('.stats,.brand,.intro')]) {
      if (visible(el)) check(!overlap(rect(diag), rect(el)), 'diagnostics over '+(el.id || el.className));
    }
  }
  const canvasBox = rect(renderer.domElement);
  check(canvasBox.width === innerWidth && canvasBox.height === innerHeight, 'visible canvas size');
  if (inBattle) {
    check(fits(b) && fits(rect(byId('bottom'))) && fits(rect(document.querySelector('.stats'))), 'HUD cropped');
    check(b.height >= 120, 'drawing height');
    check(pad.width === Math.round(b.width*devicePixelRatio) &&
          pad.height === Math.round(b.height*devicePixelRatio), 'pad DPR');
    const transform = pad.getContext('2d').getTransform();
    check(Math.abs(transform.a*b.width-pad.width)<0.01 &&
          Math.abs(transform.d*b.height-pad.height)<0.01, 'stroke coordinates');
    const camera = scene.children.find(o=>o.isCamera);
    const mage = scene.children.find(o=>o.isGroup);
    check(Math.abs(camera.aspect-innerWidth/innerHeight)<1e-6, 'camera aspect');
    check(renderer.domElement.width === innerWidth && renderer.domElement.height === innerHeight, 'renderer size');
    // Project the hat, head and torso into the viewport and check against the HUD.
    const bounds = [rect(byId('bottom')),rect(document.querySelector('.stats')),...buttons.map(rect)];
    if (diagnostics) bounds.push(rect(diag));
    const clear = [[0,3.5],[-0.45,2.1],[0.45,2.1],[0,0.55]].every(([x,y])=>{
      const v = mage.localToWorld(mage.position.clone().set(x,y,0)).project(camera);
      const px = (1+v.x)*innerWidth/2, py = (1-v.y)*innerHeight/2;
      return px>0 && py>0 && px<innerWidth && py<innerHeight &&
        !bounds.some(r=>px>=r.left && px<=r.right && py>=r.top && py<=r.bottom);
    });
    if (byId('enemy').value > 0) check(mage.visible && clear, 'mage covered');
    for (const el of [byId('bottom'), ...byId('bottom').children, document.querySelector('.stats')]) {
      check(el.scrollWidth <= el.clientWidth + 1, (el.id || el.className)+' overflow');
    }
  }
  return { diagnostics, controls, errors, pad: [b.width,b.height] };
}

async function run(browser, width, height, dpr) {
  const label = width+'x'+height+'@'+dpr;
  const {page,errors,send,tap,center} = await openGame(browser,width,height,instrument,process.argv[2],dpr);
  const frame = (ms=0) => page.evaluate(ms => {tick(ms);return stats();},ms);
  const screen = async name => {
    if (process.env.SCREENSHOTS && dpr===2) await page.screenshot({
      path:path.join(process.env.SCREENSHOTS,'ui-'+label+'-'+name+'.png'), scale:'css',
    });
  };
  const issues = new Set();
  const check = (ok, name) => { if(!ok) issues.add(name); };
  let safe=[0,0,0,0];
  async function sample(mode, expected) {
    const result = await page.evaluate(measure,{mode,safe});
    for(const item of result.errors) issues.add(item);
    check(result.diagnostics===expected, expected?'cannot enable':'not hidden');
    return result;
  }
  await frame();
  const toggle = await page.locator('#diagToggle').count();
  const menu = await sample('menu',false);
  await screen('menu');
  if(toggle) {
    await tap('#diagToggle');
    await sample('menu',true);
    await tap('#diagToggle');
    await sample('menu',false);
  }
  await tap('#play');
  const fresh=await frame();
  assert.equal(fresh.msg,'Нарисуй руну');
  const battle=await sample('battle',false);
  await screen('battle');
  if(toggle) await tap('#diagToggle');
  await frame();
  await sample('battle',true);
  await screen('diagnostics');
  let id=0;
  async function draw(points,hold=false) {
    const pad=await center('#pad');
    id++;
    for (const [i,[dx,dy]] of points.entries()) {
      await send(i?'touchMove':'touchStart',{id,x:Math.round(pad.x+dx),y:Math.round(pad.y+dy)});
    }
    if (!hold) await send('touchEnd');
    return frame();
  }
  async function restart() {
    await tap('#restart');
    assert.deepEqual(await frame(),fresh);
  }
  const runes=[];
  if (dpr===2) {
    for (const [i,points] of glyphs.entries()) {
      if (i===3) await frame(4450);
      const s=await draw(points);
      const expected=['Игнис!','Протего!','Фульгур!','Вита!'][i];
      check(s.msg===expected && s.mp===[80,85,70,70][i] && s.hp===100, 'rune '+i);
      runes.push(s.msg);
      await restart();
    }
  } else await restart();
  if(toggle) await tap('#diagToggle');
  await sample('battle',false);

  if (dpr===2 && Math.min(width,height)===320) {
    async function resize(w,h) {
      await page.setViewportSize({width:w,height:h});
      await page.waitForFunction(([x,y])=>renderer.domElement.width===x && renderer.domElement.height===y,
        [w,h],{polling:20,timeout:4000});
      // setViewportSize can return before the associated orientation events.
      await page.waitForTimeout(120);
      await frame();
    }
    for (const [w,h] of [[width,height+(width>height?30:-30)],[height,width]]) {
      await draw(glyphs[0],true);
      await resize(w,h);
      await send('touchEnd');
      assert.deepEqual(await frame(),fresh);
      await sample('battle',false);
    }
    await resize(width,height);
    check((await draw(glyphs[0])).shots===1,'cast after rotation');
    const saved=await frame(400);
    const hidden = value=>page.evaluate(v=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:v});
      document.dispatchEvent(new Event('visibilitychange'));
    },value);
    await hidden(true);
    await hidden(false);
    if(toggle) await tap('#diagToggle');
    await sample('pause',true);
    await screen('pause');
    await resize(height,width);
    await sample('pause',true);
    await resize(width,height+24);
    assert.deepEqual(await frame(60000),saved);
    await tap('#resume');
    const resumed=await frame(549);
    check(resumed.enemy===100 && resumed.shots===1 && resumed.mp===84.745 && resumed.hp===100,'saved flight');
    check((await frame(1)).enemy===75,'impact after rotation');
    await restart();
    await resize(width,height);
    for (let i=0;i<4;i++) {
      if(i) await frame(650);
      await draw(glyphs[0]);
    }
    check((await frame(950)).msg==='Победа!', 'win');
    await sample('battle',true);
    await screen('win');
    await restart();
    assert.equal((await frame(60000)).msg,'Поражение. Попробуй снова!');
    await sample('battle',true);
    await screen('loss');
    await restart();

    await page.evaluate(()=>{
      window.ext=renderer.getContext().getExtension('WEBGL_lose_context');
      ext.loseContext();
    });
    await page.waitForFunction(()=>!document.getElementById('reload').hidden,null,{polling:25,timeout:5000});
    await sample('pause',true);
    await screen('lost');
    await page.evaluate(()=>ext.restoreContext());
    await page.waitForFunction(()=>!document.getElementById('newDuel').hidden,null,{polling:25,timeout:5000});
    await sample('pause',true);
    await screen('restored');
    await tap('#newDuel');
    assert.deepEqual(await frame(),fresh);

    // Apply non-zero safe-area lengths without relying on device-specific notches.
    safe=[14,16,12,16];
    await page.evaluate(values=>{
      ['top','right','bottom','left'].forEach((key,i)=>
        document.documentElement.style.setProperty('--safe-'+key, values[i]+'px'));
    },safe);
    await page.waitForTimeout(100);
    await frame();
    await sample('battle',true);
    await screen('safe');
    await restart();
  }
  assert.deepEqual(errors,[]);
  if(issues.size) failures.push(label);
  console.log(JSON.stringify({label,menu:menu.controls,controls:battle.controls,pad:battle.pad,runes,issues:[...issues]}));
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    for(const dpr of [2,1,3]) {
      for(const [w,h] of sizes) await run(browser,w,h,dpr);
    }
  } finally { await browser.close(); }
  assert.deepEqual(failures,[]);
})().catch(error=>{console.error(error);process.exitCode=1});
