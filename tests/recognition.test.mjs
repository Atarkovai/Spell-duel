import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Run the game's inline recognizer without loading Three.js or starting a duel.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('function norm(');
const end = html.indexOf('pad.onpointerup', start);
assert.ok(start >= 0 && end > start, 'Cannot locate rune recognition in index.html');
const recognize = runInNewContext(html.slice(start, end) + '\nrecognize');

function bothWays(name, points, expected) {
  test(name, () => assert.equal(recognize(points), expected));
  test(name + ' (reverse)', () => assert.equal(recognize([...points].reverse()), expected));
}

// Sample straight segments like pointermove, keeping the corners of each rune.
function stroke(vertices, steps = 8) {
  const points = [vertices[0]];
  for (let i = 1; i < vertices.length; i++) {
    const [x, y] = vertices[i - 1];
    const [endX, endY] = vertices[i];
    for (let j = 1; j <= steps; j++) {
      points.push([x + (endX - x) * j / steps, y + (endY - y) * j / steps]);
    }
  }
  return points;
}

const vertical = Array.from({ length: 11 }, (_, i) => [180, 599 + i * 8]);
bothWays('audit regression: vertical 599 to 679', vertical, null);
bothWays('horizontal', stroke([[0, 0], [80, 0]]), null);
bothWays('diagonal', stroke([[0, 0], [80, 80]]), null);
bothWays('opposite diagonal', stroke([[80, 0], [0, 80]]), null);
bothWays('steep diagonal', stroke([[20, 0], [0, 80]]), null);
bothWays('shaky vertical', vertical.map(([x, y], i) => [x + 3 * (-1) ** i, y]), null);
bothWays('shaky slant', vertical.map(([x, y], i) => [x - i + 2 * Math.sin(i * 2), y]), null);
bothWays('two small reversals', stroke([[10, 0], [0, 30], [10, 50], [0, 80]]), null);
bothWays('only one reversal', stroke([[24, 0], [0, 40], [18, 80]]), null);
bothWays('short stroke', stroke([[0, 0], [0, 27]]), null);
test('tap', () => assert.equal(recognize([[180, 599]]), null));

for (const height of [32, 60, 110]) {
  const bolt = stroke([[0.6, 0], [0, 0.5], [0.55, 0.5], [0.05, 1]])
    .map(([x, y]) => [x * height, y * height]);
  bothWays('bolt height ' + height, bolt, 'bolt');
  const shaky = bolt.map(([x, y], i) => [x + 2 * Math.sin(i * 2), y + 2 * Math.cos(i * 3)]);
  bothWays('shaky bolt height ' + height, shaky, 'bolt');
}
bothWays('narrow, uneven bolt', stroke([[28, 0], [0, 37], [22, 34], [2, 80]]), 'bolt');
bothWays('short bolt', stroke([[12, 0], [0, 10], [11, 10], [1, 20]]), null);

bothWays('Ignis', stroke([[40, 0], [80, 80], [0, 80], [40, 0]]), 'triangle');
bothWays('Protego', Array.from({ length: 33 }, (_, i) =>
  [40 * Math.cos(i * Math.PI / 16), 40 * Math.sin(i * Math.PI / 16)]), 'circle');
bothWays('Vita', stroke([[0, 0], [40, 80], [80, 0]]), 'v');

// Original audit: interpolate before scaling. The 32 circle chords each
// contribute two start positions, including the midpoint of the chord.
function auditContour(vertices, steps) {
  return vertices.slice(1).flatMap(([x, y], i) => {
    const [x0, y0] = vertices[i];
    return Array.from({ length: steps }, (_, j) => [
      (x0 + (x - x0) * (j / steps)) * 40 + 160,
      (y0 + (y - y0) * (j / steps)) * 40 + 55,
    ]);
  });
}

function startAt(ring, i) {
  return ring.slice(i).concat(ring.slice(0, i), [ring[i]]);
}

const auditTriangle = auditContour([[0, -1], [1, 1], [-1, 1], [0, -1]], 20);
const auditCircle = auditContour(Array.from({ length: 33 }, (_, i) =>
  [Math.cos(i * 2 * Math.PI / 32), Math.sin(i * 2 * Math.PI / 32)]), 2);

for (const [key, ring] of [['triangle', auditTriangle], ['circle', auditCircle]]) {
  for (let i = 0; i < ring.length; i++) {
    bothWays('audit ' + key + ' start ' + i, startAt(ring, i), key);
  }
}

function arc(n, fraction = 1) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = i * 2 * Math.PI * fraction / n;
    return [40 * Math.cos(a), 40 * Math.sin(a)];
  });
}

