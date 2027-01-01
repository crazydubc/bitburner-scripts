// 3.0.2 rejects grid answers that previously slipped through walls or out of bounds.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {official} from './engine-adapter.mjs';

const name = 'Shortest Path in a Grid';
const source = official('CodingContract/contracts/ShortestPathInAGrid.ts');
const bare = text => text.replace(/^import[\s\S]*?from ["'][^"']+["'];?\s*/gm, '').replace(/^export /gm, '');
const released = Function('CodingContractName', bare(stripTypeScriptTypes(source)) + ';return shortestPathInAGrid;')(
  {ShortestPathInAGrid: name})[name];
const findAnswer = Function(bare(readFileSync(new URL('../../../Tasks/contractor.js.solver.js', import.meta.url), 'utf8')) +
  ';return findAnswer;')();
let cases = 0;
function check(data) {
  const answer = findAnswer({type: name, data: structuredClone(data)});
  assert(released.validateAnswer(answer));
  assert(released.solver(data, answer), JSON.stringify({data, answer}));
  cases++;
}
// Every 3x3 grid with open start/end, including disconnected destinations.
for (let mask = 0; mask < 128; mask++) {
  const data = Array.from({length: 3}, () => Array(3).fill(0));
  for (let cell = 1; cell < 8; cell++) data[Math.floor(cell / 3)][cell % 3] = (mask >> (cell - 1)) & 1;
  check(data);
}
let seed = 302;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
for (let i = 0; i < 400; i++) {
  const height = 6 + Math.floor(random() * 7), width = 6 + Math.floor(random() * 7);
  const data = Array.from({length: height}, () => Array.from({length: width}, () => +(random() < 0.3)));
  data[0][0] = data[height - 1][width - 1] = 0;
  check(data);
}
if (source.includes('if (!validPosition(ansY, ansX))'))
  assert.equal(released.solver([[0, 1], [0, 0]], 'RD'), false, 'Use the stricter released validator');
console.log(`${cases} grid answers accepted by the selected engine's actual contract validator.`);
