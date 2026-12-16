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