// Unequal samples per edge, repeated points during a pause, and a short gap.
const unevenTriangle = [
  ...stroke([[3, 75], [43, 0]], 17),
  ...stroke([[43, 0], [80, 75]], 4),
  ...stroke([[80, 75], [10, 75]], 9),
];
for (const [key, traces] of [
  ['triangle', [startAt(auditTriangle, 50), unevenTriangle, stroke([[0, 0], [80, 0], [40, 72], [0, 0]], 2)]],
  ['circle', [arc(12), arc(27, 0.96), arc(73)]],
]) {
  for (const [i, trace] of traces.entries()) {
    for (const scale of [0.5, 1, 1.6]) {
      const noisy = trace.map(([x, y], j) => [
        235 + x * scale + Math.sin(j * 1.7),
        -96 + y * scale + Math.cos(j * 2.9),
      ]);
      bothWays('variation ' + key + ' trace ' + i + ' scale ' + scale, noisy, key);
    }
  }
}

bothWays('variation v asymmetric', stroke([[0, 3], [30, 68], [76, 0]]), 'v');
bothWays('variation v noisy', stroke([[0, 0], [30, 60], [60, 0]], 15)
  .map(([x, y], i) => [x + Math.sin(i * 3), y + Math.cos(i * 2)]), 'v');

// Start and stop partway down the sides. The two lower corners fall
// between touch events, leaving a shape close to the V template.
const partialBox = Array.from({ length: 43 }, (_, i) => {
  const d = 0.088 + 2.8 * i / 42;
  if (d < 1) return [0, 80 * d];
  if (d < 2) return [80 * (d - 1), 80];
  return [80, 80 * (3 - d)];
});

const invalid = {
  partialBox,
  square: stroke([[0, 0], [80, 0], [80, 80], [0, 80], [0, 0]]),
  diamond: stroke([[40, 0], [80, 40], [40, 80], [0, 40], [40, 0]]),
  rectangle: stroke([[0, 0], [100, 0], [100, 55], [0, 55], [0, 0]]),
  pentagon: arc(5),
  hexagon: arc(6),
  line: stroke([[10, 5], [28, 95]]),
  retraced: stroke([[10, 5], [28, 95], [10, 5]]),
  point: Array.from({ length: 12 }, () => [3, 3]),
  tinyCircle: arc(24).map(([x, y]) => [x / 4, y / 4]),
  tinyTriangle: stroke([[0, 0], [17, 0], [8, 17], [0, 0]]),
  flatTriangle: stroke([[0, 0], [80, 0], [36, 4], [0, 0]]),
  incompleteTriangle: stroke([[40, 0], [80, 80], [0, 80], [22, 36]]),
  incompleteCircle: arc(32, 0.84),
  semicircle: arc(28, 0.5),
  openBox: stroke([[0, 0], [0, 80], [80, 80], [80, 0]]),
  doubleCircle: arc(64, 2),
  bowTie: stroke([[0, 0], [80, 80], [0, 80], [80, 0], [0, 0]]),
  scribble: stroke([[0, 0], [30, 75], [70, 8], [5, 42], [90, 73], [0, 0]]),
};
for (const [name, trace] of Object.entries(invalid)) {
  bothWays('reject ' + name, trace, null);
}

// Independent validation, added after freezing the classifier in 5c5cf0c.
// Start between vertices, vary speed, rotate, add jitter and round to pixels.
function validationTrace(shape, seed) {
  let state = seed;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const size = 52 + random() * 55;
  const rotation = random() * Math.PI;
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const phase = random();
  const count = 30 + Math.floor(random() * 61);
  const speed = 1 + 0.6 * random();
  const extent = shape === 'arc' ? 0.69 : 1 - 0.024 * random();
  const vertices = shape === 'triangle'
    ? [[-0.5, 0.4], [-0.08, -0.53], [0.48, 0.46]]
    : [[-0.5, -0.4], [0.5, -0.4], [0.5, 0.4], [-0.5, 0.4]];

  return Array.from({ length: count + 1 }, (_, i) => {
    const t = (phase + extent * (i / count) ** speed) % 1;
    const angle = 2 * Math.PI * t;
    let x = 0.51 * Math.cos(angle), y = 0.48 * Math.sin(angle);
    if (shape === 'eight') y = 0.35 * Math.sin(2 * angle);
    if (shape === 'triangle' || shape === 'rectangle') {
      const pos = t * vertices.length, j = Math.floor(pos);
      const [ax, ay] = vertices[j], [bx, by] = vertices[(j + 1) % vertices.length];
      x = ax + (bx - ax) * (pos - j);
      y = ay + (by - ay) * (pos - j);
    }
    return [
      Math.round(125 + size * (x * cos - y * sin) + 2.4 * random() - 1.2),
      Math.round(340 + size * (x * sin + y * cos) + 2.4 * random() - 1.2),
    ];
  });
}

for (let i = 0; i < 24; i++) {
  const seed = 0x15c0de + i * 7919;
  bothWays('independent triangle ' + i, validationTrace('triangle', seed), 'triangle');
  bothWays('independent circle ' + i, validationTrace('circle', seed), 'circle');
  const invalidShape = ['arc', 'rectangle', 'eight'][i % 3];
  bothWays('independent reject ' + invalidShape + ' ' + i, validationTrace(invalidShape, seed), null);
}
