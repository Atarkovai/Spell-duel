import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Test the game's input code, including sequences the OS normally filters
// (duplicate ups, stale IDs). Chromium tests cover actual capture and combat.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('function installInput(');
const end = html.indexOf('function resize(', start);
assert.ok(start >= 0 && end > start);

function fixture() {
  const events = () => ({
    addEventListener(type, listener, capture = false) {
      const key = (capture ? 'capture:' : '') + type;
      assert.equal(this[key], undefined);
      this[key] = listener;
    },
  });
  const window = { ...events(), screen: { orientation: events() } };
  const document = events();
  const install = runInNewContext(html.slice(start, end) + '\ninstallInput', { window, document });
  const rect = () => ({ left: 0, top: 0, right: 100, bottom: 100 });
  const captured = new Set();
  let ink = false;
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {},
    stroke() { ink = true; }, clearRect() { ink = false; },
  };
  const pad = {
    getContext: () => ctx, getBoundingClientRect: rect,
    setPointerCapture: id => captured.add(id),
    hasPointerCapture: id => captured.has(id),
    releasePointerCapture: id => assert(captured.delete(id)),
  };
  const restart = { getBoundingClientRect: rect };
  const state = { active: true, casts: [], resets: 0 };
  const input = install(pad, restart, () => state.active, points => {
    assert(!ink && !captured.size);
    state.casts.push(points);
  }, () => { input.cancel(); state.resets++; });
  pad.onpointerup = input.finish;
  function emit(type, pointerId = 1, target = pad, props = {}) {
    const e = { pointerId, target, button: 0, pointerType: 'touch', isPrimary: true,
      clientX: 50, clientY: 50, ...props };
    window['capture:' + type]?.(e);
    target['on' + type]?.(e);
    window[type]?.(e);
  }
  function hold(id = 1) {
    emit('pointerdown', id);
    emit('pointermove', id, pad, { clientX: 65 });
    assert(ink && captured.has(id));
  }
  function empty() {
    assert(!ink && !captured.size);
    assert.equal(state.casts.length, 0);
  }
  return { window, document, pad, restart, state, input, emit, hold, empty, captured };
}

for (const [name, cancel] of Object.entries({
  'pointercancel': f => f.emit('pointercancel'),
  'lost capture': f => { f.captured.clear(); f.emit('lostpointercapture'); },
  'capture already gone at up': f => { f.captured.clear(); f.emit('pointerup'); },
  'pointerleave': f => f.emit('pointerleave'),
  'move outside': f => f.emit('pointermove', 1, f.pad, { clientY: -1 }),
  'up beyond edge': f => f.emit('pointerup', 1, f.pad, { clientX: 100 }),
  'up on another element': f => f.emit('pointerup', 1, {}),
  'blur': f => f.window.blur(),
  'pagehide': f => f.window.pagehide(),
  'hidden': f => { f.document.hidden = true; f.document.visibilitychange(); f.document.hidden = false; },
  'orientation change': f => f.window.screen.orientation.change(),
  'legacy orientation change': f => f.window.orientationchange(),
  'duel transition': f => f.input.cancel(),
  'battle no longer active': f => { f.state.active = false; f.emit('pointerup'); f.state.active = true; },
})) {
  test(name + ' clears the stroke and permits a fresh one', () => {
    const f = fixture();
    f.hold();
    cancel(f);
    f.empty();
    f.emit('pointermove');
    f.emit('pointerup');
    f.empty();
    f.hold(2);
    f.emit('pointerup', 2);
    assert.equal(f.state.casts.length, 1);
  });
}

for (const first of [1, 2]) {
  test('no drawing until every finger lifts, release ' + first + ' first', () => {
    const f = fixture();
    f.hold();
    f.emit('pointerdown', 2, {});
    f.empty();
    f.emit('pointerup', first);
    f.emit('pointerdown', 3);
    f.emit('pointermove', 3);
    f.empty();
    f.emit('pointerup', 3 - first);
    f.emit('pointerup', 3);
    f.empty();
    f.hold(4);
    f.emit('pointerup', 4);
    assert.equal(f.state.casts.length, 1);
  });
}

test('another finger was already touching outside the pad', () => {
  const f = fixture();
  f.emit('pointerdown', 1, {});
  f.emit('pointerdown', 2);
  f.emit('pointerup', 1, {});
  f.emit('pointermove', 2);
  f.emit('pointerup', 2);
  f.empty();
});

test('missing up while hidden does not block the next primary contact', () => {
  const f = fixture();
  f.hold();
  f.window.blur();
  f.emit('pointerdown', 2, f.pad, { isPrimary: false });
  f.emit('pointerup', 2);
  f.empty();
  f.hold(3);
  f.emit('pointerup', 3);
  assert.equal(f.state.casts.length, 1);
});

test('stale events cannot change a new stroke or cast twice', () => {
  const f = fixture();
  f.hold();
  f.input.cancel();
  f.emit('pointerup');
  f.hold(2);
  for (const type of ['pointermove', 'lostpointercapture', 'pointercancel', 'pointerup']) f.emit(type);
  f.emit('pointerup', 2);
  f.emit('pointerup', 2);
  assert.equal(f.state.casts.length, 1);
  assert.equal(f.state.casts[0].length, 2);
});

test('inactive duel, secondary touch and right mouse button cannot draw', () => {
  const f = fixture();
  f.state.active = false;
  f.emit('pointerdown');
  f.state.active = true;
  f.emit('pointerup');
  for (const props of [{ isPrimary: false }, { pointerType: 'mouse', button: 2 }]) {
    f.emit('pointerdown', 1, f.pad, props);
    f.emit('pointerup');
  }
  f.empty();
});

test('touch restart works with and without click, including during a stroke', () => {
  const f = fixture();
  f.hold();
  f.emit('pointerdown', 2, f.restart);
  f.emit('pointerup', 2, f.restart);
  assert.equal(f.state.resets, 1);
  f.emit('click', 2, f.restart);
  f.emit('pointerup');
  f.empty();
  assert.equal(f.state.resets, 1);
  f.emit('pointerdown', 3, f.restart);
  f.emit('pointerup', 3, f.restart);
  assert.equal(f.state.resets, 2);
});

for (const cause of ['pointercancel', 'lostpointercapture', 'pointermove', 'blur']) {
  test('restart ignores a cancelled tap or drag: ' + cause, () => {
    const f = fixture();
    f.emit('pointerdown', 1, f.restart);
    if (cause === 'blur') f.window.blur();
    else f.emit(cause, 1, f.restart, { clientX: 75 });
    f.emit('pointerup', 1, f.restart);
    f.emit('click', 1, f.restart);
    assert.equal(f.state.resets, 0);
  });
}

test('mouse and keyboard keep their normal click activation', () => {
  const f = fixture();
  for (const pointerType of ['mouse', '']) f.emit('click', 1, f.restart, { pointerType });
  assert.equal(f.state.resets, 2);
});
