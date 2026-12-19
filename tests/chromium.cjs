// Only the optional browser tests depend on Playwright.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function openGame(browser, width, height, init, file = path.join(__dirname, '../index.html'), dpr = 2) {
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: dpr,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const url = 'https://spell-duel.test/';
  await page.route(url, route => route.fulfill({
    body: fs.readFileSync(file, 'utf8'), contentType: 'text/html;charset=utf-8',
  }));
  // Serve the relative arena script next to the HTML under test.
  await page.route(url + 'moon-tower.js', route => route.fulfill({
    path: path.resolve(path.dirname(file), 'moon-tower.js'), contentType: 'application/javascript',
  }));
  if (process.env.THREE_FILE) {
    await page.route('https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js',
      route => route.fulfill({
        path: process.env.THREE_FILE, contentType: 'application/javascript',
        headers: { 'access-control-allow-origin': '*' },
      }));
  }
  if (init) await page.addInitScript(init);
  await page.goto(url);
  await page.waitForFunction(() => !document.querySelector('#play').disabled, null, { polling: 50 });
  const client = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  async function center(selector) {
    const r = await page.locator(selector).boundingBox();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  }
  async function tap(selector) {
    const { x, y } = await center(selector);
    await page.touchscreen.tap(x, y);
  }
  return { page, client, errors, send, center, tap };
}

async function bothOrientations(run) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const [w, h] of [[360, 800], [800, 360]]) await run(browser, w, h);
  } finally {
    await browser.close();
  }
}

function stroke(...points) {
  return [points[0], ...points.slice(1).flatMap((end, i) =>
    Array.from({ length: 5 }, (_, j) =>
      end.map((v, k) => points[i][k] + (v - points[i][k]) * (j + 1) / 5)))];
}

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

module.exports = { openGame, bothOrientations, stroke, instrument };
